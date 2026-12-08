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

/// 流式 UTF-8 解码器：网络分块可能在任意字节处切开一个多字节字符。
/// 这里保留末尾不完整序列，等下一块到达后再拼接，避免 `from_utf8_lossy`
/// 把每个分块都独立解码时产生 `�`。
#[derive(Default)]
struct 流式UTF8 {
    余: Vec<u8>,
}

impl 流式UTF8 {
    fn 推入(&mut self, 字节: &[u8]) -> String {
        self.余.extend_from_slice(字节);
        let mut 输出 = String::new();
        loop {
            match std::str::from_utf8(&self.余) {
                Ok(文本) => {
                    输出.push_str(文本);
                    self.余.clear();
                    break;
                }
                Err(错误) => {
                    let 有效 = 错误.valid_up_to();
                    if 有效 > 0 {
                        if let Ok(文本) = std::str::from_utf8(&self.余[..有效]) {
                            输出.push_str(文本);
                        }
                    }
                    match 错误.error_len() {
                        Some(长度) => {
                            let 到尾 = (有效 + 长度).min(self.余.len());
                            输出.push('\u{FFFD}');
                            self.余.drain(..到尾);
                        }
                        None => {
                            // 末尾是合法 UTF-8 的前缀，保留到下一块再解。
                            self.余.drain(..有效);
                            break;
                        }
                    }
                }
            }
        }
        输出
    }
}

#[derive(Clone)]
pub struct AppState {
    pub plugins: Arc<PluginManager>,
    inner: Arc<Inner>,
}

struct Inner {
    config: RwLock<GatewayConfig>,
    config_path: PathBuf,
    data_dir: PathBuf,
    db: Db,
    http: reqwest::Client,
    health: RwLock<HashMap<String, Health>>,
    started_at: Instant,
    request_count: AtomicU64,
    request_id_seq: AtomicI64,
    account_cursor: AtomicU64,
    rate_window: parking_lot::Mutex<std::collections::VecDeque<Instant>>,
    live_streams: RwLock<HashMap<String, broadcast::Sender<(i64, Bytes)>>>,
    /// 会话最近一次确认的意图，仅用于多轮追问继承；不保存正文。
    session_intents: RwLock<HashMap<String, (String, i64)>>,
    /// 三级上下文：workspace / skill / plugin 各自命名空间。
    contexts: RwLock<HashMap<String, HashMap<String, Value>>>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Health {
    pub provider: String,
    pub failures: u32,
    pub open_until: i64,
    pub last_status: i64,
    pub last_error: String,
    pub last_latency_ms: i64,
    pub total: u64,
    pub failed: u64,
}

impl Health {
    fn new(provider: &str) -> Self {
        Self {
            provider: provider.to_string(),
            failures: 0,
            open_until: 0,
            last_status: 0,
            last_error: String::new(),
            last_latency_ms: 0,
            total: 0,
            failed: 0,
        }
    }
    fn is_open(&self) -> bool {
        self.open_until > Utc::now().timestamp_millis()
    }
}

impl AppState {
    pub fn new(
        cfg: GatewayConfig,
        config_path: PathBuf,
        data_dir: PathBuf,
        db: Db,
        plugins: PluginManager,
    ) -> anyhow::Result<Self> {
        let timeout = Duration::from_secs(cfg.server.request_timeout_secs.max(5));
        let http = reqwest::Client::builder()
            .timeout(timeout)
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_keepalive(Duration::from_secs(30))
            .user_agent("xiaom-gateway/0.2")
            .build()
            .map_err(|错误| anyhow::anyhow!("构建 HTTP 客户端失败：{错误}"))?;
        let contexts = db.load_contexts().unwrap_or_default();
        Ok(Self {
            plugins: Arc::new(plugins),
            inner: Arc::new(Inner {
                config: RwLock::new(cfg),
                config_path,
                data_dir,
                db,
                http,
                health: RwLock::new(HashMap::new()),
                started_at: Instant::now(),
                request_count: AtomicU64::new(0),
                request_id_seq: AtomicI64::new(0),
                account_cursor: AtomicU64::new(0),
                rate_window: parking_lot::Mutex::new(std::collections::VecDeque::new()),
                live_streams: RwLock::new(HashMap::new()),
                session_intents: RwLock::new(HashMap::new()),
                contexts: RwLock::new(contexts),
            }),
        })
    }

    pub fn config(&self) -> GatewayConfig {
        self.inner.config.read().clone()
    }

    pub fn config_path(&self) -> &PathBuf {
        &self.inner.config_path
    }

    pub fn data_dir(&self) -> &PathBuf {
        &self.inner.data_dir
    }

    pub fn db(&self) -> &Db {
        &self.inner.db
    }

    pub fn next_request_id(&self) -> String {
        format!(
            "xm-{}-{}",
            Utc::now().timestamp_millis(),
            self.inner.request_id_seq.fetch_add(1, Ordering::Relaxed) + 1
        )
    }

    fn next_account_cursor(&self) -> usize {
        self.inner.account_cursor.fetch_add(1, Ordering::Relaxed) as usize
    }

    fn allow_request(&self) -> bool {
        let limit = self.inner.config.read().server.requests_per_minute as usize;
        if limit == 0 {
            return true;
        }
        let now = Instant::now();
        let mut window = self.inner.rate_window.lock();
        while window
            .front()
            .map(|at| now.duration_since(*at) >= Duration::from_secs(60))
            .unwrap_or(false)
        {
            window.pop_front();
        }
        if window.len() >= limit {
            return false;
        }
        window.push_back(now);
        true
    }

    fn register_live_stream(&self, session: &str) -> broadcast::Sender<(i64, Bytes)> {
        let (tx, _) = broadcast::channel(256);
        self.inner
            .live_streams
            .write()
            .insert(session.to_string(), tx.clone());
        tx
    }

    fn live_stream(&self, session: &str) -> Option<broadcast::Sender<(i64, Bytes)>> {
        self.inner.live_streams.read().get(session).cloned()
    }

    fn finish_live_stream(&self, session: &str) {
        self.inner.live_streams.write().remove(session);
    }

    fn previous_intent(&self, conversation_id: &str) -> Option<String> {
        if conversation_id.is_empty() {
            return None;
        }
        let now = Utc::now().timestamp_millis();
        let ttl = 10 * 60 * 1000;
        let mut intents = self.inner.session_intents.write();
        intents.retain(|_, (_, at)| now.saturating_sub(*at) <= ttl);
        intents
            .get(conversation_id)
            .filter(|(_, at)| now.saturating_sub(*at) <= ttl)
            .map(|(intent, _)| intent.clone())
    }

    fn remember_intent(&self, conversation_id: &str, intent: &str) {
        if conversation_id.is_empty() || intent.trim().is_empty() {
            return;
        }
        let now = Utc::now().timestamp_millis();
        let mut intents = self.inner.session_intents.write();
        if intents.len() > 2000 {
            intents.retain(|_, (_, at)| now.saturating_sub(*at) <= 10 * 60 * 1000);
        }
        intents.insert(conversation_id.to_string(), (intent.to_string(), now));
    }

    fn record_route_plan(&self, plan: &RoutePlan, caller: &Caller) {
        // 意图继承是路由行为，不受观测开关影响；关闭观测只停止落库。
        self.remember_intent(&plan.conversation_id, &plan.intent);
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let selected_provider = plan
            .candidates
            .first()
            .map(|candidate| candidate.provider.clone())
            .unwrap_or_default();
        let record = RoutingDecisionRecord {
            id: plan.request_id.clone(),
            created_at: Utc::now().timestamp_millis(),
            tenant: caller.tenant.clone(),
            key_id: caller.key_id.clone(),
            conversation_id: plan.conversation_id.clone(),
            session_turn: plan.session_turn,
            mode: plan.mode.clone(),
            requested: plan.requested_model.clone(),
            intent: plan.intent.clone(),
            confidence: plan.confidence,
            intent_source: plan.intent_source.clone(),
            shadow_intent: plan.shadow_intent.clone(),
            shadow_confidence: plan.shadow_confidence,
            signals_json: plan
                .to_json()
                .get("signals")
                .cloned()
                .unwrap_or(Value::Null)
                .to_string(),
            candidates_json: plan
                .to_json()
                .get("candidates")
                .cloned()
                .unwrap_or(Value::Array(Vec::new()))
                .to_string(),
            selected: plan.selected.clone(),
            selected_provider,
            cascade_requested: plan.cascade_requested,
            cascade_mode: plan.cascade_mode.clone(),
            route_reason: plan.route_reason.clone(),
            config_revision: plan.config_revision,
            config_hash: plan.config_hash.clone(),
            classifier_version: plan.classifier_version.clone(),
        };
        let _ = self.db().record_routing_decision(&record);
        tracing::debug!("路由计划 {}", route_plan_summary(plan));
    }

    fn record_route_attempt(
        &self,
        request_id: &str,
        seq: i64,
        stage: &str,
        target: &providers::Target,
        status: i64,
        outcome: &str,
        latency_ms: i64,
        error: &str,
        reason: &str,
    ) {
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let _ = self.db().record_routing_attempt(&RoutingAttemptRecord {
            decision_id: request_id.to_string(),
            seq,
            stage: stage.to_string(),
            target: target.model.clone(),
            provider: target.provider.id.clone(),
            model: target.upstream_model.clone(),
            status,
            outcome: outcome.to_string(),
            latency_ms,
            ttft_ms: 0,
            prompt_tokens: 0,
            completion_tokens: 0,
            error: error.to_string(),
            reason: reason.to_string(),
        });
    }

    fn finish_route_plan(
        &self,
        request_id: &str,
        outcome: &str,
        status: i64,
        duration_ms: i64,
        ttft_ms: i64,
        prompt_tokens: i64,
        completion_tokens: i64,
        error: &str,
    ) {
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let _ = self.db().finish_routing_decision(
            request_id,
            outcome,
            status,
            duration_ms,
            ttft_ms,
            prompt_tokens,
            completion_tokens,
            error,
        );
    }

    fn mark_route_selected(&self, request_id: &str, selected: &str, provider: &str) {
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let _ = self
            .db()
            .update_routing_selected(request_id, selected, provider);
    }

    fn mark_route_cascade(&self, request_id: &str, used: bool, escalated: bool) {
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let _ = self
            .db()
            .update_routing_cascade(request_id, used, escalated);
    }

    fn context_put(&self, scope: &str, key: &str, value: Value) {
        self.inner
            .contexts
            .write()
            .entry(scope.to_string())
            .or_default()
            .insert(key.to_string(), value.clone());
        let _ = self.inner.db.context_put(scope, key, &value);
    }

    fn context_get(&self, scope: &str, key: &str) -> Option<Value> {
        self.inner
            .contexts
            .read()
            .get(scope)
            .and_then(|bucket| bucket.get(key).cloned())
    }

    fn context_delete(&self, scope: &str, key: &str) -> bool {
        let mut contexts = self.inner.contexts.write();
        let removed = contexts
            .get_mut(scope)
            .map(|bucket| bucket.remove(key).is_some())
            .unwrap_or(false);
        if contexts.get(scope).is_some_and(|bucket| bucket.is_empty()) {
            contexts.remove(scope);
        }
        drop(contexts);
        let _ = self.inner.db.context_delete(scope, key);
        removed
    }

    fn context_resolve(
        &self,
        key: &str,
        skill: Option<&str>,
        plugin: Option<&str>,
    ) -> Option<(String, Value)> {
        let mut scopes: Vec<String> = Vec::new();
        if let Some(plugin) = plugin.filter(|value| !value.is_empty()) {
            scopes.push(format!("plugin:{plugin}"));
        }
        if let Some(skill) = skill.filter(|value| !value.is_empty()) {
            scopes.push(format!("skill:{skill}"));
        }
        scopes.push("workspace:default".to_string());
        let contexts = self.inner.contexts.read();
        for scope in scopes {
            if let Some(value) = contexts.get(&scope).and_then(|bucket| bucket.get(key)) {
                return Some((scope, value.clone()));
            }
        }
        None
    }

    fn context_snapshot(&self, include_values: bool) -> Vec<Value> {
        let contexts = self.inner.contexts.read();
        let mut scopes: Vec<Value> = contexts
            .iter()
            .map(|(scope, bucket)| {
                let keys: Vec<Value> = bucket
                    .iter()
                    .map(|(key, value)| {
                        if include_values {
                            json!({"key": key, "value": value})
                        } else {
                            json!({"key": key})
                        }
                    })
                    .collect();
                json!({
                    "scope": scope,
                    "count": keys.len(),
                    "keys": keys,
                })
            })
            .collect();
        scopes.sort_by(|a, b| {
            a.get("scope")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .cmp(b.get("scope").and_then(|v| v.as_str()).unwrap_or(""))
        });
        scopes
    }

    pub fn health_snapshot(&self) -> Vec<Health> {
        let mut values: Vec<_> = self.inner.health.read().values().cloned().collect();
        values.sort_by(|a, b| a.provider.cmp(&b.provider));
        values
    }

    pub fn replace_config(&self, mut cfg: GatewayConfig) -> anyhow::Result<()> {
        config::normalize_config(&mut cfg);
        validate_config(&cfg)?;
        let current_revision = self.inner.config.read().revision;
        if cfg.revision <= current_revision {
            cfg.revision = current_revision.saturating_add(1);
        }
        config::save(&self.inner.config_path, &cfg)?;
        *self.inner.config.write() = cfg;
        Ok(())
    }

    fn prune_observability_now(&self) {
        let cfg = self.config();
        if !cfg.router.observation.enabled {
            return;
        }
        let days = cfg.router.observation.retention_days.max(1) as i64;
        let before = Utc::now().timestamp_millis() - days * 24 * 3600 * 1000;
        match self.db().prune_observability(before) {
            Ok((streams, requests, events, routes)) if streams + requests + events + routes > 0 => {
                tracing::info!(
                    "清理过期观测数据：流式会话 {streams}、请求 {requests}、Provider 事件 {events}、路由决策 {routes}"
                );
            }
            Ok(_) => {}
            Err(err) => tracing::warn!("清理过期观测数据失败: {err}"),
        }
    }

    pub fn start_background_tasks(&self) {
        let state = self.clone();
        tokio::spawn(async move {
            if state.plugins.enabled() {
                if let Err(err) = state.plugins.ensure_started().await {
                    tracing::warn!("Python 插件层启动失败: {err}");
                }
            }
        });
        let state = self.clone();
        tokio::spawn(async move {
            state.prune_observability_now();
            loop {
                sleep(Duration::from_secs(6 * 3600)).await;
                state.prune_observability_now();
            }
        });
        let state = self.clone();
        tokio::spawn(async move {
            let cfg = state.config();
            if !cfg.backup.enabled {
                return;
            }
            let interval = Duration::from_secs(cfg.backup.interval_hours.max(1) * 3600);
            loop {
                sleep(interval).await;
                let cfg = state.config();
                if !cfg.backup.enabled {
                    continue;
                }
                let dir = if cfg.backup.directory.trim().is_empty() {
                    state.data_dir().join("备份")
                } else {
                    PathBuf::from(&cfg.backup.directory)
                };
                if let Ok(path) = state.db().backup(&dir) {
                    tracing::info!("定时备份完成: {}", path.display());
                    Db::prune_backups(&dir, cfg.backup.keep);
                }
            }
        });
    }

    fn note_success(&self, provider: &str, latency_ms: i64) {
        let mut map = self.inner.health.write();
        let health = map
            .entry(provider.to_string())
            .or_insert_with(|| Health::new(provider));
        health.failures = 0;
        health.open_until = 0;
        health.last_status = 200;
        health.last_error.clear();
        health.last_latency_ms = latency_ms;
        health.total += 1;
    }

    fn note_failure(
        &self,
        provider: &str,
        config: &config::ProviderConfig,
        status: u16,
        error: &str,
    ) {
        let mut map = self.inner.health.write();
        let health = map
            .entry(provider.to_string())
            .or_insert_with(|| Health::new(provider));
        health.failures += 1;
        health.last_status = status as i64;
        health.last_error = error.chars().take(300).collect();
        health.total += 1;
        health.failed += 1;
        if health.failures >= config.failure_threshold.max(1) {
            health.open_until =
                Utc::now().timestamp_millis() + (config.cooldown_secs.max(1) as i64) * 1000;
        }
    }

