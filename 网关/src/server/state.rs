// 由 server.rs 拆分：state
use super::*;


#[derive(Clone)]
pub struct AppState {
    pub plugins: Arc<PluginManager>,
    pub(crate) inner: Arc<Inner>,
}

pub(crate) struct Inner {
    pub(crate) config: RwLock<GatewayConfig>,
    pub(crate) config_path: PathBuf,
    pub(crate) data_dir: PathBuf,
    pub(crate) db: Db,
    pub(crate) http: reqwest::Client,
    pub(crate) health: RwLock<HashMap<String, Health>>,
    pub(crate) started_at: Instant,
    pub(crate) request_count: AtomicU64,
    pub(crate) request_id_seq: AtomicI64,
    pub(crate) account_cursor: AtomicU64,
    pub(crate) rate_window: parking_lot::Mutex<std::collections::VecDeque<Instant>>,
    pub(crate) live_streams: RwLock<HashMap<String, broadcast::Sender<(i64, Bytes)>>>,
    /// 会话最近一次确认的意图，仅用于多轮追问继承；不保存正文。
    pub(crate) session_intents: RwLock<HashMap<String, (String, i64)>>,
    /// 三级上下文：workspace / skill / plugin 各自命名空间。
    pub(crate) contexts: RwLock<HashMap<String, HashMap<String, Value>>>,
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
    pub(crate) fn new(provider: &str) -> Self {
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
    pub(crate) fn is_open(&self) -> bool {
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

    pub(crate) fn next_account_cursor(&self) -> usize {
        self.inner.account_cursor.fetch_add(1, Ordering::Relaxed) as usize
    }

    pub(crate) fn allow_request(&self) -> bool {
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

    pub(crate) fn register_live_stream(&self, session: &str) -> broadcast::Sender<(i64, Bytes)> {
        let (tx, _) = broadcast::channel(256);
        self.inner
            .live_streams
            .write()
            .insert(session.to_string(), tx.clone());
        tx
    }

    pub(crate) fn live_stream(&self, session: &str) -> Option<broadcast::Sender<(i64, Bytes)>> {
        self.inner.live_streams.read().get(session).cloned()
    }

    pub(crate) fn finish_live_stream(&self, session: &str) {
        self.inner.live_streams.write().remove(session);
    }

    pub(crate) fn previous_intent(&self, conversation_id: &str) -> Option<String> {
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

    pub(crate) fn remember_intent(&self, conversation_id: &str, intent: &str) {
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

    pub(crate) fn record_route_plan(&self, plan: &RoutePlan, caller: &Caller) {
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

    pub(crate) fn record_route_attempt(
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

    pub(crate) fn finish_route_plan(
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

    pub(crate) fn mark_route_selected(&self, request_id: &str, selected: &str, provider: &str) {
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let _ = self
            .db()
            .update_routing_selected(request_id, selected, provider);
    }

    pub(crate) fn mark_route_cascade(&self, request_id: &str, used: bool, escalated: bool) {
        if !self.inner.config.read().router.observation.enabled {
            return;
        }
        let _ = self
            .db()
            .update_routing_cascade(request_id, used, escalated);
    }

    pub(crate) fn context_put(&self, scope: &str, key: &str, value: Value) {
        self.inner
            .contexts
            .write()
            .entry(scope.to_string())
            .or_default()
            .insert(key.to_string(), value.clone());
        let _ = self.inner.db.context_put(scope, key, &value);
    }

    pub(crate) fn context_get(&self, scope: &str, key: &str) -> Option<Value> {
        self.inner
            .contexts
            .read()
            .get(scope)
            .and_then(|bucket| bucket.get(key).cloned())
    }

    pub(crate) fn context_delete(&self, scope: &str, key: &str) -> bool {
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

    pub(crate) fn context_resolve(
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

    pub(crate) fn context_snapshot(&self, include_values: bool) -> Vec<Value> {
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

    pub(crate) fn prune_observability_now(&self) {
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

    pub(crate) fn note_success(&self, provider: &str, latency_ms: i64) {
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

    pub(crate) fn note_failure(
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

    pub(crate) fn can_attempt(&self, provider: &str) -> bool {
        self.inner
            .health
            .read()
            .get(provider)
            .map(|h| !h.is_open())
            .unwrap_or(true)
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Caller {
    pub(crate) key_id: String,
    pub(crate) tenant: String,
}

pub(crate) fn auth_error(message: &str) -> Response {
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

pub(crate) fn rate_limited_response() -> Response {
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

pub(crate) fn authenticate(state: &AppState, headers: &HeaderMap, scope: &str) -> Result<Caller, Response> {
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

pub(crate) fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub(crate) fn requested_skill(headers: &HeaderMap) -> Option<String> {
    headers
        .get("x-xiaom-skill")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

pub(crate) fn validate_config(cfg: &GatewayConfig) -> anyhow::Result<()> {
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

