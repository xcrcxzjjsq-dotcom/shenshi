// 由 server.rs 拆分：control
use super::*;

pub(crate) async fn control_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

pub(crate) async fn control_health(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

pub(crate) async fn control_router_get(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

pub(crate) async fn control_router_patch(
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
pub(crate) struct RoutingQuery {
    #[serde(default)]
    pub(crate) limit: Option<usize>,
    #[serde(default)]
    pub(crate) offset: Option<usize>,
    #[serde(default)]
    pub(crate) from: Option<i64>,
    #[serde(default)]
    pub(crate) to: Option<i64>,
    #[serde(default)]
    pub(crate) intent: Option<String>,
    #[serde(default)]
    pub(crate) outcome: Option<String>,
    #[serde(default)]
    pub(crate) conversation_id: Option<String>,
    #[serde(default)]
    pub(crate) status: Option<i64>,
    #[serde(default)]
    pub(crate) cascade_used: Option<bool>,
}

pub(crate) async fn control_routing_decisions(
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

pub(crate) async fn control_routing_decision(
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
pub(crate) struct RoutingOutcomeBody {
    pub(crate) id: String,
    pub(crate) outcome: String,
}

pub(crate) async fn control_routing_outcome(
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
pub(crate) struct ControlContextBody {
    pub(crate) scope: String,
    pub(crate) key: String,
    #[serde(default)]
    pub(crate) value: Option<Value>,
}

pub(crate) async fn control_context_list(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    Json(json!({"ok": true, "scopes": state.context_snapshot(true)})).into_response()
}

pub(crate) async fn control_context_put(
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

pub(crate) async fn control_context_delete(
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

pub(crate) async fn control_config_get(State(state): State<AppState>, headers: HeaderMap) -> Response {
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
pub(crate) struct ConfigWriteQuery {
    #[serde(default)]
    pub(crate) keep_cache: bool,
    /// 可选乐观并发：传入客户端读到的 revision，配置已被其他写入改过时返回 409。
    #[serde(default)]
    pub(crate) revision: Option<u64>,
}

pub(crate) async fn control_config_post(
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
pub(crate) struct LogsQuery {
    #[serde(default = "default_limit")]
    pub(crate) limit: usize,
}
pub(crate) fn default_limit() -> usize {
    100
}

pub(crate) async fn control_logs(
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
pub(crate) struct UsageQuery {
    #[serde(default = "default_days")]
    pub(crate) days: usize,
}
pub(crate) fn default_days() -> usize {
    14
}

pub(crate) async fn control_usage(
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

pub(crate) async fn control_cache(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

pub(crate) async fn control_cache_clear(State(state): State<AppState>, headers: HeaderMap) -> Response {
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
pub(crate) struct ProviderTestBody {
    pub(crate) provider_id: String,
}

pub(crate) async fn control_provider_test(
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

pub(crate) async fn control_plugins(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

pub(crate) async fn control_plugins_reload(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

pub(crate) async fn control_plugins_call(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ToolCallBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "control") {
        return response;
    }
    execute_tool(state, body, true).await
}

pub(crate) async fn control_backup(State(state): State<AppState>, headers: HeaderMap) -> Response {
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