    fn can_attempt(&self, provider: &str) -> bool {
        self.inner
            .health
            .read()
            .get(provider)
            .map(|h| !h.is_open())
            .unwrap_or(true)
    }
}

#[derive(Clone, Debug)]
struct Caller {
    key_id: String,
    tenant: String,
}

fn auth_error(message: &str) -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(providers::openai_error(
            401,
            message,
            "authentication_error",
        )),
    )
        .into_response()
}

fn rate_limited_response() -> Response {
    (
        StatusCode::TOO_MANY_REQUESTS,
        Json(providers::openai_error(
            429,
            "本机网关每分钟请求上限已到，请稍后重试或在设置中调高上限",
            "rate_limit_error",
        )),
    )
        .into_response()
}

fn authenticate(state: &AppState, headers: &HeaderMap, scope: &str) -> Result<Caller, Response> {
    let cfg = state.config();
    if !cfg.auth.enabled {
        return Ok(Caller {
            key_id: "auth-disabled".into(),
            tenant: "local".into(),
        });
    }
    let token = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .or_else(|| headers.get("x-api-key").and_then(|v| v.to_str().ok()))
        .or_else(|| headers.get("x-goog-api-key").and_then(|v| v.to_str().ok()))
        .unwrap_or("");
    if token.is_empty() {
        return Err(auth_error("缺少网关密钥"));
    }
    let key = cfg
        .auth
        .keys
        .iter()
        .find(|k| k.enabled && constant_time_eq(k.key.as_bytes(), token.as_bytes()));
    let key = match key {
        Some(key) => key,
        None => return Err(auth_error("网关密钥无效")),
    };
    if !key.scopes.is_empty() && !key.scopes.iter().any(|s| s == scope) {
        return Err(auth_error("当前密钥没有该权限"));
    }
    if key.daily_request_cap > 0 || key.daily_token_cap > 0 {
        let day = chrono::Local::now().format("%Y-%m-%d").to_string();
        let (tokens, requests) = state.db().daily_usage(&key.id, &day).unwrap_or((0, 0));
        if key.daily_request_cap > 0 && requests >= key.daily_request_cap as i64 {
            return Err((
                StatusCode::TOO_MANY_REQUESTS,
                Json(providers::openai_error(
                    429,
                    "该密钥今日请求额度已用尽",
                    "rate_limit_error",
                )),
            )
                .into_response());
        }
        if key.daily_token_cap > 0 && tokens >= key.daily_token_cap as i64 {
            return Err((
                StatusCode::TOO_MANY_REQUESTS,
                Json(providers::openai_error(
                    429,
                    "该密钥今日 Token 额度已用尽",
                    "rate_limit_error",
                )),
            )
                .into_response());
        }
    }
    Ok(Caller {
        key_id: key.id.clone(),
        tenant: key.tenant.clone(),
    })
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn requested_skill(headers: &HeaderMap) -> Option<String> {
    headers
        .get("x-xiaom-skill")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn validate_config(cfg: &GatewayConfig) -> anyhow::Result<()> {
    if cfg.providers.iter().any(|p| p.id.trim().is_empty()) {
        anyhow::bail!("Provider id 不能为空");
    }
    let mut ids = std::collections::HashSet::new();
    for provider in &cfg.providers {
        if !ids.insert(provider.id.clone()) {
            anyhow::bail!("Provider id 重复: {}", provider.id);
        }
        if provider.enabled && provider.base_url.trim().is_empty() && provider.kind != "ollama" {
            anyhow::bail!("Provider {} 已启用但 base_url 为空", provider.id);
        }
    }
    for key in &cfg.auth.keys {
        if key.key.len() < 16 {
            anyhow::bail!("网关密钥 {} 长度不足 16", key.id);
        }
    }
    Ok(())
}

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

async fn healthz() -> Response {
    Json(json!({
        "ok": true,
        "status": "live",
        "service": "xiaom-gateway",
        "version": env!("CARGO_PKG_VERSION")
    }))
    .into_response()
}

async fn list_models(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

fn request_record(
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

fn apply_route_headers(response: &mut Response, plan: &RoutePlan) {
    for (name, value) in routing::route_headers(plan) {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(&value),
        ) {
            response.headers_mut().insert(name, value);
        }
    }
}

fn route_plan_summary(plan: &RoutePlan) -> String {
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

/// 受控级联 preflight：只在非流式请求、规则置信度达到门槛、且意图允许降级时，
/// 先试一个轻量目标；失败、超时或上游非成功状态立即回到正常主链路。
async fn try_cascade_preflight(
    state: &AppState,
    cfg: &GatewayConfig,
    plan: &mut RoutePlan,
    body: &Value,
    request_id: &str,
    caller: &Caller,
    started: Instant,
    front_protocol: Protocol,
) -> Option<Response> {
    let cascade = &cfg.router.cascade;
    if !cascade.enabled
        || cascade.mode != "preflight"
        || plan.mode != "auto"
        || cascade.light_targets.is_empty()
    {
        return None;
    }
    if plan.confidence < cascade.quality_threshold {
        return None;
    }
    if !matches!(plan.intent.as_str(), "simple" | "creative" | "default") {
        return None;
    }
    let light = cascade
        .light_targets
        .iter()
        .find_map(|label| providers::target_for_label(cfg, label))?;
    if light.model == plan.selected {
        return None;
    }
    let accounts = light.provider.effective_accounts();
    if accounts.is_empty() {
        return None;
    }
    let (account_id, account_key) = providers::account_for(&light.provider, 0, 0);
    let prepared = providers::prepare(
        &light.provider,
        account_id,
        account_key,
        &light.upstream_model,
        front_protocol,
        body.clone(),
        false,
        1,
    );
    let wait = Duration::from_millis(cascade.max_extra_latency_ms.max(300));
    let result =
        tokio::time::timeout(wait, send_upstream(state, &prepared, false, request_id)).await;
    let response = match result {
        Err(_) => {
            state.record_route_attempt(
                request_id,
                1,
                "cascade_light",
                &light,
                0,
                "timeout",
                started.elapsed().as_millis() as i64,
                "轻量级联超过额外延迟上限",
                "",
            );
            return None;
        }
        Ok(Err(failure)) => {
            state.record_route_attempt(
                request_id,
                1,
                "cascade_light",
                &light,
                failure.status as i64,
                "upstream_error",
                started.elapsed().as_millis() as i64,
                &failure.message,
                "",
            );
            state.mark_route_cascade(request_id, true, true);
            return None;
        }
        Ok(Ok(response)) => response,
    };
    if !response.status().is_success() {
        state.record_route_attempt(
            request_id,
            1,
            "cascade_light",
            &light,
            response.status().as_u16() as i64,
            "http_error",
            started.elapsed().as_millis() as i64,
            "",
            "",
        );
        state.mark_route_cascade(request_id, true, true);
        return None;
    }
    state.record_route_attempt(
        request_id,
        1,
        "cascade_light",
        &light,
        200,
        "success",
        started.elapsed().as_millis() as i64,
        "",
        "",
    );
    state.mark_route_selected(request_id, &light.model, &light.provider.id);
    state.mark_route_cascade(request_id, true, false);
    let mut served_plan = plan.clone();
    served_plan.selected = light.model.clone();
    let response = complete_openai_nonstream(
        state.clone(),
        response,
        request_id.to_string(),
        caller.clone(),
        light.model.clone(),
        light.provider.id,
        prepared.upstream_protocol,
        started,
        plan.signals.context_length as i64,
        None,
        served_plan,
    )
    .await;
    Some(convert_protocol_response(response, front_protocol, &light.model).await)
}

/// 级联内部始终用 OpenAI 形状生成；协议入口在返回前换回客户端协议。
async fn convert_protocol_response(
    response: Response,
    front_protocol: Protocol,
    model: &str,
) -> Response {
    if front_protocol == Protocol::OpenAi {
        return response;
    }
    let (parts, body) = response.into_parts();
    let bytes = match axum::body::to_bytes(body, 32 * 1024 * 1024).await {
        Ok(bytes) => bytes,
        Err(err) => {
            let mut failed = Response::from_parts(
                parts,
                Body::from(
                    serde_json::to_vec(&providers::openai_error(
                        502,
                        &format!("读取级联响应失败: {err}"),
                        "upstream_read_error",
                    ))
                    .unwrap_or_default(),
                ),
            );
            *failed.status_mut() = StatusCode::BAD_GATEWAY;
            failed.headers_mut().insert(
                "content-type",
                HeaderValue::from_static("application/json; charset=utf-8"),
            );
            return failed;
        }
    };
    let value: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    let converted = match front_protocol {
        Protocol::Anthropic => convert_to_anthropic(&value, Protocol::OpenAi, model),
        Protocol::Gemini => convert_to_gemini(&value, Protocol::OpenAi, model),
        Protocol::OpenAi => value,
    };
    let payload = serde_json::to_vec(&converted).unwrap_or_default();
    let mut result = Response::from_parts(parts, Body::from(payload));
    result.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    result
}

/// 流式请求不做“先非流式试答再回放”的缓冲级联，避免把完整生成伪装成流式；
/// 置信度达标时直接把轻量目标提到首位，失败仍由既有候选循环回退。
fn prefer_stream_cascade_target(
    cfg: &GatewayConfig,
    plan: &mut RoutePlan,
    candidates: &mut Vec<providers::Target>,
) -> bool {
    let cascade = &cfg.router.cascade;
    if !cascade.enabled
        || cascade.mode != "preflight"
        || plan.mode != "auto"
        || cascade.light_targets.is_empty()
        || plan.confidence < cascade.quality_threshold
        || !matches!(plan.intent.as_str(), "simple" | "creative" | "default")
    {
        return false;
    }
    let Some(light) = cascade
        .light_targets
        .iter()
        .find_map(|label| providers::target_for_label(cfg, label))
    else {
        return false;
    };
    if light.model == plan.selected {
        return false;
    }
    let Some(index) = candidates
        .iter()
        .position(|item| item.model == light.model && item.provider.id == light.provider.id)
    else {
        return false;
    };
    if index > 0 {
        let target = candidates.remove(index);
        candidates.insert(0, target);
    }
    plan.cascade_requested = true;
    plan.selected = light.model.clone();
    if !plan.route_reason.is_empty() {
        plan.route_reason.push(';');
    }
    plan.route_reason.push_str("stream_cascade_light");
    true
}

async fn openai_chat(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let caller = match authenticate(&state, &headers, "chat") {
        Ok(caller) => caller,
        Err(response) => return response,
    };
    if !state.allow_request() {
        return rate_limited_response();
    }
    let stream = body
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let requested = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .to_string();
    let cfg = state.config();
    let skill = requested_skill(&headers);
    let request_id = state.next_request_id();
    let started = Instant::now();
    state.inner.request_count.fetch_add(1, Ordering::Relaxed);
    let (conversation_id, session_turn) = routing::session_meta(&headers);
    let previous_intent = state.previous_intent(&conversation_id);
    let (mut plan, mut candidates) = routing::build_plan(
        &cfg,
        &requested,
        &body,
        skill.as_deref(),
        session_turn,
        &conversation_id,
        &request_id,
        previous_intent.as_deref(),
    );
    state.record_route_plan(&plan, &caller);
    let cache_key = if cfg.cache.enabled
        && !stream
        && body.get("tools").is_none()
        && body.get("functions").is_none()
    {
        providers::request_cache_key(&requested, &body, skill.as_deref())
            .map(|key| format!("{key}:r{}", cfg.revision))
    } else {
        None
    };
    if let Some(key) = cache_key.as_deref() {
        if let Ok(Some(entry)) = state.db().cache_get(key) {
            let cached = entry.get("value").cloned().unwrap_or(Value::Null);
            let cache_provider = entry
                .get("provider")
                .and_then(|v| v.as_str())
                .unwrap_or("cache")
                .to_string();
            let prompt = entry
                .get("prompt_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let completion = entry
                .get("completion_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            plan.mode = "cache".into();
            plan.selected = format!("{cache_provider}/cache");
            state.mark_route_selected(&request_id, &plan.selected, &cache_provider);
            request_record(
                &state,
                &request_id,
                &caller,
                &requested,
                &cache_provider,
                200,
                started,
                0,
                false,
                prompt,
                completion,
                "",
            );
            state.finish_route_plan(
                &request_id,
                "cache_hit",
                200,
                started.elapsed().as_millis() as i64,
                0,
                prompt,
                completion,
                "",
            );
            let mut response =
                Response::new(Body::from(serde_json::to_vec(&cached).unwrap_or_default()));
            response.headers_mut().insert(
                "content-type",
                HeaderValue::from_static("application/json; charset=utf-8"),
            );
            response
                .headers_mut()
                .insert("x-xiaom-cache", HeaderValue::from_static("hit"));
            response.headers_mut().insert(
                "x-xiaom-request-id",
                HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
            );
            apply_route_headers(&mut response, &plan);
            return response;
        }
    }
    if candidates.is_empty() {
        state.finish_route_plan(
            &request_id,
            "no_compatible_candidate",
            503,
            started.elapsed().as_millis() as i64,
            0,
            plan.signals.context_length as i64,
            0,
            "没有与工具/视觉/上下文要求兼容的候选模型",
        );
        let error = providers::openai_error(
            503,
            "没有可用的候选 Provider。请检查模型能力、上下文窗口和网关分流配置。",
            "no_compatible_candidate",
        );
        request_record(
            &state,
            &request_id,
            &caller,
            &requested,
            "",
            503,
            started,
            0,
            stream,
            plan.signals.context_length as i64,
            0,
            "no_compatible_candidate",
        );
        let mut response = (StatusCode::SERVICE_UNAVAILABLE, Json(error)).into_response();
        apply_route_headers(&mut response, &plan);
        return response;
    }
    let account_cursor = state.next_account_cursor();
    let prompt_estimate = providers::extract_prompt_tokens(&body);
    let mut stream_cascade = false;
    if !stream {
        if let Some(response) = try_cascade_preflight(
            &state,
            &cfg,
            &mut plan,
            &body,
            &request_id,
            &caller,
            started,
            Protocol::OpenAi,
        )
        .await
        {
            return response;
        }
    } else {
        stream_cascade = prefer_stream_cascade_target(&cfg, &mut plan, &mut candidates);
    }
    let max_attempts = cfg.router.max_attempts.max(1);
    let mut attempt = 0usize;
    let mut attempt_seq = 0i64;
    let mut last_failure: Option<(u16, String, String)> = None;

    for (target_index, target) in candidates.iter().enumerate() {
        if attempt >= max_attempts {
            break;
        }
        if !state.can_attempt(&target.provider.id) {
            continue;
        }
        let accounts = target.provider.effective_accounts();
        if accounts.is_empty() {
            state.note_failure(
                &target.provider.id,
                &target.provider,
                401,
                "Provider 没有可用账户或密钥",
            );
            last_failure = Some((
                401,
                format!("Provider {} 没有可用账户或密钥", target.provider.id),
                target.provider.id.clone(),
            ));
            continue;
        }
        let provider_budget = (target.provider.max_retries as usize + 1).max(1);
        for account_index in 0..provider_budget {
            if attempt >= max_attempts {
                break;
            }
            attempt += 1;
            let (account_id, account_key) =
                providers::account_for(&target.provider, account_index, account_cursor);
            let prepared = providers::prepare(
                &target.provider,
                account_id,
                account_key,
                &target.upstream_model,
                Protocol::OpenAi,
                body.clone(),
                stream,
                attempt,
            );
            match send_upstream(&state, &prepared, stream, &request_id).await {
                Ok(response) => {
                    state.note_success(&target.provider.id, started.elapsed().as_millis() as i64);
                    plan.selected = target.model.clone();
                    if stream_cascade {
                        state.mark_route_cascade(&request_id, true, target_index > 0);
                    }
                    attempt_seq += 1;
                    state.record_route_attempt(
                        &request_id,
                        attempt_seq,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        target,
                        200,
                        "success",
                        started.elapsed().as_millis() as i64,
                        "",
                        if plan.mode == "auto" {
                            &plan.route_reason
                        } else {
                            ""
                        },
                    );
                    state.mark_route_selected(&request_id, &target.model, &target.provider.id);
                    if stream {
                        if prepared.upstream_protocol == Protocol::OpenAi {
                            let session_id = Uuid::new_v4().to_string();
                            let _ = state.db().create_stream(
                                &session_id,
                                &target.model,
                                &target.provider.id,
                                &providers::stream_request_summary(&body),
                                Protocol::OpenAi.as_str(),
                            );
                            request_record(
                                &state,
                                &request_id,
                                &caller,
                                &target.model,
                                &target.provider.id,
                                200,
                                started,
                                0,
                                true,
                                prompt_estimate,
                                0,
                                "",
                            );
                            return stream_openai(
                                state.clone(),
                                response,
                                session_id,
                                request_id,
                                target.model.clone(),
                                target.provider.id.clone(),
                                started,
                                prompt_estimate,
                                plan.clone(),
                            );
                        }
                        let session_id = Uuid::new_v4().to_string();
                        let _ = state.db().create_stream(
                            &session_id,
                            &target.model,
                            &target.provider.id,
                            &providers::stream_request_summary(&body),
                            Protocol::OpenAi.as_str(),
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            200,
                            started,
                            0,
                            true,
                            prompt_estimate,
                            0,
                            "",
                        );
                        return bridge_stream(
                            state.clone(),
                            response,
                            prepared.upstream_protocol,
                            Protocol::OpenAi,
                            session_id,
                            request_id,
                            target.model.clone(),
                            target.provider.id.clone(),
                            started,
                            prompt_estimate,
                            Some(plan.clone()),
                        );
                    }
                    return complete_openai_nonstream(
                        state.clone(),
                        response,
                        request_id,
                        caller,
                        target.model.clone(),
                        target.provider.id.clone(),
                        prepared.upstream_protocol,
                        started,
                        prompt_estimate,
                        cache_key.clone(),
                        plan.clone(),
                    )
                    .await;
                }
                Err(failure) => {
                    state.note_failure(
                        &target.provider.id,
                        &target.provider,
                        failure.status,
                        &failure.message,
                    );
                    let _ = state.db().record_provider_event(
                        &request_id,
                        &target.provider.id,
                        &prepared.account_id,
                        &target.upstream_model,
                        "upstream_error",
                        failure.status as i64,
                        &failure.message,
                    );
                    last_failure = Some((
                        failure.status,
                        failure.message.clone(),
                        target.provider.id.clone(),
                    ));
                    attempt_seq += 1;
                    state.record_route_attempt(
                        &request_id,
                        attempt_seq,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        target,
                        failure.status as i64,
                        "upstream_error",
                        started.elapsed().as_millis() as i64,
                        &failure.message,
                        "",
                    );
                    if !failure.retryable {
                        // 上游明确拒绝（如 401/402/403）时，换账户重试没有意义，但分类路由的备用目标仍应尝试。
                        let 还有备用目标 = candidates
                            .iter()
                            .skip(target_index + 1)
                            .any(|候选| state.can_attempt(&候选.provider.id));
                        if 还有备用目标 {
                            break;
                        }
                        let error = providers::openai_error(
                            failure.status,
                            &failure.message,
                            "upstream_error",
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            failure.status as i64,
                            started,
                            0,
                            stream,
                            0,
                            0,
                            &failure.message,
                        );
                        state.finish_route_plan(
                            &request_id,
                            "failure",
                            failure.status as i64,
                            started.elapsed().as_millis() as i64,
                            0,
                            0,
                            0,
                            &failure.message,
                        );
                        let mut response = (
                            StatusCode::from_u16(failure.status).unwrap_or(StatusCode::BAD_GATEWAY),
                            Json(error),
                        )
                            .into_response();
                        apply_route_headers(&mut response, &plan);
                        return response;
                    }
                    let backoff = failure.retry_after.unwrap_or(0).max(
                        (200u64.saturating_mul(1u64 << attempt.min(5))) + (attempt as u64 % 3) * 50,
                    );
                    sleep(Duration::from_millis(backoff.min(5000))).await;
                }
            }
        }
    }
    let (status, message, provider, error_code) = match last_failure {
        Some((status, message, provider)) => (status, message, provider, "all_providers_failed"),
        None => (
            503,
            "所有候选 Provider 正在冷却中（最近上游限流或失败），请稍后重试".to_string(),
            "cooldown".to_string(),
            "all_providers_cooling",
        ),
    };
    let http_status = if status == 429 || status == 503 {
        status
    } else {
        502
    };
    let error = providers::openai_error(
        http_status,
        &format!("所有候选 Provider 暂不可用: {message}"),
        error_code,
    );
    request_record(
        &state,
        &request_id,
        &caller,
        &requested,
        &provider,
        http_status as i64,
        started,
        0,
        stream,
        0,
        0,
        &message,
    );
    state.finish_route_plan(
        &request_id,
        if error_code == "all_providers_cooling" {
            "all_providers_cooling"
        } else {
            "failure"
        },
        http_status as i64,
        started.elapsed().as_millis() as i64,
        0,
        0,
        0,
        &message,
    );
    let mut response = (
        StatusCode::from_u16(http_status).unwrap_or(StatusCode::BAD_GATEWAY),
        Json(error),
    )
        .into_response();
    apply_route_headers(&mut response, &plan);
    response
}

struct UpstreamFailure {
    status: u16,
    message: String,
    retryable: bool,
    retry_after: Option<u64>,
}

async fn send_upstream(
    state: &AppState,
    prepared: &Prepared,
    stream: bool,
    request_id: &str,
) -> Result<reqwest::Response, UpstreamFailure> {
    let provider = &prepared.provider;
    let mut builder = state
        .inner
        .http
        .request(reqwest::Method::POST, &prepared.url)
        .timeout(Duration::from_secs(provider.timeout_secs.max(5)))
        .header("content-type", "application/json");
    if stream {
        builder = builder.header("accept", "text/event-stream");
    } else {
        builder = builder.header("accept", "application/json");
    }
    let kind = prepared.provider_kind.as_str();
    if !prepared.account_key.is_empty() {
        match kind {
            "anthropic" => {
                builder = builder
                    .header("x-api-key", &prepared.account_key)
                    .header("anthropic-version", "2023-06-01");
            }
            "gemini" => {
                builder = builder.header("x-goog-api-key", &prepared.account_key);
            }
            _ => {
                builder =
                    builder.header("authorization", format!("Bearer {}", prepared.account_key));
            }
        }
    }
    for (name, value) in &provider.headers {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) {
            builder = builder.header(name, value);
        }
    }
    let response = match builder.json(&prepared.body).send().await {
        Ok(response) => response,
        Err(err) => {
            let message = format!("网络请求失败: {err}");
            let _ = state.db().record_provider_event(
                request_id,
                &prepared.provider_id,
                &prepared.account_id,
                &prepared.upstream_model,
                "network_error",
                0,
                &message,
            );
            return Err(UpstreamFailure {
                status: 502,
                message,
                retryable: true,
                retry_after: None,
            });
        }
    };
    let status = response.status();
    if status.is_success() {
        let _ = state.db().record_provider_event(
            request_id,
            &prepared.provider_id,
            &prepared.account_id,
            &prepared.upstream_model,
            "success",
            status.as_u16() as i64,
            "",
        );
        return Ok(response);
    }
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok());
    let body = response.text().await.unwrap_or_default();
    let message = format!(
        "Provider {} 返回 HTTP {}: {}",
        prepared.provider_id,
        status.as_u16(),
        body.chars().take(600).collect::<String>()
    );
    let retryable = status.as_u16() == 408
        || status.as_u16() == 425
        || status.as_u16() == 429
        || status.is_server_error();
    Err(UpstreamFailure {
        status: status.as_u16(),
        message,
        retryable,
        retry_after,
    })
}

fn extract_openai_delta(bytes: &[u8]) -> (String, String, Option<i64>, Option<i64>) {
    let text = String::from_utf8_lossy(bytes);
    let mut delta = String::new();
    let mut finish = String::new();
    let mut prompt_tokens = None;
    let mut completion_tokens = None;
    for line in text.lines() {
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.trim();
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        if let Ok(value) = serde_json::from_str::<Value>(data) {
            if let Some(choices) = value.get("choices").and_then(|v| v.as_array()) {
                for choice in choices {
                    if let Some(s) = choice.pointer("/delta/content").and_then(|v| v.as_str()) {
                        delta.push_str(s);
                    }
                    if let Some(s) = choice.get("finish_reason").and_then(|v| v.as_str()) {
                        finish = s.to_string();
                    }
                }
            }
            if let Some(usage) = value.get("usage") {
                prompt_tokens = usage
                    .get("prompt_tokens")
                    .and_then(|v| v.as_i64())
                    .or(prompt_tokens);
                completion_tokens = usage
                    .get("completion_tokens")
                    .and_then(|v| v.as_i64())
                    .or(completion_tokens);
            }
        }
    }
    (delta, finish, prompt_tokens, completion_tokens)
}

fn stream_openai(
    state: AppState,
    upstream: reqwest::Response,
    session_id: String,
    request_id: String,
    model: String,
    provider: String,
    started: Instant,
    prompt_estimate: i64,
    plan: RoutePlan,
) -> Response {
    let db = state.db().clone();
    let session = session_id.clone();
    let record_id = request_id.clone();
    let live = state.register_live_stream(&session_id);
    let (tx, rx) = mpsc::channel::<Result<Bytes, io::Error>>(128);
    tokio::spawn(async move {
        let mut upstream_stream = upstream.bytes_stream();
        let mut seq = 0i64;
        let mut saw_done = false;
        let mut first_bytes_at: Option<Instant> = None;
        let mut prompt_tokens = prompt_estimate;
        let mut completion_tokens = 0i64;
        let mut completion_chars = 0i64;
        // SSE 事件可能跨多个网络分块；按空行边界缓冲后再解析，避免 content/usage 被拆包漏读。
        let mut parse_buffer = String::new();
        let mut utf8 = 流式UTF8::default();
        while let Some(item) = upstream_stream.next().await {
            match item {
                Ok(bytes) => {
                    if first_bytes_at.is_none() {
                        first_bytes_at = Some(Instant::now());
                    }
                    let 文本 = utf8.推入(&bytes);
                    parse_buffer.push_str(&文本.replace("\r\n", "\n"));
                    let mut event_done = false;
                    while let Some(position) = parse_buffer.find("\n\n") {
                        let mut event = parse_buffer[..position].to_string();
                        parse_buffer.drain(..position + 2);
                        // 每个 SSE 事件单独编号，客户端才能按 id 精确续传；一个网络分块里可能包含多个事件。
                        event.push_str("\n\n");
                        seq += 1;
                        if event.contains("[DONE]") {
                            let _ = db.append_stream_chunk(&session, seq, &event, "", "stop");
                            let numbered = 带序号(seq, event.as_bytes());
                            let _ = live.send((seq, numbered.clone()));
                            let _ = tx.send(Ok(numbered)).await;
                            event_done = true;
                            break;
                        }
                        let (event_delta, event_finish, usage_prompt, usage_completion) =
                            extract_openai_delta(event.as_bytes());
                        completion_chars += event_delta.chars().count() as i64;
                        if let Some(value) = usage_prompt {
                            prompt_tokens = value;
                        }
                        if let Some(value) = usage_completion {
                            completion_tokens = value;
                        }
                        let _ = db.append_stream_chunk(
                            &session,
                            seq,
                            &event,
                            &event_delta,
                            &event_finish,
                        );
                        let numbered = 带序号(seq, event.as_bytes());
                        let _ = live.send((seq, numbered.clone()));
                        if tx.send(Ok(numbered)).await.is_err() {
                            // 客户端断开后继续消费上游并持久化，断点仍可恢复。
                        }
                    }
                    if event_done {
                        saw_done = true;
                        break;
                    }
                }
                Err(err) => {
                    let message = format!("SSE 上游中断: {err}");
                    let _ = db.finish_stream(&session, "error");
                    let ttft = first_bytes_at
                        .map(|at| at.saturating_duration_since(started).as_millis() as i64)
                        .unwrap_or(0);
                    let final_completion = if completion_tokens > 0 {
                        completion_tokens
                    } else {
                        (completion_chars / 3).max(0)
                    };
                    let _ = db.finish_request(
                        &record_id,
                        started.elapsed().as_millis() as i64,
                        ttft,
                        502,
                        prompt_tokens,
                        final_completion,
                        &message,
                    );
                    state.finish_route_plan(
                        &record_id,
                        "stream_error",
                        502,
                        started.elapsed().as_millis() as i64,
                        ttft,
                        prompt_tokens,
                        final_completion,
                        &message,
                    );
                    let error = Bytes::from(format!(
                        "data: {}\n\n",
                        providers::openai_error(502, &message, "upstream_stream_error")
                    ));
                    let numbered_error = 带序号(seq + 1, &error);
                    let _ = live.send((seq + 1, numbered_error.clone()));
                    let _ = tx.send(Ok(numbered_error)).await;
                    state.finish_live_stream(&session);
                    return;
                }
            }
        }
        if !saw_done && !parse_buffer.trim().is_empty() {
            let mut event = std::mem::take(&mut parse_buffer);
            event.push_str("\n\n");
            seq += 1;
            let (event_delta, event_finish, usage_prompt, usage_completion) =
                extract_openai_delta(event.as_bytes());
            completion_chars += event_delta.chars().count() as i64;
            if let Some(value) = usage_prompt {
                prompt_tokens = value;
            }
            if let Some(value) = usage_completion {
                completion_tokens = value;
            }
            let _ = db.append_stream_chunk(&session, seq, &event, &event_delta, &event_finish);
            let numbered = 带序号(seq, event.as_bytes());
            let _ = live.send((seq, numbered.clone()));
            let _ = tx.send(Ok(numbered)).await;
        }
        if !saw_done {
            let done = Bytes::from("data: [DONE]\n\n");
            let _ = db.append_stream_chunk(&session, seq + 1, "data: [DONE]\n\n", "", "stop");
            let numbered_done = 带序号(seq + 1, &done);
            let _ = live.send((seq + 1, numbered_done.clone()));
            let _ = tx.send(Ok(numbered_done)).await;
        }
        let _ = db.finish_stream(&session, "completed");
        state.finish_live_stream(&session);
        let ttft = first_bytes_at
            .map(|at| at.saturating_duration_since(started).as_millis() as i64)
            .unwrap_or(0);
        let final_completion = if completion_tokens > 0 {
            completion_tokens
        } else {
            (completion_chars / 3).max(0)
        };
        let _ = db.finish_request(
            &record_id,
            started.elapsed().as_millis() as i64,
            ttft,
            200,
            prompt_tokens,
            final_completion,
            "",
        );
        state.finish_route_plan(
            &record_id,
            "success",
            200,
            started.elapsed().as_millis() as i64,
            ttft,
            prompt_tokens,
            final_completion,
            "",
        );
    });
    let body = Body::from_stream(ReceiverStream::new(rx));
    let mut response = Response::new(body);
    *response.status_mut() = StatusCode::OK;
    response.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    response.headers_mut().insert(
        "cache-control",
        HeaderValue::from_static("no-cache, no-transform"),
    );
    response
        .headers_mut()
        .insert("x-accel-buffering", HeaderValue::from_static("no"));
    response.headers_mut().insert(
        "x-xiaom-session-id",
        HeaderValue::from_str(&session_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-request-id",
        HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-provider",
        HeaderValue::from_str(&provider).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    apply_route_headers(&mut response, &plan);
    let _ = model;
    response
}

fn openai_tool_chunk(
    model: &str,
    index: usize,
    id: Option<&str>,
    name: Option<&str>,
    arguments: Option<&str>,
) -> Bytes {
    let mut function = serde_json::Map::new();
    if let Some(name) = name {
        function.insert("name".into(), json!(name));
    }
    if let Some(arguments) = arguments {
        function.insert("arguments".into(), json!(arguments));
    }
    let mut call = serde_json::Map::new();
    call.insert("index".into(), json!(index));
    if let Some(id) = id {
        call.insert("id".into(), json!(id));
        call.insert("type".into(), json!("function"));
    }
    call.insert("function".into(), Value::Object(function));
    Bytes::from(format!(
        "data: {}\n\n",
        json!({
            "id": "chatcmpl-xiaom-bridge",
            "object": "chat.completion.chunk",
            "created": Utc::now().timestamp(),
            "model": model,
            "choices": [{
                "index": 0,
                "delta": {"tool_calls": [Value::Object(call)]},
                "finish_reason": null
            }]
        })
    ))
}

fn openai_sse_chunk(
    model: &str,
    content: Option<&str>,
    finish_reason: Option<&str>,
    usage: Option<Value>,
) -> Bytes {
    let delta = content
        .map(|text| json!({"content": text}))
        .unwrap_or_else(|| json!({}));
    let mut payload = json!({
        "id": "chatcmpl-xiaom-bridge",
        "object": "chat.completion.chunk",
        "created": Utc::now().timestamp(),
        "model": model,
        "choices": [{
            "index": 0,
            "delta": delta,
            "finish_reason": finish_reason,
        }],
    });
    if let Some(usage) = usage {
        payload
            .as_object_mut()
            .map(|obj| obj.insert("usage".into(), usage));
    }
    Bytes::from(format!("data: {}\n\n", payload))
}

fn native_stream_text(protocol: Protocol, value: &Value) -> String {
    match protocol {
        Protocol::Anthropic => value
            .pointer("/delta/text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        Protocol::Gemini => value
            .pointer("/candidates/0/content/parts")
            .and_then(|v| v.as_array())
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|part| part.get("text").and_then(|v| v.as_str()))
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default(),
        Protocol::OpenAi => value
            .pointer("/choices/0/delta/content")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    }
}

fn upstream_text(value: &Value, protocol: Protocol) -> String {
    match protocol {
        Protocol::OpenAi => value
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        Protocol::Anthropic => value
            .get("content")
            .and_then(|v| v.as_array())
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| item.get("text").and_then(|v| v.as_str()))
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default(),
        Protocol::Gemini => value
            .pointer("/candidates/0/content/parts")
            .and_then(|v| v.as_array())
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|part| part.get("text").and_then(|v| v.as_str()))
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default(),
    }
}

fn tool_calls_for_front(value: &Value, upstream: Protocol, model: &str) -> Value {
    let calls: Vec<Value> = match upstream {
        Protocol::OpenAi => value
            .pointer("/choices/0/message/tool_calls")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default(),
        Protocol::Anthropic => value
            .get("content")
            .and_then(|v| v.as_array())
            .map(|items| {
                items
                    .iter()
                    .filter(|item| item.get("type").and_then(|v| v.as_str()) == Some("tool_use"))
                    .map(|item| {
                        let id = item.get("id").cloned().unwrap_or_else(|| json!(format!("call_xiaom_{}", Uuid::new_v4().simple())));
                        json!({
                            "id": id,
                            "type": "function",
                            "function": {
                                "name": item.get("name").cloned().unwrap_or(json!("tool")),
                                "arguments": item.get("input").cloned().unwrap_or(json!({})).to_string()
                            }
                        })
                    })
                    .collect()
            })
            .unwrap_or_default(),
        Protocol::Gemini => value
            .pointer("/candidates/0/content/parts")
            .and_then(|v| v.as_array())
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|part| part.get("functionCall"))
                    .map(|call| {
                        json!({
                            "id": format!("call_xiaom_{}", Uuid::new_v4().simple()),
                            "type": "function",
                            "function": {
                                "name": call.get("name").cloned().unwrap_or(json!("tool")),
                                "arguments": call.get("args").cloned().unwrap_or(json!({})).to_string()
                            }
                        })
                    })
                    .collect()
            })
            .unwrap_or_default(),
    };
    let _ = model;
    json!(calls)
}

fn convert_to_anthropic(value: &Value, upstream: Protocol, model: &str) -> Value {
    let text = upstream_text(value, upstream);
    let calls = tool_calls_for_front(value, upstream, model);
    let mut content = Vec::new();
    if !text.is_empty() {
        content.push(json!({"type":"text","text":text}));
    }
    for call in calls.as_array().cloned().unwrap_or_default() {
        let input = call
            .pointer("/function/arguments")
            .and_then(|v| v.as_str())
            .map(|raw| serde_json::from_str::<Value>(raw).unwrap_or(json!({})))
            .unwrap_or(json!({}));
        content.push(json!({
            "type": "tool_use",
            "id": call.get("id").cloned().unwrap_or_else(|| json!(format!("call_xiaom_{}", Uuid::new_v4().simple()))),
            "name": call.pointer("/function/name").cloned().unwrap_or(json!("tool")),
            "input": input
        }));
    }
    let stop = if calls.as_array().map(|v| v.is_empty()).unwrap_or(true) {
        "end_turn"
    } else {
        "tool_use"
    };
    let (prompt, completion) = match upstream {
        Protocol::OpenAi => (
            value
                .pointer("/usage/prompt_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
            value
                .pointer("/usage/completion_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        ),
        Protocol::Gemini => (
            value
                .pointer("/usageMetadata/promptTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
            value
                .pointer("/usageMetadata/candidatesTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        ),
        Protocol::Anthropic => (
            value
                .pointer("/usage/input_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
            value
                .pointer("/usage/output_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        ),
    };
    json!({
        "id": format!("msg_xiaom_{}", Uuid::new_v4().simple()),
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": content,
        "stop_reason": stop,
        "stop_sequence": null,
        "usage": {"input_tokens": prompt, "output_tokens": completion}
    })
}

fn convert_to_gemini(value: &Value, upstream: Protocol, model: &str) -> Value {
    let text = upstream_text(value, upstream);
    let calls = tool_calls_for_front(value, upstream, model);
    let mut parts = Vec::new();
    if !text.is_empty() {
        parts.push(json!({"text":text}));
    }
    for call in calls.as_array().cloned().unwrap_or_default() {
        let args = call
            .pointer("/function/arguments")
            .and_then(|v| v.as_str())
            .map(|raw| serde_json::from_str::<Value>(raw).unwrap_or(json!({})))
            .unwrap_or(json!({}));
        parts.push(json!({
            "functionCall": {
                "name": call.pointer("/function/name").cloned().unwrap_or(json!("tool")),
                "args": args
            }
        }));
    }
    let (prompt, completion) = match upstream {
        Protocol::OpenAi => (
            value
                .pointer("/usage/prompt_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
            value
                .pointer("/usage/completion_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        ),
        Protocol::Anthropic => (
            value
                .pointer("/usage/input_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
            value
                .pointer("/usage/output_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        ),
        Protocol::Gemini => (
            value
                .pointer("/usageMetadata/promptTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
            value
                .pointer("/usageMetadata/candidatesTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        ),
    };
    json!({
        "candidates": [{
            "content": {"parts": parts, "role": "model"},
            "finishReason": "STOP",
            "index": 0
        }],
        "usageMetadata": {
            "promptTokenCount": prompt,
            "candidatesTokenCount": completion,
            "totalTokenCount": prompt + completion
        },
        "modelVersion": model
    })
}

fn bridge_usage(protocol: Protocol, value: &Value) -> Option<Value> {
    match protocol {
        Protocol::Anthropic => {
            let input = value
                .pointer("/message/usage/input_tokens")
                .or_else(|| value.pointer("/usage/input_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let output = value
                .pointer("/usage/output_tokens")
                .or_else(|| value.pointer("/delta/usage/output_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            (input > 0 || output > 0).then(|| {
                json!({
                    "prompt_tokens": input,
                    "completion_tokens": output,
                    "total_tokens": input + output,
                })
            })
        }
        Protocol::Gemini => {
            let input = value
                .pointer("/usageMetadata/promptTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let output = value
                .pointer("/usageMetadata/candidatesTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let total = value
                .pointer("/usageMetadata/totalTokenCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(input + output);
            (total > 0).then(|| {
                json!({
                    "prompt_tokens": input,
                    "completion_tokens": output,
                    "total_tokens": total,
                })
            })
        }
        Protocol::OpenAi => value.get("usage").cloned(),
    }
}

fn bridge_native_error(front: Protocol, message: &str) -> Bytes {
    match front {
        Protocol::Anthropic => Bytes::from(format!(
            "event: error\ndata: {}\n\n",
            json!({"type":"error","error":{"type":"api_error","message":message}})
        )),
        Protocol::Gemini => Bytes::from(format!(
            "data: {}\n\n",
            json!({"error":{"code":502,"message":message,"status":"INTERNAL"}})
        )),
        Protocol::OpenAi => Bytes::from(format!(
            "data: {}\n\n",
            providers::openai_error(502, message, "upstream_stream_error")
        )),
    }
}

fn anthropic_tool_start(index: i64, id: &str, name: &str) -> Bytes {
    Bytes::from(format!(
        "event: content_block_start\ndata: {}\n\n",
        json!({"type":"content_block_start","index":index,"content_block":{"type":"tool_use","id":id,"name":name,"input":{}}})
    ))
}

fn anthropic_tool_delta(index: i64, partial: &str) -> Bytes {
    Bytes::from(format!(
        "event: content_block_delta\ndata: {}\n\n",
        json!({"type":"content_block_delta","index":index,"delta":{"type":"input_json_delta","partial_json":partial}})
    ))
}

fn anthropic_tool_stop(index: i64) -> Bytes {
    Bytes::from(format!(
        "event: content_block_stop\ndata: {}\n\n",
        json!({"type":"content_block_stop","index":index})
    ))
}

fn gemini_function_call_chunk(model: &str, name: &str, args: &str) -> Bytes {
    let args_value: Value = serde_json::from_str(args).unwrap_or(json!({}));
    Bytes::from(format!(
        "data: {}\n\n",
        json!({"candidates":[{"content":{"parts":[{"functionCall":{"name":name,"args":args_value}}],"role":"model"},"index":0}],"modelVersion":model})
    ))
}

fn bridge_start(front: Protocol, model: &str, message_id: &str) -> Bytes {
    match front {
        Protocol::Anthropic => Bytes::from(format!(
            "event: message_start\ndata: {}\n\nevent: content_block_start\ndata: {}\n\n",
            json!({"type":"message_start","message":{"id":message_id,"type":"message","role":"assistant","content":[],"model":model,"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":0,"output_tokens":0}}}),
            json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}})
        )),
        Protocol::Gemini => Bytes::new(),
        Protocol::OpenAi => Bytes::new(),
    }
}

fn bridge_text(front: Protocol, model: &str, text: &str) -> Bytes {
    match front {
        Protocol::Anthropic => Bytes::from(format!(
            "event: content_block_delta\ndata: {}\n\n",
            json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":text}})
        )),
        Protocol::Gemini => Bytes::from(format!(
            "data: {}\n\n",
            json!({"candidates":[{"content":{"parts":[{"text":text}],"role":"model"},"index":0}],"modelVersion":model})
        )),
        Protocol::OpenAi => openai_sse_chunk(model, Some(text), None, None),
    }
}

fn bridge_end(
    front: Protocol,
    model: &str,
    message_id: &str,
    usage: Option<&Value>,
    finish_reason: &str,
) -> Vec<Bytes> {
    match front {
        Protocol::Anthropic => {
            let output_tokens = usage
                .and_then(|u| u.get("completion_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let input_tokens = usage
                .and_then(|u| u.get("prompt_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            vec![
                Bytes::from(format!(
                    "event: message_delta\ndata: {}\n\n",
                    json!({"type":"message_delta","delta":{"stop_reason":if finish_reason == "tool_calls" { "tool_use" } else { "end_turn" },"stop_sequence":null},"usage":{"input_tokens":input_tokens,"output_tokens":output_tokens}})
                )),
                Bytes::from(format!(
                    "event: message_stop\ndata: {}\n\n",
                    json!({"type":"message_stop","message_id":message_id})
                )),
            ]
        }
        Protocol::Gemini => {
            let prompt_tokens = usage
                .and_then(|u| u.get("prompt_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let completion_tokens = usage
                .and_then(|u| u.get("completion_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            vec![Bytes::from(format!(
                "data: {}\n\n",
                json!({"candidates":[{"content":{"parts":[{"text":""}],"role":"model"},"finishReason":"STOP","index":0}],"usageMetadata":{"promptTokenCount":prompt_tokens,"candidatesTokenCount":completion_tokens,"totalTokenCount":prompt_tokens + completion_tokens},"modelVersion":model})
            ))]
        }
        Protocol::OpenAi => {
            let mut out = vec![openai_sse_chunk(
                model,
                None,
                Some(finish_reason),
                usage.cloned(),
            )];
            out.push(Bytes::from("data: [DONE]\n\n"));
            out
        }
    }
}

/// 把 Anthropic/Gemini 的 SSE 事件实时翻译成 OpenAI 兼容 SSE。
/// 每个上游事件完成解析后立刻向下游写一个 chunk，不整段缓冲。
fn bridge_stream(
    state: AppState,
    upstream: reqwest::Response,
    upstream_protocol: Protocol,
    front_protocol: Protocol,
    session_id: String,
    request_id: String,
    model: String,
    provider: String,
    started: Instant,
    prompt_estimate: i64,
    plan: Option<RoutePlan>,
) -> Response {
    let (tx, rx) = mpsc::channel::<Result<Bytes, io::Error>>(128);
    let db = state.db().clone();
    let session = session_id.clone();
    let bridge_model = model.clone();
    let bridge_request = request_id.clone();
    let trace_plan = plan.clone();
    let header_provider = provider.clone();
    let message_id = format!("msg_xiaom_{}", Uuid::new_v4().simple());
    let live = state.register_live_stream(&session_id);
    tokio::spawn(async move {
        let mut upstream_stream = upstream.bytes_stream();
        let mut buffer = String::new();
        let mut utf8 = 流式UTF8::default();
        let mut full_text = String::new();
        let mut first_at: Option<Instant> = None;
        let mut seq = 0i64;
        let mut finished = false;
        let mut usage: Option<Value> = None;
        let mut tool_called = false;
        let mut tool_index = 0usize;
        let mut tool_slots: HashMap<i64, usize> = HashMap::new();
        // 前端为 Anthropic/Gemini 时的工具事件状态
        let mut anth_text_open = true;
        let mut anth_next_block: i64 = 1;
        let mut anth_openai_blocks: HashMap<usize, i64> = HashMap::new();
        let mut anth_upstream_blocks: HashMap<i64, i64> = HashMap::new();
        let mut anth_tool_names: HashMap<i64, String> = HashMap::new();
        let mut anth_tool_args: HashMap<i64, String> = HashMap::new();
        let mut gemini_tools: HashMap<usize, (String, String, String)> = HashMap::new();
        macro_rules! push_stream_chunk {
            ($chunk:expr) => {{
                seq += 1;
                let chunk = $chunk;
                let raw = String::from_utf8_lossy(&chunk).to_string();
                let _ = db.append_stream_chunk(&session, seq, &raw, "", "");
                let numbered = 带序号(seq, &chunk);
                let _ = live.send((seq, numbered.clone()));
                let _ = tx.send(Ok(numbered)).await;
            }};
        }
        let start = bridge_start(front_protocol, &bridge_model, &message_id);
        if !start.is_empty() {
            seq += 1;
            let raw = String::from_utf8_lossy(&start).to_string();
            let _ = db.append_stream_chunk(&session, seq, &raw, "", "");
            let numbered_start = 带序号(seq, &start);
            let _ = live.send((seq, numbered_start.clone()));
            let _ = tx.send(Ok(numbered_start)).await;
        }
        while let Some(item) = upstream_stream.next().await {
            let bytes = match item {
                Ok(bytes) => bytes,
                Err(err) => {
                    let message = format!("上游流中断: {err}");
                    let prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(prompt_estimate);
                    let completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or_else(|| (full_text.chars().count() as i64 / 3).max(0));
                    let duration = started.elapsed().as_millis() as i64;
                    let ttft = first_at
                        .map(|at| at.saturating_duration_since(started).as_millis() as i64)
                        .unwrap_or(duration);
                    let _ = db.finish_request(
                        &bridge_request,
                        duration,
                        ttft,
                        502,
                        prompt,
                        completion,
                        &message,
                    );
                    if trace_plan.is_some() {
                        state.finish_route_plan(
                            &bridge_request,
                            "stream_error",
                            502,
                            duration,
                            ttft,
                            prompt,
                            completion,
                            &message,
                        );
                    }
                    seq += 1;
                    let error = bridge_native_error(front_protocol, &message);
                    let raw = String::from_utf8_lossy(&error).to_string();
                    let _ = db.append_stream_chunk(&session, seq, &raw, "", "error");
                    let numbered_error = 带序号(seq, &error);
                    let _ = live.send((seq, numbered_error.clone()));
                    let _ = tx.send(Ok(numbered_error)).await;
                    let _ = db.finish_stream(&session, "error");
                    state.finish_live_stream(&session);
                    return;
                }
            };
            if first_at.is_none() {
                first_at = Some(Instant::now());
            }
            let 文本 = utf8.推入(&bytes);
            buffer.push_str(&文本.replace("\r\n", "\n"));
            while let Some(position) = buffer.find("\n\n") {
                let event = buffer[..position].to_string();
                buffer.drain(..position + 2);
                let data = event
                    .lines()
                    .filter_map(|line| line.strip_prefix("data:"))
                    .map(str::trim_start)
                    .collect::<Vec<_>>()
                    .join("\n");
                if data.is_empty() {
                    continue;
                }
                if data.trim() == "[DONE]" {
                    finished = true;
                    break;
                }
                let value: Value = match serde_json::from_str(&data) {
                    Ok(value) => value,
                    Err(_) => continue,
                };
                if let Some(usage_value) = bridge_usage(upstream_protocol, &value) {
                    let previous_prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let previous_completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let next_prompt = usage_value
                        .get("prompt_tokens")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let next_completion = usage_value
                        .get("completion_tokens")
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    // Anthropic 的 message_start 带 input_tokens，message_delta 只带 output_tokens；
                    // 合并时不能因为后一个事件缺少 prompt 就把已有 prompt 覆盖成 0。
                    let merged_prompt = if next_prompt > 0 {
                        next_prompt
                    } else {
                        previous_prompt
                    };
                    let merged_completion = if next_completion > 0 {
                        next_completion
                    } else {
                        previous_completion
                    };
                    usage = Some(json!({
                        "prompt_tokens": merged_prompt,
                        "completion_tokens": merged_completion,
                        "total_tokens": merged_prompt + merged_completion,
                    }));
                }
                let mut text: Option<String> = None;
                match upstream_protocol {
                    Protocol::Anthropic => {
                        match value.get("type").and_then(|v| v.as_str()) {
                            Some("content_block_start") => {
                                if value
                                    .pointer("/content_block/type")
                                    .and_then(|v| v.as_str())
                                    == Some("tool_use")
                                {
                                    let block_index =
                                        value.get("index").and_then(|v| v.as_i64()).unwrap_or(0);
                                    let id = value
                                        .pointer("/content_block/id")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("call_xiaom");
                                    let name = value
                                        .pointer("/content_block/name")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("tool");
                                    tool_called = true;
                                    tool_slots.insert(block_index, tool_index);
                                    anth_tool_names.insert(block_index, name.to_string());
                                    anth_tool_args.entry(block_index).or_default();
                                    if front_protocol == Protocol::Anthropic {
                                        if anth_text_open {
                                            push_stream_chunk!(anthropic_tool_stop(0));
                                            anth_text_open = false;
                                        }
                                        let local_block = anth_next_block;
                                        anth_next_block += 1;
                                        anth_upstream_blocks.insert(block_index, local_block);
                                        push_stream_chunk!(anthropic_tool_start(
                                            local_block,
                                            id,
                                            name
                                        ));
                                    } else if front_protocol == Protocol::Gemini {
                                        // Gemini 需要完整参数，等 content_block_stop 再发 functionCall
                                    }
                                    if let Some(openai_index) =
                                        tool_slots.get(&block_index).copied()
                                    {
                                        if front_protocol == Protocol::OpenAi {
                                            seq += 1;
                                            let chunk = openai_tool_chunk(
                                                &bridge_model,
                                                openai_index,
                                                Some(id),
                                                Some(name),
                                                None,
                                            );
                                            let raw = String::from_utf8_lossy(&chunk).to_string();
                                            let _ =
                                                db.append_stream_chunk(&session, seq, &raw, "", "");
                                            let numbered = 带序号(seq, &chunk);
                                            let _ = live.send((seq, numbered.clone()));
                                            let _ = tx.send(Ok(numbered)).await;
                                        }
                                    }
                                    tool_index += 1;
                                }
                            }
                            Some("content_block_delta") => {
                                if let Some(delta) =
                                    value.pointer("/delta/text").and_then(|v| v.as_str())
                                {
                                    text = Some(delta.to_string());
                                }
                                if value.pointer("/delta/type").and_then(|v| v.as_str())
                                    == Some("input_json_delta")
                                {
                                    if let Some(partial) = value
                                        .pointer("/delta/partial_json")
                                        .and_then(|v| v.as_str())
                                    {
                                        if !partial.is_empty() {
                                            let block_index = value
                                                .get("index")
                                                .and_then(|v| v.as_i64())
                                                .unwrap_or(0);
                                            anth_tool_args
                                                .entry(block_index)
                                                .or_default()
                                                .push_str(partial);
                                            if front_protocol == Protocol::Anthropic {
                                                let local_block = anth_upstream_blocks
                                                    .get(&block_index)
                                                    .copied()
                                                    .unwrap_or(block_index);
                                                push_stream_chunk!(anthropic_tool_delta(
                                                    local_block,
                                                    partial
                                                ));
                                            } else if front_protocol == Protocol::Gemini {
                                                // 参数分片先累积，结束时一次性发 functionCall
                                            }
                                        }
                                        if front_protocol == Protocol::OpenAi {
                                            let block_index = value
                                                .get("index")
                                                .and_then(|v| v.as_i64())
                                                .unwrap_or(0);
                                            let openai_index =
                                                tool_slots.get(&block_index).copied().unwrap_or(0);
                                            push_stream_chunk!(openai_tool_chunk(
                                                &bridge_model,
                                                openai_index,
                                                None,
                                                None,
                                                Some(partial),
                                            ));
                                        }
                                    }
                                }
                            }
                            Some("content_block_stop") => {
                                let block_index =
                                    value.get("index").and_then(|v| v.as_i64()).unwrap_or(0);
                                if let Some(name) = anth_tool_names.get(&block_index) {
                                    let args = anth_tool_args
                                        .get(&block_index)
                                        .cloned()
                                        .unwrap_or_else(|| "{}".to_string());
                                    if front_protocol == Protocol::Anthropic {
                                        let local_block = anth_upstream_blocks
                                            .get(&block_index)
                                            .copied()
                                            .unwrap_or(block_index);
                                        push_stream_chunk!(anthropic_tool_stop(local_block));
                                    } else if front_protocol == Protocol::Gemini {
                                        push_stream_chunk!(gemini_function_call_chunk(
                                            &bridge_model,
                                            name,
                                            &args
                                        ));
                                    }
                                }
                            }
                            Some("message_stop") => finished = true,
                            Some("error") => {
                                let message = value
                                    .pointer("/error/message")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("上游返回错误");
                                let _ = tx
                                    .send(Ok(bridge_native_error(front_protocol, message)))
                                    .await;
                                finished = true;
                            }
                            _ => {}
                        }
                    }
                    Protocol::Gemini => {
                        if let Some(candidates) = value.get("candidates").and_then(|v| v.as_array())
                        {
                            if let Some(candidate) = candidates.first() {
                                if let Some(parts) = candidate
                                    .pointer("/content/parts")
                                    .and_then(|v| v.as_array())
                                {
                                    let joined = parts
                                        .iter()
                                        .filter_map(|part| {
                                            part.get("text").and_then(|v| v.as_str())
                                        })
                                        .collect::<Vec<_>>()
                                        .join("");
                                    if !joined.is_empty() {
                                        text = Some(joined);
                                    }
                                    for part in parts {
                                        if let Some(call) = part.get("functionCall") {
                                            let name = call
                                                .get("name")
                                                .and_then(|v| v.as_str())
                                                .unwrap_or("tool");
                                            let args = call
                                                .get("args")
                                                .cloned()
                                                .unwrap_or(json!({}))
                                                .to_string();
                                            tool_called = true;
                                            if front_protocol == Protocol::Anthropic {
                                                if anth_text_open {
                                                    push_stream_chunk!(anthropic_tool_stop(0));
                                                    anth_text_open = false;
                                                }
                                                let block = anth_next_block;
                                                anth_next_block += 1;
                                                push_stream_chunk!(anthropic_tool_start(
                                                    block,
                                                    &format!(
                                                        "call_xiaom_{}",
                                                        Uuid::new_v4().simple()
                                                    ),
                                                    name
                                                ));
                                                push_stream_chunk!(anthropic_tool_delta(
                                                    block, &args
                                                ));
                                                push_stream_chunk!(anthropic_tool_stop(block));
                                                tool_index += 1;
                                            } else if front_protocol == Protocol::Gemini {
                                                push_stream_chunk!(gemini_function_call_chunk(
                                                    &bridge_model,
                                                    name,
                                                    &args
                                                ));
                                                tool_index += 1;
                                            } else {
                                                push_stream_chunk!(openai_tool_chunk(
                                                    &bridge_model,
                                                    tool_index,
                                                    Some(&format!(
                                                        "call_xiaom_{}",
                                                        Uuid::new_v4().simple()
                                                    )),
                                                    Some(name),
                                                    Some(&args),
                                                ));
                                                tool_index += 1;
                                            }
                                        }
                                    }
                                }
                                if candidate
                                    .get("finishReason")
                                    .and_then(|v| v.as_str())
                                    .is_some()
                                {
                                    let _ = &usage;
                                }
                            }
                        }
                    }
                    Protocol::OpenAi => {
                        if let Some(choices) = value.get("choices").and_then(|v| v.as_array()) {
                            if let Some(choice) = choices.first() {
                                if let Some(delta) =
                                    choice.pointer("/delta/content").and_then(|v| v.as_str())
                                {
                                    if !delta.is_empty() {
                                        text = Some(delta.to_string());
                                    }
                                }
                                if let Some(calls) = choice
                                    .pointer("/delta/tool_calls")
                                    .and_then(|v| v.as_array())
                                {
                                    for call in calls {
                                        let call_index =
                                            call.get("index").and_then(|v| v.as_u64()).unwrap_or(0)
                                                as usize;
                                        let id = call
                                            .get("id")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("call_xiaom");
                                        let name = call
                                            .pointer("/function/name")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("tool");
                                        let arguments = call
                                            .pointer("/function/arguments")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("");
                                        tool_called = true;
                                        if front_protocol == Protocol::Anthropic {
                                            let block = if let Some(block) =
                                                anth_openai_blocks.get(&call_index)
                                            {
                                                *block
                                            } else {
                                                if anth_text_open {
                                                    push_stream_chunk!(anthropic_tool_stop(0));
                                                    anth_text_open = false;
                                                }
                                                let block = anth_next_block;
                                                anth_next_block += 1;
                                                anth_openai_blocks.insert(call_index, block);
                                                push_stream_chunk!(anthropic_tool_start(
                                                    block, id, name
                                                ));
                                                block
                                            };
                                            if !arguments.is_empty() {
                                                push_stream_chunk!(anthropic_tool_delta(
                                                    block, arguments
                                                ));
                                            }
                                        } else if front_protocol == Protocol::Gemini {
                                            let entry = gemini_tools
                                                .entry(call_index)
                                                .or_insert_with(|| {
                                                    (
                                                        id.to_string(),
                                                        name.to_string(),
                                                        String::new(),
                                                    )
                                                });
                                            entry.1 = name.to_string();
                                            entry.2.push_str(arguments);
                                        }
                                    }
                                }
                                if let Some(reason) =
                                    choice.get("finish_reason").and_then(|v| v.as_str())
                                {
                                    if front_protocol == Protocol::Gemini && tool_called {
                                        for (_, (_, name, args)) in gemini_tools.drain() {
                                            push_stream_chunk!(gemini_function_call_chunk(
                                                &bridge_model,
                                                &name,
                                                if args.is_empty() { "{}" } else { args.as_str() }
                                            ));
                                        }
                                    }
                                    let _ = reason;
                                    finished = true;
                                }
                            }
                        }
                    }
                }
                if let Some(text) = text {
                    full_text.push_str(&text);
                    seq += 1;
                    let chunk = bridge_text(front_protocol, &bridge_model, &text);
                    let raw = String::from_utf8_lossy(&chunk).to_string();
                    let _ = db.append_stream_chunk(&session, seq, &raw, &text, "");
                    let numbered = 带序号(seq, &chunk);
                    let _ = live.send((seq, numbered.clone()));
                    let _ = tx.send(Ok(numbered)).await;
                }
            }
            if finished {
                break;
            }
        }
        if !finished && full_text.is_empty() && !tool_called {
            let message = "上游流结束但没有产生内容";
            let prompt = usage
                .as_ref()
                .and_then(|v| v.get("prompt_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(prompt_estimate);
            let duration = started.elapsed().as_millis() as i64;
            let ttft = first_at
                .map(|at| at.saturating_duration_since(started).as_millis() as i64)
                .unwrap_or(duration);
            let _ = db.finish_request(&bridge_request, duration, ttft, 502, prompt, 0, message);
            if trace_plan.is_some() {
                state.finish_route_plan(
                    &bridge_request,
                    "empty_response",
                    502,
                    duration,
                    ttft,
                    prompt,
                    0,
                    message,
                );
            }
            let error = bridge_native_error(front_protocol, message);
            seq += 1;
            let raw = String::from_utf8_lossy(&error).to_string();
            let _ = db.append_stream_chunk(&session, seq, &raw, "", "error");
            let numbered_error = 带序号(seq, &error);
            let _ = live.send((seq, numbered_error.clone()));
            let _ = tx.send(Ok(numbered_error)).await;
            let _ = db.finish_stream(&session, "error");
            state.finish_live_stream(&session);
            return;
        }
        if front_protocol == Protocol::Anthropic {
            if anth_text_open {
                push_stream_chunk!(anthropic_tool_stop(0));
            }
            for block in anth_openai_blocks.values() {
                push_stream_chunk!(anthropic_tool_stop(*block));
            }
        }
        for final_chunk in bridge_end(
            front_protocol,
            &bridge_model,
            &message_id,
            usage.as_ref(),
            if tool_called { "tool_calls" } else { "stop" },
        ) {
            seq += 1;
            let raw = String::from_utf8_lossy(&final_chunk).to_string();
            let _ = db.append_stream_chunk(&session, seq, &raw, "", "stop");
            let numbered = 带序号(seq, &final_chunk);
            let _ = live.send((seq, numbered.clone()));
            let _ = tx.send(Ok(numbered)).await;
        }
        let prompt = usage
            .as_ref()
            .and_then(|v| v.get("prompt_tokens"))
            .and_then(|v| v.as_i64())
            .unwrap_or(prompt_estimate);
        let completion = usage
            .as_ref()
            .and_then(|v| v.get("completion_tokens"))
            .and_then(|v| v.as_i64())
            .unwrap_or_else(|| (full_text.chars().count() as i64 / 3).max(0));
        let duration = started.elapsed().as_millis() as i64;
        let ttft = first_at
            .map(|at| at.saturating_duration_since(started).as_millis() as i64)
            .unwrap_or(duration);
        let _ = db.finish_request(&bridge_request, duration, ttft, 200, prompt, completion, "");
        if trace_plan.is_some() {
            state.finish_route_plan(
                &bridge_request,
                "success",
                200,
                duration,
                ttft,
                prompt,
                completion,
                "",
            );
        }
        let _ = db.finish_stream(&session, "completed");
        state.finish_live_stream(&session);
        tracing::debug!(
            "跨协议流完成 request={} provider={} chars={}",
            bridge_request,
            provider.clone(),
            full_text.chars().count()
        );
    });
    let body = Body::from_stream(ReceiverStream::new(rx));
    let mut response = Response::new(body);
    *response.status_mut() = StatusCode::OK;
    response.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    response.headers_mut().insert(
        "cache-control",
        HeaderValue::from_static("no-cache, no-transform"),
    );
    response
        .headers_mut()
        .insert("x-accel-buffering", HeaderValue::from_static("no"));
    response.headers_mut().insert(
        "x-xiaom-session-id",
        HeaderValue::from_str(&session_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-request-id",
        HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-provider",
        HeaderValue::from_str(&header_provider).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    if let Some(plan) = plan.as_ref() {
        apply_route_headers(&mut response, plan);
    }
    response
}

async fn complete_openai_nonstream(
    state: AppState,
    response: reqwest::Response,
    request_id: String,
    caller: Caller,
    model: String,
    provider: String,
    upstream_protocol: Protocol,
    started: Instant,
    prompt_estimate: i64,
    cache_key: Option<String>,
    plan: RoutePlan,
) -> Response {
    let status = response.status();
    let bytes = match response.bytes().await {
        Ok(bytes) => bytes,
        Err(err) => {
            request_record(
                &state,
                &request_id,
                &caller,
                &model,
                &provider,
                502,
                started,
                0,
                false,
                prompt_estimate,
                0,
                &err.to_string(),
            );
            state.finish_route_plan(
                &request_id,
                "upstream_read_error",
                502,
                started.elapsed().as_millis() as i64,
                0,
                prompt_estimate,
                0,
                &err.to_string(),
            );
            let mut response = (
                StatusCode::BAD_GATEWAY,
                Json(providers::openai_error(
                    502,
                    &format!("读取上游响应失败: {err}"),
                    "upstream_read_error",
                )),
            )
                .into_response();
            apply_route_headers(&mut response, &plan);
            return response;
        }
    };
    let value: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    let converted = match upstream_protocol {
        Protocol::OpenAi => value.clone(),
        Protocol::Anthropic => convert_anthropic_to_openai(&value, &model),
        Protocol::Gemini => convert_gemini_to_openai(&value, &model),
    };
    let (prompt, completion, total) = usage_from_openai(&converted);
    request_record(
        &state,
        &request_id,
        &caller,
        &model,
        &provider,
        status.as_u16() as i64,
        started,
        0,
        false,
        prompt.max(prompt_estimate),
        completion,
        "",
    );
    state.finish_route_plan(
        &request_id,
        if status.is_success() {
            "success"
        } else {
            "upstream_error"
        },
        status.as_u16() as i64,
        started.elapsed().as_millis() as i64,
        0,
        prompt.max(prompt_estimate),
        completion,
        if status.is_success() {
            ""
        } else {
            "上游返回非成功状态"
        },
    );
    if let Some(key) = cache_key {
        let has_tool_calls = converted
            .pointer("/choices/0/message/tool_calls")
            .and_then(|v| v.as_array())
            .map(|items| !items.is_empty())
            .unwrap_or(false);
        if status.is_success() && !has_tool_calls {
            let cfg = state.config();
            let _ = state.db().cache_put(
                &key,
                cfg.cache.ttl_secs,
                &model,
                &provider,
                &converted,
                prompt.max(prompt_estimate),
                completion,
                cfg.cache.max_entries,
            );
        }
    }
    let mut response = Response::new(Body::from(
        serde_json::to_vec(&converted).unwrap_or_else(|_| bytes.to_vec()),
    ));
    *response.status_mut() = status;
    response.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    response.headers_mut().insert(
        "x-xiaom-request-id",
        HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    apply_route_headers(&mut response, &plan);
    let _ = total;
    response
}

fn usage_from_openai(value: &Value) -> (i64, i64, i64) {
    let prompt = value
        .pointer("/usage/prompt_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let completion = value
        .pointer("/usage/completion_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let total = value
        .pointer("/usage/total_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(prompt + completion);
    (prompt, completion, total)
}

fn convert_anthropic_to_openai(value: &Value, model: &str) -> Value {
    let text = value
        .get("content")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.get("text").and_then(|v| v.as_str()))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default();
    let calls = tool_calls_for_front(value, Protocol::Anthropic, model);
    let prompt = value
        .pointer("/usage/input_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let completion = value
        .pointer("/usage/output_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let has_tools = calls.as_array().map(|v| !v.is_empty()).unwrap_or(false);
    let mut message = json!({
        "role": "assistant",
        "content": if text.is_empty() { Value::Null } else { json!(text) }
    });
    if has_tools {
        message
            .as_object_mut()
            .unwrap()
            .insert("tool_calls".into(), calls);
    }
    json!({
        "id": value.get("id").cloned().unwrap_or_else(|| json!(format!("chatcmpl-{}", Uuid::new_v4()))),
        "object": "chat.completion",
        "created": Utc::now().timestamp(),
        "model": model,
        "choices": [{
            "index": 0,
            "message": message,
            "finish_reason": if has_tools { "tool_calls" } else { value.get("stop_reason").and_then(|v| v.as_str()).unwrap_or("stop") },
        }],
        "usage": {
            "prompt_tokens": prompt,
            "completion_tokens": completion,
            "total_tokens": prompt + completion
        }
    })
}

fn convert_gemini_to_openai(value: &Value, model: &str) -> Value {
    let text = value
        .pointer("/candidates/0/content/parts")
        .and_then(|v| v.as_array())
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(|v| v.as_str()))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default();
    let calls = tool_calls_for_front(value, Protocol::Gemini, model);
    let prompt = value
        .pointer("/usageMetadata/promptTokenCount")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let completion = value
        .pointer("/usageMetadata/candidatesTokenCount")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let has_tools = calls.as_array().map(|v| !v.is_empty()).unwrap_or(false);
    let mut message = json!({
        "role": "assistant",
        "content": if text.is_empty() { Value::Null } else { json!(text) }
    });
    if has_tools {
        message
            .as_object_mut()
            .unwrap()
            .insert("tool_calls".into(), calls);
    }
    json!({
        "id": format!("chatcmpl-{}", Uuid::new_v4()),
        "object": "chat.completion",
        "created": Utc::now().timestamp(),
        "model": model,
        "choices": [{
            "index": 0,
            "message": message,
            "finish_reason": if has_tools { "tool_calls" } else { "stop" },
        }],
        "usage": {
            "prompt_tokens": prompt,
            "completion_tokens": completion,
            "total_tokens": prompt + completion
        }
    })
}

/// 给每个 SSE 网络分片补一个标准 `id:`。
/// 同一分片内如果包含多个事件，SSE 规范会让后续事件继承这个 id；
/// 续传时按 seq 去重，正好把这一批事件当作一个原子批次。
fn 带序号(seq: i64, bytes: &[u8]) -> Bytes {
    let raw = String::from_utf8_lossy(bytes);
    if raw.starts_with("id:") {
        return Bytes::copy_from_slice(bytes);
    }
    Bytes::from(format!("id: {seq}\n{raw}"))
}

#[derive(Deserialize)]
struct ResumeQuery {
    #[serde(default)]
    from_seq: i64,
}

async fn resume_stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(query): Query<ResumeQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    let session = match state.db().get_stream_session(&id) {
        Ok(Some(session)) => session,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(providers::openai_error(404, "断点会话不存在", "not_found")),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(providers::openai_error(500, &err.to_string(), "db_error")),
            )
                .into_response();
        }
    };
    let chunks = match state.db().get_stream_chunks(&id, query.from_seq) {
        Ok(chunks) => chunks,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(providers::openai_error(500, &err.to_string(), "db_error")),
            )
                .into_response();
        }
    };
    let active = state.live_stream(&id);
    let protocol = session.protocol.clone();
    let status = session.status.clone();
    let task_status = status.clone();
    let (tx, rx) = mpsc::channel::<Result<Bytes, io::Error>>(128);
    let mut last_seq = query.from_seq;
    tokio::spawn(async move {
        let mut saw_done = false;
        for chunk in chunks {
            last_seq = last_seq.max(chunk.seq);
            let mut event = chunk.event;
            if !event.ends_with("\n\n") {
                event.push_str("\n\n");
            }
            if event.contains("[DONE]") {
                saw_done = true;
            }
            let numbered = 带序号(last_seq, event.as_bytes());
            if tx.send(Ok(numbered)).await.is_err() {
                return;
            }
        }
        if let Some(mut receiver) = active.map(|sender| sender.subscribe()) {
            loop {
                match receiver.recv().await {
                    Ok((seq, bytes)) => {
                        if seq <= last_seq {
                            continue;
                        }
                        last_seq = seq;
                        let raw = String::from_utf8_lossy(&bytes);
                        if raw.contains("[DONE]") {
                            saw_done = true;
                        }
                        let numbered = 带序号(seq, &bytes);
                        if tx.send(Ok(numbered)).await.is_err() {
                            return;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
        if protocol == "openai" && !saw_done && task_status == "completed" {
            let done = Bytes::from("data: [DONE]\n\n");
            let _ = tx.send(Ok(带序号(last_seq + 1, &done))).await;
        }
    });
    let mut response = Response::new(Body::from_stream(ReceiverStream::new(rx)));
    response.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    response.headers_mut().insert(
        "cache-control",
        HeaderValue::from_static("no-cache, no-transform"),
    );
    response.headers_mut().insert(
        "x-xiaom-session-id",
        HeaderValue::from_str(&id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-session-status",
        HeaderValue::from_str(&status).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response
}

async fn anthropic_messages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let caller = match authenticate(&state, &headers, "chat") {
        Ok(caller) => caller,
        Err(response) => return response,
    };
    if !state.allow_request() {
        return rate_limited_response();
    }
    let stream = body
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let requested = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .to_string();
    let cfg = state.config();
    let skill = requested_skill(&headers);
    let request_id = state.next_request_id();
    let started = Instant::now();
    state.inner.request_count.fetch_add(1, Ordering::Relaxed);
    let (conversation_id, session_turn) = routing::session_meta(&headers);
    let previous_intent = state.previous_intent(&conversation_id);
    let (mut plan, mut candidates) = routing::build_plan(
        &cfg,
        &requested,
        &body,
        skill.as_deref(),
        session_turn,
        &conversation_id,
        &request_id,
        previous_intent.as_deref(),
    );
    state.record_route_plan(&plan, &caller);
    if candidates.is_empty() {
        let message = "没有满足当前请求能力的模型候选";
        state.finish_route_plan(
            &request_id,
            "no_compatible_candidate",
            503,
            started.elapsed().as_millis() as i64,
            0,
            0,
            0,
            message,
        );
        let mut response = (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(providers::anthropic_error(503, message, "api_error")),
        )
            .into_response();
        apply_route_headers(&mut response, &plan);
        return response;
    }
    let prompt_estimate = providers::extract_prompt_tokens(&body);
    let mut stream_cascade = false;
    if !stream {
        if let Some(response) = try_cascade_preflight(
            &state,
            &cfg,
            &mut plan,
            &body,
            &request_id,
            &caller,
            started,
            Protocol::Anthropic,
        )
        .await
        {
            return response;
        }
    } else {
        stream_cascade = prefer_stream_cascade_target(&cfg, &mut plan, &mut candidates);
    }
    let mut last_error = String::new();
    let max_attempts = cfg.router.max_attempts.max(1);
    let account_cursor = state.next_account_cursor();
    let mut attempt = 0usize;
    'outer: for target_index in 0..candidates.len() {
        let target = candidates[target_index].clone();
        if attempt >= max_attempts {
            break;
        }
        if !state.can_attempt(&target.provider.id) {
            continue;
        }
        let provider_budget = (target.provider.max_retries as usize + 1).max(1);
        for account_index in 0..provider_budget {
            if attempt >= max_attempts {
                break 'outer;
            }
            attempt += 1;
            let (account_id, account_key) =
                providers::account_for(&target.provider, account_index, account_cursor);
            let prepared = providers::prepare(
                &target.provider,
                account_id,
                account_key,
                &target.upstream_model,
                Protocol::Anthropic,
                body.clone(),
                stream,
                1,
            );
            let upstream_protocol = prepared.upstream_protocol;
            match send_upstream(&state, &prepared, stream, &request_id).await {
                Ok(response) => {
                    state.note_success(&target.provider.id, started.elapsed().as_millis() as i64);
                    plan.selected = target.model.clone();
                    if stream_cascade {
                        state.mark_route_cascade(&request_id, true, target_index > 0);
                    }
                    state.mark_route_selected(&request_id, &plan.selected, &target.provider.id);
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        response.status().as_u16() as i64,
                        if response.status().is_success() {
                            "success"
                        } else {
                            "http_error"
                        },
                        started.elapsed().as_millis() as i64,
                        "",
                        "",
                    );
                    if stream {
                        let session_id = Uuid::new_v4().to_string();
                        let _ = state.db().create_stream(
                            &session_id,
                            &target.model,
                            &target.provider.id,
                            &providers::stream_request_summary(&body),
                            Protocol::Anthropic.as_str(),
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            200,
                            started,
                            0,
                            true,
                            prompt_estimate,
                            0,
                            "",
                        );
                        if upstream_protocol == Protocol::Anthropic {
                            return proxy_native_stream(
                                state.clone(),
                                response,
                                session_id,
                                request_id,
                                target.model,
                                target.provider.id,
                                "anthropic",
                                started,
                                prompt_estimate,
                                Some(plan.clone()),
                            );
                        }
                        return bridge_stream(
                            state.clone(),
                            response,
                            upstream_protocol,
                            Protocol::Anthropic,
                            session_id,
                            request_id,
                            target.model.clone(),
                            target.provider.id.clone(),
                            started,
                            prompt_estimate,
                            Some(plan.clone()),
                        );
                    }
                    let status = response.status();
                    let bytes = response.bytes().await.unwrap_or_default();
                    let value = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
                    let usage = bridge_usage(upstream_protocol, &value);
                    let prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(prompt_estimate);
                    let completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    request_record(
                        &state,
                        &request_id,
                        &caller,
                        &target.model,
                        &target.provider.id,
                        status.as_u16() as i64,
                        started,
                        0,
                        false,
                        prompt,
                        completion,
                        "",
                    );
                    let is_success = status.is_success();
                    state.finish_route_plan(
                        &request_id,
                        if is_success {
                            "success"
                        } else {
                            "upstream_error"
                        },
                        status.as_u16() as i64,
                        started.elapsed().as_millis() as i64,
                        started.elapsed().as_millis() as i64,
                        prompt,
                        completion,
                        if is_success {
                            ""
                        } else {
                            "上游返回非成功状态"
                        },
                    );
                    let output = if upstream_protocol == Protocol::Anthropic {
                        bytes
                    } else {
                        Bytes::from(
                            serde_json::to_vec(&convert_to_anthropic(
                                &value,
                                upstream_protocol,
                                &target.model,
                            ))
                            .unwrap_or_default(),
                        )
                    };
                    let mut result = Response::new(Body::from(output));
                    *result.status_mut() = status;
                    result.headers_mut().insert(
                        "content-type",
                        HeaderValue::from_static("application/json; charset=utf-8"),
                    );
                    apply_route_headers(&mut result, &plan);
                    return result;
                }
                Err(failure) => {
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        failure.status as i64,
                        "upstream_error",
                        started.elapsed().as_millis() as i64,
                        &failure.message,
                        "",
                    );
                    state.note_failure(
                        &target.provider.id,
                        &target.provider,
                        failure.status,
                        &failure.message,
                    );
                    last_error = failure.message;
                    if !failure.retryable {
                        let 还有备用目标 = candidates
                            .iter()
                            .skip(target_index + 1)
                            .any(|候选| state.can_attempt(&候选.provider.id));
                        if 还有备用目标 {
                            break;
                        }
                        break 'outer;
                    }
                }
            }
        }
    }
    state.finish_route_plan(
        &request_id,
        "failure",
        502,
        started.elapsed().as_millis() as i64,
        started.elapsed().as_millis() as i64,
        0,
        0,
        &last_error,
    );
    let mut response = (
        StatusCode::BAD_GATEWAY,
        Json(providers::anthropic_error(
            502,
            &format!("Anthropic 协议请求失败: {last_error}"),
            "api_error",
        )),
    )
        .into_response();
    apply_route_headers(&mut response, &plan);
    response
}

async fn gemini_generate(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(model_action): AxumPath<String>,
    Json(body): Json<Value>,
) -> Response {
    let caller = match authenticate(&state, &headers, "chat") {
        Ok(caller) => caller,
        Err(response) => return response,
    };
    if !state.allow_request() {
        return rate_limited_response();
    }
    let (model, action) = model_action
        .split_once(':')
        .map(|(m, a)| (m.to_string(), a.to_string()))
        .unwrap_or((model_action.clone(), "generateContent".to_string()));
    let stream = action.starts_with("streamGenerateContent");
    let cfg = state.config();
    let skill = requested_skill(&headers);
    let request_id = state.next_request_id();
    let started = Instant::now();
    state.inner.request_count.fetch_add(1, Ordering::Relaxed);
    let (conversation_id, session_turn) = routing::session_meta(&headers);
    let previous_intent = state.previous_intent(&conversation_id);
    let (mut plan, mut candidates) = routing::build_plan(
        &cfg,
        &model,
        &body,
        skill.as_deref(),
        session_turn,
        &conversation_id,
        &request_id,
        previous_intent.as_deref(),
    );
    state.record_route_plan(&plan, &caller);
    if candidates.is_empty() {
        let message = "没有满足当前请求能力的模型候选";
        state.finish_route_plan(
            &request_id,
            "no_compatible_candidate",
            503,
            started.elapsed().as_millis() as i64,
            0,
            0,
            0,
            message,
        );
        let mut response = (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(providers::gemini_error(503, message, "UNAVAILABLE")),
        )
            .into_response();
        apply_route_headers(&mut response, &plan);
        return response;
    }
    let prompt_estimate = 0;
    let mut stream_cascade = false;
    if !stream {
        if let Some(response) = try_cascade_preflight(
            &state,
            &cfg,
            &mut plan,
            &body,
            &request_id,
            &caller,
            started,
            Protocol::Gemini,
        )
        .await
        {
            return response;
        }
    } else {
        stream_cascade = prefer_stream_cascade_target(&cfg, &mut plan, &mut candidates);
    }
    let mut last_error = String::new();
    let max_attempts = cfg.router.max_attempts.max(1);
    let account_cursor = state.next_account_cursor();
    let mut attempt = 0usize;
    'outer: for target_index in 0..candidates.len() {
        let target = candidates[target_index].clone();
        if attempt >= max_attempts {
            break;
        }
        if !state.can_attempt(&target.provider.id) {
            continue;
        }
        let provider_budget = (target.provider.max_retries as usize + 1).max(1);
        for account_index in 0..provider_budget {
            if attempt >= max_attempts {
                break 'outer;
            }
            attempt += 1;
            let (account_id, account_key) =
                providers::account_for(&target.provider, account_index, account_cursor);
            let prepared = providers::prepare(
                &target.provider,
                account_id,
                account_key,
                &target.upstream_model,
                Protocol::Gemini,
                body.clone(),
                stream,
                1,
            );
            let upstream_protocol = prepared.upstream_protocol;
            match send_upstream(&state, &prepared, stream, &request_id).await {
                Ok(response) => {
                    state.note_success(&target.provider.id, started.elapsed().as_millis() as i64);
                    plan.selected = target.model.clone();
                    if stream_cascade {
                        state.mark_route_cascade(&request_id, true, target_index > 0);
                    }
                    state.mark_route_selected(&request_id, &plan.selected, &target.provider.id);
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        response.status().as_u16() as i64,
                        if response.status().is_success() {
                            "success"
                        } else {
                            "http_error"
                        },
                        started.elapsed().as_millis() as i64,
                        "",
                        "",
                    );
                    if stream {
                        let session_id = Uuid::new_v4().to_string();
                        let _ = state.db().create_stream(
                            &session_id,
                            &target.model,
                            &target.provider.id,
                            &providers::stream_request_summary(&body),
                            Protocol::Gemini.as_str(),
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            200,
                            started,
                            0,
                            true,
                            prompt_estimate,
                            0,
                            "",
                        );
                        if upstream_protocol == Protocol::Gemini {
                            return proxy_native_stream(
                                state.clone(),
                                response,
                                session_id,
                                request_id,
                                target.model,
                                target.provider.id,
                                "gemini",
                                started,
                                prompt_estimate,
                                Some(plan.clone()),
                            );
                        }
                        return bridge_stream(
                            state.clone(),
                            response,
                            upstream_protocol,
                            Protocol::Gemini,
                            session_id,
                            request_id,
                            target.model.clone(),
                            target.provider.id.clone(),
                            started,
                            prompt_estimate,
                            Some(plan.clone()),
                        );
                    }
                    let status = response.status();
                    let bytes = response.bytes().await.unwrap_or_default();
                    let value = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
                    let usage = bridge_usage(upstream_protocol, &value);
                    let prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    request_record(
                        &state,
                        &request_id,
                        &caller,
                        &target.model,
                        &target.provider.id,
                        status.as_u16() as i64,
                        started,
                        0,
                        false,
                        prompt,
                        completion,
                        "",
                    );
                    let is_success = status.is_success();
                    state.finish_route_plan(
                        &request_id,
                        if is_success {
                            "success"
                        } else {
                            "upstream_error"
                        },
                        status.as_u16() as i64,
                        started.elapsed().as_millis() as i64,
                        started.elapsed().as_millis() as i64,
                        prompt,
                        completion,
                        if is_success {
                            ""
                        } else {
                            "上游返回非成功状态"
                        },
                    );
                    let output = if upstream_protocol == Protocol::Gemini {
                        bytes
                    } else {
                        Bytes::from(
                            serde_json::to_vec(&convert_to_gemini(
                                &value,
                                upstream_protocol,
                                &target.model,
                            ))
                            .unwrap_or_default(),
                        )
                    };
                    let mut result = Response::new(Body::from(output));
                    *result.status_mut() = status;
                    result.headers_mut().insert(
                        "content-type",
                        HeaderValue::from_static("application/json; charset=utf-8"),
                    );
                    apply_route_headers(&mut result, &plan);
                    return result;
                }
                Err(failure) => {
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        failure.status as i64,
                        "upstream_error",
                        started.elapsed().as_millis() as i64,
                        &failure.message,
                        "",
                    );
                    state.note_failure(
                        &target.provider.id,
                        &target.provider,
                        failure.status,
                        &failure.message,
                    );
                    last_error = failure.message;
                    if !failure.retryable {
                        let 还有备用目标 = candidates
                            .iter()
                            .skip(target_index + 1)
                            .any(|候选| state.can_attempt(&候选.provider.id));
                        if 还有备用目标 {
                            break;
                        }
                        break 'outer;
                    }
                }
            }
        }
    }
    state.finish_route_plan(
        &request_id,
        "failure",
        502,
        started.elapsed().as_millis() as i64,
        started.elapsed().as_millis() as i64,
        0,
        0,
        &last_error,
    );
    let mut response = (
        StatusCode::BAD_GATEWAY,
        Json(providers::gemini_error(
            502,
            &format!("Gemini 协议请求失败: {last_error}"),
            "INTERNAL",
        )),
    )
        .into_response();
    apply_route_headers(&mut response, &plan);
    response
}

fn proxy_native_stream(
    state: AppState,
    upstream: reqwest::Response,
    session_id: String,
    request_id: String,
    model: String,
    provider: String,
    protocol: &'static str,
    started: Instant,
    prompt_estimate: i64,
    plan: Option<RoutePlan>,
) -> Response {
    let db = state.db().clone();
    let (tx, rx) = mpsc::channel::<Result<Bytes, io::Error>>(128);
    let task_session = session_id.clone();
    let record_id = request_id.clone();
    let task_plan = plan.clone();
    let native_protocol = if protocol == "anthropic" {
        Protocol::Anthropic
    } else {
        Protocol::Gemini
    };
    let live = state.register_live_stream(&session_id);
    tokio::spawn(async move {
        let mut upstream_stream = upstream.bytes_stream();
        let mut seq = 0i64;
        let mut first_at: Option<Instant> = None;
        let mut parse_buffer = String::new();
        let mut utf8 = 流式UTF8::default();
        let mut prompt_tokens = prompt_estimate;
        let mut completion_tokens = 0i64;
        let mut completion_chars = 0i64;
        let mut usage: Option<Value> = None;
        while let Some(item) = upstream_stream.next().await {
            match item {
                Ok(bytes) => {
                    if first_at.is_none() {
                        first_at = Some(Instant::now());
                    }
                    seq += 1;
                    let 文本 = utf8.推入(&bytes);
                    parse_buffer.push_str(&文本.replace("\r\n", "\n"));
                    while let Some(position) = parse_buffer.find("\n\n") {
                        let event = parse_buffer[..position].to_string();
                        parse_buffer.drain(..position + 2);
                        let data = event
                            .lines()
                            .filter_map(|line| line.strip_prefix("data:"))
                            .map(str::trim_start)
                            .collect::<Vec<_>>()
                            .join("\n");
                        if data.is_empty() || data.trim() == "[DONE]" {
                            continue;
                        }
                        let Ok(value) = serde_json::from_str::<Value>(&data) else {
                            continue;
                        };
                        completion_chars +=
                            native_stream_text(native_protocol, &value).chars().count() as i64;
                        if let Some(usage_value) = bridge_usage(native_protocol, &value) {
                            let previous_prompt = usage
                                .as_ref()
                                .and_then(|v| v.get("prompt_tokens"))
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0);
                            let previous_completion = usage
                                .as_ref()
                                .and_then(|v| v.get("completion_tokens"))
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0);
                            let next_prompt = usage_value
                                .get("prompt_tokens")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0);
                            let next_completion = usage_value
                                .get("completion_tokens")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0);
                            let merged_prompt = if next_prompt > 0 {
                                next_prompt
                            } else {
                                previous_prompt
                            };
                            let merged_completion = if next_completion > 0 {
                                next_completion
                            } else {
                                previous_completion
                            };
                            usage = Some(json!({
                                "prompt_tokens": merged_prompt,
                                "completion_tokens": merged_completion,
                                "total_tokens": merged_prompt + merged_completion,
                            }));
                        }
                    }
                    let raw = 文本.clone();
                    let _ = db.append_stream_chunk(&task_session, seq, &raw, "", "");
                    let numbered = 带序号(seq, &bytes);
                    let _ = live.send((seq, numbered.clone()));
                    let _ = tx.send(Ok(numbered)).await;
                }
                Err(err) => {
                    let message = format!("原生流上游中断: {err}");
                    let duration = started.elapsed().as_millis() as i64;
                    let ttft = first_at
                        .map(|at| at.saturating_duration_since(started).as_millis() as i64)
                        .unwrap_or(duration);
                    let final_completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or_else(|| (completion_chars / 3).max(0));
                    let final_prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(prompt_tokens);
                    let _ = db.finish_request(
                        &record_id,
                        duration,
                        ttft,
                        502,
                        final_prompt,
                        final_completion,
                        &message,
                    );
                    if task_plan.is_some() {
                        state.finish_route_plan(
                            &record_id,
                            "error",
                            502,
                            duration,
                            ttft,
                            final_prompt,
                            final_completion,
                            &message,
                        );
                    }
                    let _ = db.finish_stream(&task_session, "error");
                    state.finish_live_stream(&task_session);
                    let _ = tx
                        .send(Err(io::Error::new(io::ErrorKind::Other, message)))
                        .await;
                    return;
                }
            }
        }
        if let Some(value) = usage.as_ref() {
            prompt_tokens = value
                .get("prompt_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(prompt_tokens);
            completion_tokens = value
                .get("completion_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(completion_tokens);
        }
        let final_completion = if completion_tokens > 0 {
            completion_tokens
        } else {
            (completion_chars / 3).max(0)
        };
        let duration = started.elapsed().as_millis() as i64;
        let ttft = first_at
            .map(|at| at.saturating_duration_since(started).as_millis() as i64)
            .unwrap_or(duration);
        let _ = db.finish_request(
            &record_id,
            duration,
            ttft,
            200,
            prompt_tokens,
            final_completion,
            "",
        );
        if task_plan.is_some() {
            state.finish_route_plan(
                &record_id,
                "success",
                200,
                duration,
                ttft,
                prompt_tokens,
                final_completion,
                "",
            );
        }
        let _ = db.finish_stream(&task_session, "completed");
        state.finish_live_stream(&task_session);
    });
    let stream = ReceiverStream::new(rx);
    let mut response = Response::new(Body::from_stream(stream));
    response.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    response.headers_mut().insert(
        "cache-control",
        HeaderValue::from_static("no-cache, no-transform"),
    );
    response.headers_mut().insert(
        "x-xiaom-session-id",
        HeaderValue::from_str(&session_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-request-id",
        HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-protocol",
        HeaderValue::from_str(protocol).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    if let Some(plan) = plan.as_ref() {
        apply_route_headers(&mut response, plan);
    }
    let _ = model;
    let _ = provider;
    response
}

fn normalize_context_scope(raw: &str) -> Result<String, Response> {
    let value = raw.trim();
    match value {
        "workspace" | "default" => return Ok("workspace:default".to_string()),
        _ => {}
    }
    let (kind, name) = value.split_once(':').unwrap_or((value, ""));
    if !matches!(kind, "workspace" | "skill" | "plugin") {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"ok":false,"error":{"message":"上下文 scope 只能是 workspace、skill 或 plugin"}})),
        )
            .into_response());
    }
    if kind != "workspace" && name.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"ok":false,"error":{"message":"skill/plugin scope 必须带名称，例如 skill:filesystem"}})),
        )
            .into_response());
    }
    Ok(if kind == "workspace" {
        "workspace:default".to_string()
    } else {
        format!("{kind}:{}", name.trim())
    })
}

fn context_path_error(message: &str) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({"ok":false,"error":{"message":message}})),
    )
        .into_response()
}

async fn context_get_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((scope, key)): AxumPath<(String, String)>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let scope = match normalize_context_scope(&scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    match state.context_get(&scope, key.trim()) {
        Some(value) => {
            Json(json!({"ok":true,"scope":scope,"key":key,"value":value})).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(
                json!({"ok":false,"scope":scope,"key":key,"error":{"message":"上下文 key 不存在"}}),
            ),
        )
            .into_response(),
    }
}

async fn context_put_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((scope, key)): AxumPath<(String, String)>,
    Json(value): Json<Value>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let scope = match normalize_context_scope(&scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    state.context_put(&scope, key.trim(), value.clone());
    Json(json!({"ok":true,"scope":scope,"key":key,"value":value})).into_response()
}

async fn context_delete_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((scope, key)): AxumPath<(String, String)>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let scope = match normalize_context_scope(&scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    let removed = state.context_delete(&scope, key.trim());
    Json(json!({"ok":true,"scope":scope,"key":key,"removed":removed})).into_response()
}

#[derive(Deserialize)]
struct ContextResolveQuery {
    #[serde(default)]
    skill: String,
    #[serde(default)]
    plugin: String,
}

async fn context_resolve_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(key): AxumPath<String>,
    Query(query): Query<ContextResolveQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let skill = if query.skill.trim().is_empty() {
        requested_skill(&headers)
    } else {
        Some(query.skill.trim().to_string())
    };
    match state.context_resolve(
        key.trim(),
        skill.as_deref(),
        Some(query.plugin.trim()).filter(|value| !value.is_empty()),
    ) {
        Some((scope, value)) => {
            Json(json!({"ok":true,"key":key,"scope":scope,"value":value})).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"ok":false,"key":key,"error":{"message":"三级上下文中没有该 key"}})),
        )
            .into_response(),
    }
}

async fn list_tools(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "plugins") {
        return response;
    }
    if let Err(err) = state.plugins.ensure_started().await {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"error": {"message": err.to_string(), "type": "plugin_unavailable"}})),
        )
            .into_response();
    }
    let tools = state.plugins.tools();
    let openai_tools: Vec<Value> = tools
        .iter()
        .map(|tool| {
            json!({
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.input_schema
                },
                "x-xiaom-risk": tool.risk,
                "x-xiaom-plugin": tool.plugin_id
            })
        })
        .collect();
    Json(json!({"object":"list","data":tools,"tools":openai_tools})).into_response()
}

#[derive(Deserialize)]
struct ToolCallBody {
    tool: String,
    #[serde(default)]
    arguments: Value,
    #[serde(default)]
    approved: bool,
    #[serde(default)]
    skill: String,
}

async fn call_tool(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ToolCallBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "plugins") {
        return response;
    }
    // 公开工具接口不接受调用方自证审批；审批只能走控制面。
    execute_tool(state, body, false).await
}

async fn execute_tool(state: AppState, body: ToolCallBody, allow_approval: bool) -> Response {
    let approved = allow_approval && body.approved;
    let requires_approval = state.config().plugins.approval_required.iter().any(|item| {
        let item = item.trim();
        body.tool == item
            || body
                .tool
                .strip_prefix(item)
                .is_some_and(|rest| rest.starts_with('.'))
    });
    if requires_approval && !allow_approval {
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "ok": false,
                "approval_required": true,
                "error": {
                    "message": "该工具需要审批，请从主程序审批后经控制面执行",
                    "type": "approval_required"
                }
            })),
        )
            .into_response();
    }
    let request_id = state.next_request_id();
    let started = Instant::now();
    match state
        .plugins
        .call_tool(&body.tool, body.arguments, approved, &request_id)
        .await
    {
        Ok(result) => {
            let plugin_id = body
                .tool
                .split_once('.')
                .map(|(prefix, _)| prefix)
                .unwrap_or("tool");
            state.context_put(
                &format!("plugin:{plugin_id}"),
                "last_result",
                result.clone(),
            );
            if !body.skill.trim().is_empty() {
                state.context_put(
                    &format!("skill:{}", body.skill.trim()),
                    "last_result",
                    result.clone(),
                );
            }
            state.context_put("workspace:default", "last_tool_result", result.clone());
            let _ = state.db().record_plugin_call(
                &request_id,
                &body.tool,
                &body.tool,
                approved,
                "ok",
                started.elapsed().as_millis() as i64,
                "",
            );
            Json(json!({"ok": true, "request_id": request_id, "result": result})).into_response()
        }
        Err(err) => {
            let message = err.to_string();
            let approval = message.starts_with("APPROVAL_REQUIRED");
            let _ = state.db().record_plugin_call(
                &request_id,
                &body.tool,
                &body.tool,
                approved,
                if approval {
                    "approval_required"
                } else {
                    "error"
                },
                started.elapsed().as_millis() as i64,
                &message,
            );
            let status = if approval {
                StatusCode::CONFLICT
            } else {
                StatusCode::BAD_REQUEST
            };
            (
                status,
                Json(json!({
                    "ok": false,
                    "request_id": request_id,
                    "approval_required": approval,
                    "error": {"message": message, "type": if approval {"approval_required"} else {"tool_error"}}
                })),
            )
                .into_response()
        }
    }
}

