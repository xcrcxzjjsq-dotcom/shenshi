// 网关 HTTP 层：路由、健康检查、请求记录；其余按职责拆入同目录模块。
use crate::config::{self, GatewayConfig};
use crate::db::{Db, RequestRecord, RoutingAttemptRecord, RoutingDecisionRecord, RoutingFilter};
use crate::plugins::PluginManager;
use crate::providers::{self, Prepared, Protocol};
use crate::routing::{self, RoutePlan};
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use futures_util::StreamExt;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::broadcast;
use tokio::sync::mpsc;
use tokio::time::sleep;
use tokio_stream::wrappers::ReceiverStream;
use tower_http::cors::{AllowOrigin, Any};
use uuid::Uuid;

mod state;
mod bridge;
mod cascade;
mod chat;
mod upstream;
mod complete;
mod resume;
mod native;
mod context_tools;
mod control;
pub(crate) use state::*;
pub(crate) use bridge::*;
pub(crate) use cascade::*;
pub(crate) use chat::*;
pub(crate) use upstream::*;
pub(crate) use complete::*;
pub(crate) use resume::*;
pub(crate) use native::*;
pub(crate) use context_tools::*;
pub(crate) use control::*;

pub fn router(state: AppState) -> Router {
    let max_body = state.config().server.max_body_bytes;
    Router::new()
        .route("/healthz", get(healthz))
        .route("/v1/models", get(list_models))
        .route("/v1/chat/completions", post(openai_chat))
        .route("/v1/messages", post(anthropic_messages))
        .route("/v1beta/models/{model_action}", post(gemini_generate))
        .route("/v1/xiaom/streams/{id}/resume", get(resume_stream))
        .route("/v1/xiaom/tools", get(list_tools))
        .route("/v1/xiaom/tools/call", post(call_tool))
        .route(
            "/v1/xiaom/context/resolve/{key}",
            get(context_resolve_handler),
        )
        .route(
            "/v1/xiaom/context/{scope}/{key}",
            get(context_get_handler)
                .put(context_put_handler)
                .delete(context_delete_handler),
        )
        .route("/control/status", get(control_status))
        .route("/control/health", get(control_health))
        .route(
            "/control/config",
            get(control_config_get).post(control_config_post),
        )
        .route(
            "/control/router",
            get(control_router_get).patch(control_router_patch),
        )
        .route("/control/routing/decisions", get(control_routing_decisions))
        .route(
            "/control/routing/decisions/{id}",
            get(control_routing_decision),
        )
        .route("/control/routing/outcome", post(control_routing_outcome))
        .route("/control/logs", get(control_logs))
        .route("/control/usage", get(control_usage))
        .route(
            "/control/cache",
            get(control_cache).delete(control_cache_clear),
        )
        .route("/control/providers/test", post(control_provider_test))
        .route("/control/plugins", get(control_plugins))
        .route("/control/plugins/reload", post(control_plugins_reload))
        .route("/control/plugins/call", post(control_plugins_call))
        .route(
            "/control/context",
            get(control_context_list)
                .post(control_context_put)
                .delete(control_context_delete),
        )
        .route("/control/backup", post(control_backup))
        .layer(DefaultBodyLimit::max(max_body))
        .layer(
            tower_http::cors::CorsLayer::new()
                .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
                    let text = origin.to_str().unwrap_or_default();
                    text == "null"
                        || text.starts_with("http://127.0.0.1:")
                        || text.starts_with("http://localhost:")
                        || text.starts_with("http://[::1]:")
                }))
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .layer(tower_http::trace::TraceLayer::new_for_http())
        .with_state(state)
}

pub async fn write_runtime_file(state: &AppState, address: &std::net::SocketAddr) {
    let cfg = state.config();
    let runtime = json!({
        "pid": std::process::id(),
        "address": address.to_string(),
        "baseUrl": format!("http://{}", address),
        "configPath": state.config_path(),
        "dataDir": state.data_dir(),
        "version": env!("CARGO_PKG_VERSION"),
        "localKey": config::control_key(&cfg),
        "startedAt": Utc::now().to_rfc3339(),
    });
    let path = state.data_dir().join("runtime.json");
    let _ = std::fs::write(
        path,
        serde_json::to_string_pretty(&runtime).unwrap_or_default(),
    );
}

pub(crate) async fn healthz() -> Response {
    Json(json!({
        "ok": true,
        "status": "live",
        "service": "xiaom-gateway",
        "version": env!("CARGO_PKG_VERSION")
    }))
    .into_response()
}

pub(crate) async fn list_models(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    let cfg = state.config();
    let mut data = Vec::new();
    for provider in cfg.providers.iter().filter(|p| p.enabled) {
        for model in &provider.models {
            data.push(json!({
                "id": format!("{}/{}", provider.id, model),
                "object": "model",
                "created": 0,
                "owned_by": provider.id,
                "provider": provider.id,
                "upstream_model": model,
            }));
        }
    }
    for alias in cfg.routes.keys() {
        data.push(json!({
            "id": alias,
            "object": "model",
            "created": 0,
            "owned_by": "xiaom-router",
        }));
    }
    Json(json!({"object":"list","data":data})).into_response()
}

pub(crate) fn request_record(
    state: &AppState,
    id: &str,
    caller: &Caller,
    model: &str,
    provider: &str,
    status: i64,
    started: Instant,
    ttft_ms: i64,
    stream: bool,
    prompt_tokens: i64,
    completion_tokens: i64,
    error: &str,
) {
    let total = prompt_tokens + completion_tokens;
    let _ = state.db().record_request(&RequestRecord {
        id: id.to_string(),
        created_at: Utc::now().timestamp_millis(),
        method: "POST".into(),
        path: "/v1".into(),
        model: model.into(),
        provider: provider.into(),
        status,
        duration_ms: started.elapsed().as_millis() as i64,
        ttft_ms,
        prompt_tokens,
        completion_tokens,
        total_tokens: total,
        stream,
        tenant: caller.tenant.clone(),
        key_id: caller.key_id.clone(),
        error: error.into(),
    });
}

pub(crate) fn apply_route_headers(response: &mut Response, plan: &RoutePlan) {
    for (name, value) in routing::route_headers(plan) {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(&value),
        ) {
            response.headers_mut().insert(name, value);
        }
    }
}

pub(crate) fn route_plan_summary(plan: &RoutePlan) -> String {
    format!(
        "{}:{} {:.0}% → {}",
        plan.mode,
        plan.intent,
        plan.confidence * 100.0,
        if plan.selected.is_empty() {
            "无候选"
        } else {
            &plan.selected
        }
    )
}

#[cfg(test)]
mod 流式_utf8测试 {
    use super::流式UTF8;

    #[test]
    fn 多字节字符逐字节跨块不产生替换符() {
        let 原文 = "并校验相邻块之间是否存在断句、重复或乱序。";
        let 字节 = 原文.as_bytes();
        let mut 解码器 = 流式UTF8::default();
        let mut 输出 = String::new();
        for 单字节 in 字节 {
            输出.push_str(&解码器.推入(&[*单字节]));
        }
        assert_eq!(输出, 原文);
        assert!(!输出.contains('\u{FFFD}'));
    }

    #[test]
    fn 不完整前缀会等到下一块再补齐() {
        let mut 解码器 = 流式UTF8::default();
        let 第一段 = 解码器.推入(&[0xE6, 0xA0]);
        assert_eq!(第一段, "");
        let 第二段 = 解码器.推入(&[0xA1]);
        assert_eq!(第二段, "校");
    }
}