async fn control_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    let health = state.health_snapshot();
    let plugins = if state.plugins.enabled() {
        match state.plugins.ensure_started().await {
            Ok(_) => json!({
                "ready": true,
                "tools": state.plugins.tools(),
                "error": state.plugins.last_error(),
                "workspace": state.plugins.workspace(),
            }),
            Err(err) => json!({"ready": false, "tools": [], "error": err.to_string()}),
        }
    } else {
        json!({"ready": false, "tools": [], "error": "插件层未启用"})
    };
    Json(json!({
        "ok": true,
        "service": "xiaom-gateway",
        "version": env!("CARGO_PKG_VERSION"),
        "pid": std::process::id(),
        "address": format!("{}:{}", cfg.server.host, cfg.server.port),
        "baseUrl": format!("http://{}:{}", cfg.server.host, cfg.server.port),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "localOnly": cfg.server.local_only,
        "requestsPerMinute": cfg.server.requests_per_minute,
        "configPath": state.config_path(),
        "dataDir": state.data_dir(),
        "databasePath": state.db().path().to_string_lossy(),
        "keyFingerprint": config::control_key(&cfg)
            .map(|key| config::key_fingerprint(&key))
            .unwrap_or_default(),
        "version": env!("CARGO_PKG_VERSION"),
        "uptimeSecs": state.inner.started_at.elapsed().as_secs(),
        "requestCount": state.inner.request_count.load(Ordering::Relaxed),
        "providers": cfg.providers.iter().map(|p| json!({
            "id": p.id,
            "type": p.kind,
            "enabled": p.enabled,
            "models": p.models,
            "priority": p.priority,
            "accounts": p.accounts.len().max(if p.api_key.is_empty() {0} else {1}),
        })).collect::<Vec<_>>(),
        "health": health,
        "plugins": plugins,
        "authEnabled": cfg.auth.enabled,
        "cache": {
            "enabled": cfg.cache.enabled,
            "ttlSecs": cfg.cache.ttl_secs,
            "maxEntries": cfg.cache.max_entries,
            "stats": state.db().cache_stats().unwrap_or_else(|_| json!({})),
        },
        "routes": cfg.routes,
    }))
    .into_response()
}

async fn control_health(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    let health = state.health_snapshot();
    let providers = cfg
        .providers
        .iter()
        .map(|provider| {
            json!({
                "id": provider.id,
                "enabled": provider.enabled,
                "priority": provider.priority,
                "models": provider.models.len(),
                "accounts": provider.accounts.len().max(if provider.api_key.is_empty() { 0 } else { 1 }),
            })
        })
        .collect::<Vec<_>>();
    Json(json!({
        "ok": true,
        "version": env!("CARGO_PKG_VERSION"),
        "uptime_secs": state.inner.started_at.elapsed().as_secs(),
        "request_count": state.inner.request_count.load(Ordering::Relaxed),
        "config_revision": cfg.revision,
        "config_hash": routing::config_hash(&cfg),
        "local_only": cfg.server.local_only,
        "auth_enabled": cfg.auth.enabled,
        "providers": providers,
        "health": health,
    }))
    .into_response()
}

async fn control_router_get(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    Json(json!({
        "ok": true,
        "revision": cfg.revision,
        "config_hash": routing::config_hash(&cfg),
        "router": cfg.router,
    }))
    .into_response()
}

async fn control_router_patch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ConfigWriteQuery>,
    Json(patch): Json<Value>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let Some(object) = patch.as_object() else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok": false, "error": "请求体必须是 JSON 对象"})),
        )
            .into_response();
    };
    let mut cfg = state.config();
    if let Some(expected) = query.revision {
        if cfg.revision != expected {
            return (
                StatusCode::CONFLICT,
                Json(json!({"ok": false, "error": "配置已被其他写入修改，请刷新后重试", "revision": cfg.revision})),
            )
                .into_response();
        }
    }
    let mut router = match serde_json::to_value(&cfg.router) {
        Ok(Value::Object(map)) => map,
        _ => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({"ok": false, "error": "当前路由配置无法序列化"})),
            )
                .into_response()
        }
    };
    for (key, value) in object {
        router.insert(key.clone(), value.clone());
    }
    match serde_json::from_value::<config::RouterConfig>(Value::Object(router)) {
        Ok(next) => cfg.router = next,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({"ok": false, "error": format!("路由配置不合法: {err}")})),
            )
                .into_response()
        }
    }
    match state.replace_config(cfg) {
        Ok(()) => {
            let cfg = state.config();
            Json(json!({
                "ok": true,
                "revision": cfg.revision,
                "config_hash": routing::config_hash(&cfg),
                "router": cfg.router,
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct RoutingQuery {
    #[serde(default)]
    limit: Option<usize>,
    #[serde(default)]
    offset: Option<usize>,
    #[serde(default)]
    from: Option<i64>,
    #[serde(default)]
    to: Option<i64>,
    #[serde(default)]
    intent: Option<String>,
    #[serde(default)]
    outcome: Option<String>,
    #[serde(default)]
    conversation_id: Option<String>,
    #[serde(default)]
    status: Option<i64>,
    #[serde(default)]
    cascade_used: Option<bool>,
}

async fn control_routing_decisions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<RoutingQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let filter = RoutingFilter {
        from: query.from,
        to: query.to,
        intent: query.intent.filter(|value| !value.trim().is_empty()),
        outcome: query.outcome.filter(|value| !value.trim().is_empty()),
        conversation_id: query
            .conversation_id
            .filter(|value| !value.trim().is_empty()),
        status: query.status,
        cascade_used: query.cascade_used,
        limit: query.limit.unwrap_or(100),
        offset: query.offset.unwrap_or(0),
    };
    match state.db().routing_decisions(&filter) {
        Ok(decisions) => {
            Json(json!({"ok": true, "count": decisions.len(), "decisions": decisions}))
                .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

async fn control_routing_decision(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    match state.db().routing_decision(&id) {
        Ok(Some(decision)) => Json(json!({"ok": true, "decision": decision})).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({"ok": false, "error": "路由决策不存在"})),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct RoutingOutcomeBody {
    id: String,
    outcome: String,
}

async fn control_routing_outcome(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<RoutingOutcomeBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    if body.id.trim().is_empty() || body.outcome.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok": false, "error": "id 和 outcome 不能为空"})),
        )
            .into_response();
    }
    match state
        .db()
        .update_routing_outcome(body.id.trim(), body.outcome.trim())
    {
        Ok(true) => Json(json!({"ok": true})).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({"ok": false, "error": "路由决策不存在"})),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct ControlContextBody {
    scope: String,
    key: String,
    #[serde(default)]
    value: Option<Value>,
}

async fn control_context_list(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    Json(json!({"ok": true, "scopes": state.context_snapshot(true)})).into_response()
}

async fn control_context_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ControlContextBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let scope = match normalize_context_scope(&body.scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    if body.key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let value = body.value.unwrap_or(Value::Null);
    state.context_put(&scope, body.key.trim(), value.clone());
    Json(json!({"ok": true, "scope": scope, "key": body.key, "value": value})).into_response()
}

async fn control_context_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ControlContextBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let scope = match normalize_context_scope(&body.scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    if body.key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let removed = state.context_delete(&scope, body.key.trim());
    Json(json!({"ok": true, "scope": scope, "key": body.key, "removed": removed})).into_response()
}

async fn control_config_get(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    let mut redacted = cfg.clone();
    redacted.providers = cfg.providers.iter().map(|p| p.redacted()).collect();
    redacted.auth.keys = cfg
        .auth
        .keys
        .iter()
        .map(|k| config::AuthKey {
            key: config::mask_secret(&k.key),
            ..k.clone()
        })
        .collect();
    Json(json!({
        "config": redacted,
        "path": state.config_path(),
    }))
    .into_response()
}

#[derive(Deserialize)]
struct ConfigWriteQuery {
    #[serde(default)]
    keep_cache: bool,
    /// 可选乐观并发：传入客户端读到的 revision，配置已被其他写入改过时返回 409。
    #[serde(default)]
    revision: Option<u64>,
}

async fn control_config_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ConfigWriteQuery>,
    Json(mut cfg): Json<GatewayConfig>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let current = state.config();
    if let Some(expected) = query.revision {
        if expected != current.revision {
            return (
                StatusCode::CONFLICT,
                Json(json!({
                    "ok": false,
                    "error": "配置已被其他操作更新，请刷新后重试",
                    "revision": current.revision
                })),
            )
                .into_response();
        }
    }
    // 空密钥或掩码值表示保留旧密钥，避免前端回写脱敏配置时误删凭据。
    for provider in &mut cfg.providers {
        if provider.api_key.contains('*') || provider.api_key.is_empty() {
            if let Some(old) = current.providers.iter().find(|p| p.id == provider.id) {
                provider.api_key = old.api_key.clone();
            }
        }
        for account in &mut provider.accounts {
            if account.api_key.contains('*') {
                if let Some(old) = current
                    .providers
                    .iter()
                    .find(|p| p.id == provider.id)
                    .and_then(|p| p.accounts.iter().find(|a| a.id == account.id))
                {
                    account.api_key = old.api_key.clone();
                }
            }
        }
    }
    for key in &mut cfg.auth.keys {
        if key.key.contains('*') || key.key.is_empty() {
            if let Some(old) = current.auth.keys.iter().find(|k| k.id == key.id) {
                key.key = old.key.clone();
            }
        }
    }
    match state.replace_config(cfg) {
        Ok(()) => {
            // 手动改配置时清理旧响应；聊天前的模型同步带 keep_cache=1，不清缓存。
            if !query.keep_cache {
                let _ = state.db().cache_clear();
            }
            Json(json!({"ok": true, "configPath": state.config_path()})).into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct LogsQuery {
    #[serde(default = "default_limit")]
    limit: usize,
}
fn default_limit() -> usize {
    100
}

async fn control_logs(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<LogsQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    match state.db().recent_requests(query.limit.min(1000)) {
        Ok(rows) => Json(json!({"ok": true, "requests": rows})).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct UsageQuery {
    #[serde(default = "default_days")]
    days: usize,
}
fn default_days() -> usize {
    14
}

async fn control_usage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<UsageQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let days = state
        .db()
        .usage_days(query.days.min(90))
        .unwrap_or_default();
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let keys = state.db().usage_by_key(&today).unwrap_or_default();
    Json(json!({"ok": true, "days": days, "keysToday": keys, "today": today})).into_response()
}

async fn control_cache(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    let stats = state.db().cache_stats().unwrap_or_else(|_| json!({}));
    Json(json!({
        "ok": true,
        "enabled": cfg.cache.enabled,
        "ttlSecs": cfg.cache.ttl_secs,
        "maxEntries": cfg.cache.max_entries,
        "stats": stats,
    }))
    .into_response()
}

async fn control_cache_clear(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    match state.db().cache_clear() {
        Ok(()) => Json(json!({"ok": true, "cleared": true})).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct ProviderTestBody {
    provider_id: String,
}

async fn control_provider_test(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ProviderTestBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    let Some(provider) = cfg.providers.iter().find(|p| p.id == body.provider_id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({"ok": false, "error": "Provider 不存在"})),
        )
            .into_response();
    };
    let accounts = provider.effective_accounts();
    let (_, account_key) = providers::account_for(provider, 0, 0);
    let started = Instant::now();
    let url = if provider.kind == "gemini" {
        format!("{}/v1beta/models", provider.base_url.trim_end_matches('/'))
    } else {
        let base = provider.base_url.trim_end_matches('/');
        let base = base.strip_suffix("/chat/completions").unwrap_or(base);
        format!("{}/models", base)
    };
    let mut request = state.inner.http.get(url);
    if !account_key.is_empty() {
        request = match provider.kind.as_str() {
            "anthropic" => request
                .header("x-api-key", &account_key)
                .header("anthropic-version", "2023-06-01"),
            "gemini" => request.header("x-goog-api-key", &account_key),
            _ => request.header("authorization", format!("Bearer {}", account_key)),
        };
    }
    match request.send().await {
        Ok(response) => {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            Json(json!({
                "ok": status.is_success(),
                "status": status.as_u16(),
                "latencyMs": started.elapsed().as_millis() as u64,
                "models": body.chars().take(500).collect::<String>(),
                "accounts": accounts.len(),
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({"ok": false, "error": err.to_string(), "latencyMs": started.elapsed().as_millis() as u64})),
        )
            .into_response(),
    }
}

async fn control_plugins(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    match state.plugins.request("plugins/list", json!({})).await {
        Ok(snapshot) => Json(json!({"ok": true, "plugins": snapshot})).into_response(),
        Err(err) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

async fn control_plugins_reload(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    match state.plugins.refresh().await {
        Ok(snapshot) => Json(json!({"ok": true, "plugins": snapshot})).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
}

async fn control_plugins_call(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ToolCallBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    execute_tool(state, body, true).await
}

async fn control_backup(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    let cfg = state.config();
    let dir = if cfg.backup.directory.trim().is_empty() {
        state.data_dir().join("备份")
    } else {
        PathBuf::from(&cfg.backup.directory)
    };
    match state.db().backup(&dir) {
        Ok(path) => {
            Db::prune_backups(&dir, cfg.backup.keep);
            Json(json!({"ok": true, "path": path})).into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"ok": false, "error": err.to_string()})),
        )
            .into_response(),
    }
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
