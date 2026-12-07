use anyhow::{Context, Result};
use chrono::{Local, Utc};
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Clone)]
pub struct Db {
    conn: Arc<Mutex<Connection>>,
    path: PathBuf,
}

#[derive(Clone, Debug, Serialize)]
pub struct RequestRecord {
    pub id: String,
    pub created_at: i64,
    pub method: String,
    pub path: String,
    pub model: String,
    pub provider: String,
    pub status: i64,
    pub duration_ms: i64,
    pub ttft_ms: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub total_tokens: i64,
    pub stream: bool,
    pub tenant: String,
    pub key_id: String,
    pub error: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct StreamSession {
    pub id: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub model: String,
    pub provider: String,
    pub status: String,
    pub last_seq: i64,
    pub full_text: String,
    pub finish_reason: String,
    pub request_json: String,
    pub protocol: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct StreamChunk {
    pub seq: i64,
    pub event: String,
    pub created_at: i64,
}

#[derive(Clone, Debug)]
pub struct RoutingDecisionRecord {
    pub id: String,
    pub created_at: i64,
    pub tenant: String,
    pub key_id: String,
    pub conversation_id: String,
    pub session_turn: u32,
    pub mode: String,
    pub requested: String,
    pub intent: String,
    pub confidence: f32,
    pub intent_source: String,
    pub shadow_intent: String,
    pub shadow_confidence: f32,
    pub signals_json: String,
    pub candidates_json: String,
    pub selected: String,
    pub selected_provider: String,
    pub cascade_requested: bool,
    pub cascade_mode: String,
    pub route_reason: String,
    pub config_revision: u64,
    pub config_hash: String,
    pub classifier_version: String,
}

#[derive(Clone, Debug)]
pub struct RoutingAttemptRecord {
    pub decision_id: String,
    pub seq: i64,
    pub stage: String,
    pub target: String,
    pub provider: String,
    pub model: String,
    pub status: i64,
    pub outcome: String,
    pub latency_ms: i64,
    pub ttft_ms: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub error: String,
    pub reason: String,
}

#[derive(Clone, Debug, Default)]
pub struct RoutingFilter {
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub intent: Option<String>,
    pub outcome: Option<String>,
    pub conversation_id: Option<String>,
    pub status: Option<i64>,
    pub cascade_used: Option<bool>,
    pub limit: usize,
    pub offset: usize,
}

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)
            .with_context(|| format!("打开网关数据库失败: {}", path.display()))?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS requests (
              id TEXT PRIMARY KEY,
              created_at INTEGER NOT NULL,
              method TEXT NOT NULL,
              path TEXT NOT NULL,
              model TEXT NOT NULL DEFAULT '',
              provider TEXT NOT NULL DEFAULT '',
              status INTEGER NOT NULL DEFAULT 0,
              duration_ms INTEGER NOT NULL DEFAULT 0,
              ttft_ms INTEGER NOT NULL DEFAULT 0,
              prompt_tokens INTEGER NOT NULL DEFAULT 0,
              completion_tokens INTEGER NOT NULL DEFAULT 0,
              total_tokens INTEGER NOT NULL DEFAULT 0,
              stream INTEGER NOT NULL DEFAULT 0,
              tenant TEXT NOT NULL DEFAULT 'local',
              key_id TEXT NOT NULL DEFAULT '',
              error TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_requests_created ON requests(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_requests_model ON requests(model);
            CREATE TABLE IF NOT EXISTS stream_sessions (
              id TEXT PRIMARY KEY,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              model TEXT NOT NULL DEFAULT '',
              provider TEXT NOT NULL DEFAULT '',
              status TEXT NOT NULL DEFAULT 'streaming',
              last_seq INTEGER NOT NULL DEFAULT 0,
              full_text TEXT NOT NULL DEFAULT '',
              finish_reason TEXT NOT NULL DEFAULT '',
              request_json TEXT NOT NULL DEFAULT '{}',
              protocol TEXT NOT NULL DEFAULT 'openai'
            );
            CREATE TABLE IF NOT EXISTS stream_chunks (
              session_id TEXT NOT NULL,
              seq INTEGER NOT NULL,
              event TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              PRIMARY KEY(session_id, seq)
            );
            CREATE INDEX IF NOT EXISTS idx_stream_chunks_session ON stream_chunks(session_id, seq);
            CREATE TABLE IF NOT EXISTS provider_events (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              request_id TEXT NOT NULL DEFAULT '',
              provider TEXT NOT NULL DEFAULT '',
              account TEXT NOT NULL DEFAULT '',
              model TEXT NOT NULL DEFAULT '',
              event TEXT NOT NULL DEFAULT '',
              status INTEGER NOT NULL DEFAULT 0,
              error TEXT NOT NULL DEFAULT '',
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_provider_events_request ON provider_events(request_id);
            CREATE TABLE IF NOT EXISTS plugin_calls (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              request_id TEXT NOT NULL DEFAULT '',
              plugin TEXT NOT NULL DEFAULT '',
              tool TEXT NOT NULL DEFAULT '',
              approved INTEGER NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT '',
              duration_ms INTEGER NOT NULL DEFAULT 0,
              error TEXT NOT NULL DEFAULT '',
              created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS usage_daily (
              key_id TEXT NOT NULL,
              day TEXT NOT NULL,
              requests INTEGER NOT NULL DEFAULT 0,
              failed INTEGER NOT NULL DEFAULT 0,
              tokens INTEGER NOT NULL DEFAULT 0,
              prompt_tokens INTEGER NOT NULL DEFAULT 0,
              completion_tokens INTEGER NOT NULL DEFAULT 0,
              PRIMARY KEY(key_id, day)
            );
            CREATE TABLE IF NOT EXISTS response_cache (
              key TEXT PRIMARY KEY,
              created_at INTEGER NOT NULL,
              expires_at INTEGER NOT NULL,
              model TEXT NOT NULL DEFAULT '',
              provider TEXT NOT NULL DEFAULT '',
              body TEXT NOT NULL,
              prompt_tokens INTEGER NOT NULL DEFAULT 0,
              completion_tokens INTEGER NOT NULL DEFAULT 0,
              hits INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_response_cache_expiry ON response_cache(expires_at);
            CREATE TABLE IF NOT EXISTS context_entries (
              scope TEXT NOT NULL,
              key TEXT NOT NULL,
              value TEXT NOT NULL,
              updated_at INTEGER NOT NULL,
              PRIMARY KEY(scope, key)
            );
            CREATE TABLE IF NOT EXISTS routing_decisions (
              id TEXT PRIMARY KEY,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL,
              tenant TEXT NOT NULL DEFAULT 'local',
              key_id TEXT NOT NULL DEFAULT '',
              conversation_id TEXT NOT NULL DEFAULT '',
              session_turn INTEGER NOT NULL DEFAULT 0,
              mode TEXT NOT NULL DEFAULT 'auto',
              requested TEXT NOT NULL DEFAULT '',
              intent TEXT NOT NULL DEFAULT '',
              confidence REAL NOT NULL DEFAULT 0,
              intent_source TEXT NOT NULL DEFAULT '',
              shadow_intent TEXT NOT NULL DEFAULT '',
              shadow_confidence REAL NOT NULL DEFAULT 0,
              signals_json TEXT NOT NULL DEFAULT '{}',
              candidates_json TEXT NOT NULL DEFAULT '[]',
              selected TEXT NOT NULL DEFAULT '',
              selected_provider TEXT NOT NULL DEFAULT '',
              cascade_requested INTEGER NOT NULL DEFAULT 0,
              cascade_mode TEXT NOT NULL DEFAULT 'off',
              cascade_used INTEGER NOT NULL DEFAULT 0,
              escalated INTEGER NOT NULL DEFAULT 0,
              route_reason TEXT NOT NULL DEFAULT '',
              outcome TEXT NOT NULL DEFAULT 'pending',
              status INTEGER NOT NULL DEFAULT 0,
              duration_ms INTEGER NOT NULL DEFAULT 0,
              ttft_ms INTEGER NOT NULL DEFAULT 0,
              prompt_tokens INTEGER NOT NULL DEFAULT 0,
              completion_tokens INTEGER NOT NULL DEFAULT 0,
              error TEXT NOT NULL DEFAULT '',
              config_revision INTEGER NOT NULL DEFAULT 0,
              config_hash TEXT NOT NULL DEFAULT '',
              classifier_version TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_routing_decisions_created
              ON routing_decisions(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_routing_decisions_intent
              ON routing_decisions(intent, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_routing_decisions_outcome
              ON routing_decisions(outcome, created_at DESC);
            CREATE TABLE IF NOT EXISTS routing_attempts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              decision_id TEXT NOT NULL,
              seq INTEGER NOT NULL DEFAULT 0,
              stage TEXT NOT NULL DEFAULT 'primary',
              target TEXT NOT NULL DEFAULT '',
              provider TEXT NOT NULL DEFAULT '',
              model TEXT NOT NULL DEFAULT '',
              status INTEGER NOT NULL DEFAULT 0,
              outcome TEXT NOT NULL DEFAULT '',
              latency_ms INTEGER NOT NULL DEFAULT 0,
              ttft_ms INTEGER NOT NULL DEFAULT 0,
              prompt_tokens INTEGER NOT NULL DEFAULT 0,
              completion_tokens INTEGER NOT NULL DEFAULT 0,
              error TEXT NOT NULL DEFAULT '',
              reason TEXT NOT NULL DEFAULT '',
              created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_routing_attempts_decision
              ON routing_attempts(decision_id, seq);
            PRAGMA user_version=2;
            "#,
        )?;
        // 旧版本曾把完整请求体写进流式会话；升级后只保留脱敏摘要，启动时清掉历史原文。
        conn.execute(
            r#"UPDATE stream_sessions
               SET request_json='{"sanitized":true,"legacy_scrubbed":true}'
               WHERE request_json NOT LIKE '{"sanitized":true%'"#,
            [],
        )?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            path: path.to_path_buf(),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn record_routing_decision(&self, r: &RoutingDecisionRecord) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            r#"INSERT OR REPLACE INTO routing_decisions
               (id,created_at,updated_at,tenant,key_id,conversation_id,session_turn,mode,requested,
                intent,confidence,intent_source,shadow_intent,shadow_confidence,signals_json,
                candidates_json,selected,selected_provider,cascade_requested,cascade_mode,
                route_reason,outcome,status,duration_ms,ttft_ms,prompt_tokens,completion_tokens,
                error,config_revision,config_hash,classifier_version)
               VALUES(?1,?2,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,
                      ?20,'pending',0,0,0,0,0,'',?21,?22,?23)"#,
            params![
                r.id,
                r.created_at,
                r.tenant,
                r.key_id,
                r.conversation_id,
                r.session_turn as i64,
                r.mode,
                r.requested,
                r.intent,
                r.confidence as f64,
                r.intent_source,
                r.shadow_intent,
                r.shadow_confidence as f64,
                r.signals_json,
                r.candidates_json,
                r.selected,
                r.selected_provider,
                r.cascade_requested as i32,
                r.cascade_mode,
                r.route_reason,
                r.config_revision as i64,
                r.config_hash,
                r.classifier_version
            ],
        )?;
        Ok(())
    }

    pub fn finish_routing_decision(
        &self,
        id: &str,
        outcome: &str,
        status: i64,
        duration_ms: i64,
        ttft_ms: i64,
        prompt_tokens: i64,
        completion_tokens: i64,
        error: &str,
    ) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            r#"UPDATE routing_decisions SET
                 updated_at=?2,outcome=?3,status=?4,duration_ms=?5,ttft_ms=?6,
                 prompt_tokens=?7,completion_tokens=?8,error=?9
               WHERE id=?1"#,
            params![
                id,
                Utc::now().timestamp_millis(),
                outcome,
                status,
                duration_ms,
                ttft_ms,
                prompt_tokens,
                completion_tokens,
                error
            ],
        )?;
        Ok(())
    }

    pub fn record_routing_attempt(&self, r: &RoutingAttemptRecord) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            r#"INSERT INTO routing_attempts
               (decision_id,seq,stage,target,provider,model,status,outcome,latency_ms,ttft_ms,
                prompt_tokens,completion_tokens,error,reason,created_at)
               VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)"#,
            params![
                r.decision_id,
                r.seq,
                r.stage,
                r.target,
                r.provider,
                r.model,
                r.status,
                r.outcome,
                r.latency_ms,
                r.ttft_ms,
                r.prompt_tokens,
                r.completion_tokens,
                r.error,
                r.reason,
                Utc::now().timestamp_millis()
            ],
        )?;
        Ok(())
    }

    pub fn routing_decisions(&self, filter: &RoutingFilter) -> Result<Vec<Value>> {
        let conn = self.conn.lock();
        let limit = filter.limit.clamp(1, 500) as i64;
        let offset = filter.offset as i64;
        let mut stmt = conn.prepare(
            r#"SELECT id,created_at,updated_at,conversation_id,session_turn,mode,requested,intent,
                      confidence,intent_source,shadow_intent,shadow_confidence,selected,
                      selected_provider,cascade_requested,cascade_mode,cascade_used,escalated,
                      route_reason,outcome,status,duration_ms,ttft_ms,prompt_tokens,
                      completion_tokens,error,config_revision,config_hash,classifier_version,
                      signals_json,candidates_json
               FROM routing_decisions
               WHERE (?1=0 OR created_at>=?1)
                 AND (?2=0 OR created_at<=?2)
                 AND (?3='' OR intent=?3)
                 AND (?4='' OR outcome=?4)
                 AND (?5='' OR conversation_id=?5)
                 AND (?6=-1 OR status=?6)
                 AND (?7=-1 OR cascade_used=?7)
               ORDER BY created_at DESC LIMIT ?8 OFFSET ?9"#,
        )?;
        let rows = stmt.query_map(
            params![
                filter.from.unwrap_or(0),
                filter.to.unwrap_or(0),
                filter.intent.clone().unwrap_or_default(),
                filter.outcome.clone().unwrap_or_default(),
                filter.conversation_id.clone().unwrap_or_default(),
                filter.status.unwrap_or(-1),
                filter.cascade_used.map(|v| if v { 1 } else { 0 }).unwrap_or(-1),
                limit,
                offset
            ],
            |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "request_id": row.get::<_, String>(0)?,
                    "created_at": row.get::<_, i64>(1)?,
                    "updated_at": row.get::<_, i64>(2)?,
                    "conversation_id": row.get::<_, String>(3)?,
                    "session_turn": row.get::<_, i64>(4)?,
                    "mode": row.get::<_, String>(5)?,
                    "requested": row.get::<_, String>(6)?,
                    "intent": row.get::<_, String>(7)?,
                    "confidence": row.get::<_, f64>(8)?,
                    "intent_source": row.get::<_, String>(9)?,
                    "shadow_intent": row.get::<_, String>(10)?,
                    "shadow_confidence": row.get::<_, f64>(11)?,
                    "selected": row.get::<_, String>(12)?,
                    "selected_provider": row.get::<_, String>(13)?,
                    "cascade_requested": row.get::<_, i64>(14)? != 0,
                    "cascade_mode": row.get::<_, String>(15)?,
                    "cascade_used": row.get::<_, i64>(16)? != 0,
                    "escalated": row.get::<_, i64>(17)? != 0,
                    "route_reason": row.get::<_, String>(18)?,
                    "outcome": row.get::<_, String>(19)?,
                    "status": row.get::<_, i64>(20)?,
                    "duration_ms": row.get::<_, i64>(21)?,
                    "ttft_ms": row.get::<_, i64>(22)?,
                    "prompt_tokens": row.get::<_, i64>(23)?,
                    "completion_tokens": row.get::<_, i64>(24)?,
                    "error": row.get::<_, String>(25)?,
                    "config_revision": row.get::<_, i64>(26)?,
                    "config_hash": row.get::<_, String>(27)?,
                    "classifier_version": row.get::<_, String>(28)?,
                    "signals": serde_json::from_str::<Value>(&row.get::<_, String>(29)?).unwrap_or(Value::Null),
                    "candidates": serde_json::from_str::<Value>(&row.get::<_, String>(30)?).unwrap_or(Value::Null),
                }))
            },
        )?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn routing_decision(&self, id: &str) -> Result<Option<Value>> {
        let conn = self.conn.lock();
        let found = conn
            .query_row(
                r#"SELECT id,created_at,updated_at,conversation_id,session_turn,mode,requested,intent,
                          confidence,intent_source,shadow_intent,shadow_confidence,selected,
                          selected_provider,cascade_requested,cascade_mode,cascade_used,escalated,
                          route_reason,outcome,status,duration_ms,ttft_ms,prompt_tokens,
                          completion_tokens,error,config_revision,config_hash,classifier_version,
                          signals_json,candidates_json
                   FROM routing_decisions WHERE id=?1"#,
                params![id],
                |row| {
                    Ok(serde_json::json!({
                        "id": row.get::<_, String>(0)?,
                        "request_id": row.get::<_, String>(0)?,
                        "created_at": row.get::<_, i64>(1)?,
                        "updated_at": row.get::<_, i64>(2)?,
                        "conversation_id": row.get::<_, String>(3)?,
                        "session_turn": row.get::<_, i64>(4)?,
                        "mode": row.get::<_, String>(5)?,
                        "requested": row.get::<_, String>(6)?,
                        "intent": row.get::<_, String>(7)?,
                        "confidence": row.get::<_, f64>(8)?,
                        "intent_source": row.get::<_, String>(9)?,
                        "shadow_intent": row.get::<_, String>(10)?,
                        "shadow_confidence": row.get::<_, f64>(11)?,
                        "selected": row.get::<_, String>(12)?,
                        "selected_provider": row.get::<_, String>(13)?,
                        "cascade_requested": row.get::<_, i64>(14)? != 0,
                        "cascade_mode": row.get::<_, String>(15)?,
                        "cascade_used": row.get::<_, i64>(16)? != 0,
                        "escalated": row.get::<_, i64>(17)? != 0,
                        "route_reason": row.get::<_, String>(18)?,
                        "outcome": row.get::<_, String>(19)?,
                        "status": row.get::<_, i64>(20)?,
                        "duration_ms": row.get::<_, i64>(21)?,
                        "ttft_ms": row.get::<_, i64>(22)?,
                        "prompt_tokens": row.get::<_, i64>(23)?,
                        "completion_tokens": row.get::<_, i64>(24)?,
                        "error": row.get::<_, String>(25)?,
                        "config_revision": row.get::<_, i64>(26)?,
                        "config_hash": row.get::<_, String>(27)?,
                        "classifier_version": row.get::<_, String>(28)?,
                        "signals": serde_json::from_str::<Value>(&row.get::<_, String>(29)?).unwrap_or(Value::Null),
                        "candidates": serde_json::from_str::<Value>(&row.get::<_, String>(30)?).unwrap_or(Value::Null),
                    }))
                },
            )
            .optional()?;
        let Some(mut value) = found else {
            return Ok(None);
        };
        let mut stmt = conn.prepare(
            r#"SELECT seq,stage,target,provider,model,status,outcome,latency_ms,ttft_ms,
                      prompt_tokens,completion_tokens,error,reason,created_at
               FROM routing_attempts WHERE decision_id=?1 ORDER BY seq ASC"#,
        )?;
        let attempts = stmt
            .query_map(params![id], |row| {
                Ok(serde_json::json!({
                    "seq": row.get::<_, i64>(0)?,
                    "stage": row.get::<_, String>(1)?,
                    "target": row.get::<_, String>(2)?,
                    "provider": row.get::<_, String>(3)?,
                    "model": row.get::<_, String>(4)?,
                    "status": row.get::<_, i64>(5)?,
                    "outcome": row.get::<_, String>(6)?,
                    "latency_ms": row.get::<_, i64>(7)?,
                    "ttft_ms": row.get::<_, i64>(8)?,
                    "prompt_tokens": row.get::<_, i64>(9)?,
                    "completion_tokens": row.get::<_, i64>(10)?,
                    "error": row.get::<_, String>(11)?,
                    "reason": row.get::<_, String>(12)?,
                    "created_at": row.get::<_, i64>(13)?,
                }))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        if let Some(object) = value.as_object_mut() {
            object.insert("attempts".into(), Value::Array(attempts));
        }
        Ok(Some(value))
    }

    pub fn update_routing_outcome(&self, id: &str, outcome: &str) -> Result<bool> {
        let conn = self.conn.lock();
        let changed = conn.execute(
            "UPDATE routing_decisions SET outcome=?2,updated_at=?3 WHERE id=?1",
            params![id, outcome, Utc::now().timestamp_millis()],
        )?;
        Ok(changed > 0)
    }

    pub fn update_routing_selected(
        &self,
        id: &str,
        selected: &str,
        provider: &str,
    ) -> Result<bool> {
        let conn = self.conn.lock();
        let changed = conn.execute(
            "UPDATE routing_decisions SET selected=?2,selected_provider=?3,updated_at=?4 WHERE id=?1",
            params![id, selected, provider, Utc::now().timestamp_millis()],
        )?;
        Ok(changed > 0)
    }

    pub fn update_routing_cascade(&self, id: &str, used: bool, escalated: bool) -> Result<bool> {
        let conn = self.conn.lock();
        let changed = conn.execute(
            "UPDATE routing_decisions SET cascade_used=?2,escalated=?3,updated_at=?4 WHERE id=?1",
            params![
                id,
                if used { 1 } else { 0 },
                if escalated { 1 } else { 0 },
                Utc::now().timestamp_millis()
            ],
        )?;
        Ok(changed > 0)
    }

    #[cfg(test)]
    pub fn prune_routing_decisions(&self, before: i64) -> Result<usize> {
        let conn = self.conn.lock();
        conn.execute(
            "DELETE FROM routing_attempts WHERE decision_id IN (SELECT id FROM routing_decisions WHERE created_at<?1)",
            params![before],
        )?;
        let removed = conn.execute(
            "DELETE FROM routing_decisions WHERE created_at<?1",
            params![before],
        )?;
        Ok(removed)
    }

    /// 统一清理网关观测数据：请求、流式会话/分片、Provider 事件、路由决策。
    /// 保留期由 `router.observation.retention_days` 控制；正在写入的会话不会被删。
    pub fn prune_observability(&self, before: i64) -> Result<(usize, usize, usize, usize)> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM stream_chunks WHERE session_id IN (SELECT id FROM stream_sessions WHERE updated_at<?1)",
            params![before],
        )?;
        let streams = tx.execute(
            "DELETE FROM stream_sessions WHERE updated_at<?1",
            params![before],
        )?;
        let requests = tx.execute("DELETE FROM requests WHERE created_at<?1", params![before])?;
        let events = tx.execute(
            "DELETE FROM provider_events WHERE created_at<?1",
            params![before],
        )?;
        tx.execute(
            "DELETE FROM routing_attempts WHERE decision_id IN (SELECT id FROM routing_decisions WHERE created_at<?1)",
            params![before],
        )?;
        let routes = tx.execute(
            "DELETE FROM routing_decisions WHERE created_at<?1",
            params![before],
        )?;
        tx.commit()?;
        Ok((streams, requests, events, routes))
    }

    pub fn record_request(&self, r: &RequestRecord) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            r#"INSERT OR REPLACE INTO requests
               (id,created_at,method,path,model,provider,status,duration_ms,ttft_ms,prompt_tokens,completion_tokens,total_tokens,stream,tenant,key_id,error)
               VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)"#,
            params![
                r.id, r.created_at, r.method, r.path, r.model, r.provider, r.status,
                r.duration_ms, r.ttft_ms, r.prompt_tokens, r.completion_tokens,
                r.total_tokens, r.stream as i32, r.tenant, r.key_id, r.error
            ],
        )?;
        let day = Local::now().format("%Y-%m-%d").to_string();
        let failed = if r.status >= 200 && r.status < 400 {
            0
        } else {
            1
        };
        conn.execute(
            r#"INSERT INTO usage_daily(key_id,day,requests,failed,tokens,prompt_tokens,completion_tokens)
               VALUES(?1,?2,1,?3,?4,?5,?6)
               ON CONFLICT(key_id,day) DO UPDATE SET
                 requests=requests+1,
                 failed=failed+excluded.failed,
                 tokens=tokens+excluded.tokens,
                 prompt_tokens=prompt_tokens+excluded.prompt_tokens,
                 completion_tokens=completion_tokens+excluded.completion_tokens"#,
            params![
                r.key_id, day, failed, r.total_tokens, r.prompt_tokens, r.completion_tokens
            ],
        )?;
        Ok(())
    }

    /// 流式请求在建立连接时先落一条记录（让并发/日志接口立刻可见），
    /// 真正结束后再回填总耗时、首字延迟、token 用量和错误状态，避免永久停在 0ms/200。
    /// 同时按“旧记录 → 新记录”的差值修正 usage_daily：流式成功后才拿到的 completion
    /// tokens 不能丢，流式中途失败也不能继续算成一次成功。
    pub fn finish_request(
        &self,
        id: &str,
        duration_ms: i64,
        ttft_ms: i64,
        status: i64,
        prompt_tokens: i64,
        completion_tokens: i64,
        error: &str,
    ) -> Result<()> {
        let conn = self.conn.lock();
        let old = conn
            .query_row(
                "SELECT status,prompt_tokens,completion_tokens,key_id FROM requests WHERE id=?1",
                params![id],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, String>(3)?,
                    ))
                },
            )
            .optional()?;
        let total_tokens = prompt_tokens + completion_tokens;
        conn.execute(
            r#"UPDATE requests
               SET duration_ms=?2, ttft_ms=?3, status=?4,
                   prompt_tokens=?5, completion_tokens=?6, total_tokens=?7, error=?8
               WHERE id=?1"#,
            params![
                id,
                duration_ms,
                ttft_ms,
                status,
                prompt_tokens,
                completion_tokens,
                total_tokens,
                error
            ],
        )?;
        if let Some((old_status, old_prompt, old_completion, key_id)) = old {
            let failed_delta = i64::from(!(200..400).contains(&status))
                - i64::from(!(200..400).contains(&old_status));
            let prompt_delta = prompt_tokens - old_prompt;
            let completion_delta = completion_tokens - old_completion;
            if failed_delta != 0 || prompt_delta != 0 || completion_delta != 0 {
                let day = Local::now().format("%Y-%m-%d").to_string();
                let _ = conn.execute(
                    r#"UPDATE usage_daily
                       SET failed=failed+?3, tokens=tokens+?4,
                           prompt_tokens=prompt_tokens+?5,
                           completion_tokens=completion_tokens+?6
                       WHERE key_id=?1 AND day=?2"#,
                    params![
                        key_id,
                        day,
                        failed_delta,
                        prompt_delta + completion_delta,
                        prompt_delta,
                        completion_delta
                    ],
                );
            }
        }
        Ok(())
    }

    pub fn recent_requests(&self, limit: usize) -> Result<Vec<RequestRecord>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            r#"SELECT id,created_at,method,path,model,provider,status,duration_ms,ttft_ms,
                      prompt_tokens,completion_tokens,total_tokens,stream,tenant,key_id,error
               FROM requests ORDER BY created_at DESC LIMIT ?1"#,
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            Ok(RequestRecord {
                id: row.get(0)?,
                created_at: row.get(1)?,
                method: row.get(2)?,
                path: row.get(3)?,
                model: row.get(4)?,
                provider: row.get(5)?,
                status: row.get(6)?,
                duration_ms: row.get(7)?,
                ttft_ms: row.get(8)?,
                prompt_tokens: row.get(9)?,
                completion_tokens: row.get(10)?,
                total_tokens: row.get(11)?,
                stream: row.get::<_, i32>(12)? != 0,
                tenant: row.get(13)?,
                key_id: row.get(14)?,
                error: row.get(15)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn usage_days(&self, days: usize) -> Result<Vec<Value>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            r#"SELECT day,SUM(requests),SUM(failed),SUM(tokens),SUM(prompt_tokens),SUM(completion_tokens)
               FROM usage_daily GROUP BY day ORDER BY day DESC LIMIT ?1"#,
        )?;
        let rows = stmt.query_map(params![days as i64], |row| {
            Ok(serde_json::json!({
                "day": row.get::<_, String>(0)?,
                "requests": row.get::<_, i64>(1)?,
                "failed": row.get::<_, i64>(2)?,
                "tokens": row.get::<_, i64>(3)?,
                "prompt_tokens": row.get::<_, i64>(4)?,
                "completion_tokens": row.get::<_, i64>(5)?,
            }))
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn usage_by_key(&self, day: &str) -> Result<Vec<Value>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            r#"SELECT key_id,requests,failed,tokens,prompt_tokens,completion_tokens
               FROM usage_daily WHERE day=?1 ORDER BY tokens DESC"#,
        )?;
        let rows = stmt.query_map(params![day], |row| {
            Ok(serde_json::json!({
                "key_id": row.get::<_, String>(0)?,
                "requests": row.get::<_, i64>(1)?,
                "failed": row.get::<_, i64>(2)?,
                "tokens": row.get::<_, i64>(3)?,
                "prompt_tokens": row.get::<_, i64>(4)?,
                "completion_tokens": row.get::<_, i64>(5)?,
            }))
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn daily_usage(&self, key_id: &str, day: &str) -> Result<(i64, i64)> {
        let conn = self.conn.lock();
        let found = conn
            .query_row(
                "SELECT tokens,requests FROM usage_daily WHERE key_id=?1 AND day=?2",
                params![key_id, day],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .optional()?;
        Ok(found.unwrap_or((0, 0)))
    }

    pub fn cache_get(&self, key: &str) -> Result<Option<Value>> {
        let conn = self.conn.lock();
        let now = Utc::now().timestamp_millis();
        let found = conn
            .query_row(
                "SELECT model,provider,body,prompt_tokens,completion_tokens,expires_at FROM response_cache WHERE key=?1",
                params![key],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                        row.get::<_, i64>(5)?,
                    ))
                },
            )
            .optional()?;
        let Some((model, provider, body, prompt_tokens, completion_tokens, expires_at)) = found
        else {
            return Ok(None);
        };
        if expires_at <= now {
            let _ = conn.execute("DELETE FROM response_cache WHERE key=?1", params![key]);
            return Ok(None);
        }
        let _ = conn.execute(
            "UPDATE response_cache SET hits=hits+1 WHERE key=?1",
            params![key],
        );
        let parsed = serde_json::from_str::<Value>(&body).ok();
        Ok(parsed.map(|value| {
            serde_json::json!({
                "value": value,
                "model": model,
                "provider": provider,
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
            })
        }))
    }

    pub fn cache_put(
        &self,
        key: &str,
        ttl_secs: u64,
        model: &str,
        provider: &str,
        body: &Value,
        prompt_tokens: i64,
        completion_tokens: i64,
        max_entries: usize,
    ) -> Result<()> {
        let conn = self.conn.lock();
        let now = Utc::now().timestamp_millis();
        let expires_at = now + (ttl_secs.max(30) as i64) * 1000;
        let raw = serde_json::to_string(body)?;
        conn.execute(
            r#"INSERT OR REPLACE INTO response_cache
               (key,created_at,expires_at,model,provider,body,prompt_tokens,completion_tokens,hits)
               VALUES(?1,?2,?3,?4,?5,?6,?7,?8,0)"#,
            params![
                key,
                now,
                expires_at,
                model,
                provider,
                raw,
                prompt_tokens,
                completion_tokens
            ],
        )?;
        let count: i64 =
            conn.query_row("SELECT COUNT(*) FROM response_cache", [], |row| row.get(0))?;
        let remove = count.saturating_sub(max_entries.max(1) as i64);
        if remove > 0 {
            conn.execute(
                "DELETE FROM response_cache WHERE key IN (SELECT key FROM response_cache ORDER BY created_at ASC LIMIT ?1)",
                params![remove],
            )?;
        }
        Ok(())
    }

    pub fn cache_stats(&self) -> Result<Value> {
        let conn = self.conn.lock();
        let (entries, hits, oldest, newest): (i64, i64, i64, i64) = conn.query_row(
            "SELECT COUNT(*),COALESCE(SUM(hits),0),COALESCE(MIN(created_at),0),COALESCE(MAX(created_at),0) FROM response_cache",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?;
        Ok(serde_json::json!({
            "entries": entries,
            "hits": hits,
            "oldest": oldest,
            "newest": newest,
        }))
    }

    pub fn cache_clear(&self) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM response_cache", [])?;
        Ok(())
    }

    pub fn load_contexts(
        &self,
    ) -> Result<std::collections::HashMap<String, std::collections::HashMap<String, Value>>> {
        let conn = self.conn.lock();
        let mut statement = conn.prepare("SELECT scope,key,value FROM context_entries")?;
        let rows = statement.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        let mut result: std::collections::HashMap<
            String,
            std::collections::HashMap<String, Value>,
        > = std::collections::HashMap::new();
        for row in rows {
            let (scope, key, raw) = row?;
            if let Ok(value) = serde_json::from_str::<Value>(&raw) {
                result.entry(scope).or_default().insert(key, value);
            }
        }
        Ok(result)
    }

    pub fn context_put(&self, scope: &str, key: &str, value: &Value) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR REPLACE INTO context_entries(scope,key,value,updated_at) VALUES(?1,?2,?3,?4)",
            params![
                scope,
                key,
                serde_json::to_string(value)?,
                Utc::now().timestamp_millis()
            ],
        )?;
        Ok(())
    }

    pub fn context_delete(&self, scope: &str, key: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "DELETE FROM context_entries WHERE scope=?1 AND key=?2",
            params![scope, key],
        )?;
        Ok(())
    }

    pub fn create_stream(
        &self,
        id: &str,
        model: &str,
        provider: &str,
        request_json: &str,
        protocol: &str,
    ) -> Result<()> {
        let now = Utc::now().timestamp_millis();
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO stream_sessions(id,created_at,updated_at,model,provider,request_json,protocol) VALUES(?1,?2,?2,?3,?4,?5,?6)",
            params![id, now, model, provider, request_json, protocol],
        )?;
        Ok(())
    }

    pub fn append_stream_chunk(
        &self,
        session_id: &str,
        seq: i64,
        event: &str,
        text_delta: &str,
        finish_reason: &str,
    ) -> Result<()> {
        let now = Utc::now().timestamp_millis();
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT OR IGNORE INTO stream_chunks(session_id,seq,event,created_at) VALUES(?1,?2,?3,?4)",
            params![session_id, seq, event, now],
        )?;
        if !text_delta.is_empty() {
            tx.execute(
                "UPDATE stream_sessions SET full_text=full_text||?1,updated_at=?2,last_seq=?3 WHERE id=?4",
                params![text_delta, now, seq, session_id],
            )?;
        } else {
            tx.execute(
                "UPDATE stream_sessions SET updated_at=?1,last_seq=?2 WHERE id=?3",
                params![now, seq, session_id],
            )?;
        }
        if !finish_reason.is_empty() {
            tx.execute(
                "UPDATE stream_sessions SET finish_reason=?1 WHERE id=?2",
                params![finish_reason, session_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn finish_stream(&self, session_id: &str, status: &str) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE stream_sessions SET status=?1,updated_at=?2 WHERE id=?3",
            params![status, Utc::now().timestamp_millis(), session_id],
        )?;
        Ok(())
    }

    pub fn get_stream_session(&self, id: &str) -> Result<Option<StreamSession>> {
        let conn = self.conn.lock();
        let found = conn
            .query_row(
                r#"SELECT id,created_at,updated_at,model,provider,status,last_seq,full_text,finish_reason,request_json,protocol
                   FROM stream_sessions WHERE id=?1"#,
                params![id],
                |row| {
                    Ok(StreamSession {
                        id: row.get(0)?,
                        created_at: row.get(1)?,
                        updated_at: row.get(2)?,
                        model: row.get(3)?,
                        provider: row.get(4)?,
                        status: row.get(5)?,
                        last_seq: row.get(6)?,
                        full_text: row.get(7)?,
                        finish_reason: row.get(8)?,
                        request_json: row.get(9)?,
                        protocol: row.get(10)?,
                    })
                },
            )
            .optional()?;
        Ok(found)
    }

    pub fn get_stream_chunks(&self, session_id: &str, from_seq: i64) -> Result<Vec<StreamChunk>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT seq,event,created_at FROM stream_chunks WHERE session_id=?1 AND seq>?2 ORDER BY seq ASC",
        )?;
        let rows = stmt.query_map(params![session_id, from_seq], |row| {
            Ok(StreamChunk {
                seq: row.get(0)?,
                event: row.get(1)?,
                created_at: row.get(2)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn record_provider_event(
        &self,
        request_id: &str,
        provider: &str,
        account: &str,
        model: &str,
        event: &str,
        status: i64,
        error: &str,
    ) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO provider_events(request_id,provider,account,model,event,status,error,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![request_id, provider, account, model, event, status, error, Utc::now().timestamp_millis()],
        )?;
        Ok(())
    }

    pub fn record_plugin_call(
        &self,
        request_id: &str,
        plugin: &str,
        tool: &str,
        approved: bool,
        status: &str,
        duration_ms: i64,
        error: &str,
    ) -> Result<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO plugin_calls(request_id,plugin,tool,approved,status,duration_ms,error,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![request_id, plugin, tool, approved as i32, status, duration_ms, error, Utc::now().timestamp_millis()],
        )?;
        Ok(())
    }

    pub fn backup(&self, directory: &Path) -> Result<PathBuf> {
        std::fs::create_dir_all(directory)?;
        let stamp = Local::now().format("%Y%m%d-%H%M%S");
        let target = directory.join(format!("网关-{}.db", stamp));
        let conn = self.conn.lock();
        conn.execute(
            "VACUUM INTO ?1",
            params![target.to_string_lossy().to_string()],
        )?;
        Ok(target)
    }

    pub fn prune_backups(directory: &Path, keep: usize) {
        if !directory.exists() {
            return;
        }
        if let Ok(entries) = std::fs::read_dir(directory) {
            let mut files: Vec<_> = entries
                .flatten()
                .filter(|e| e.path().extension().map(|x| x == "db").unwrap_or(false))
                .collect();
            files.sort_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
            if files.len() > keep {
                for file in files.iter().take(files.len() - keep) {
                    let _ = std::fs::remove_file(file.path());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary_db() -> (Db, PathBuf) {
        let directory = std::env::temp_dir().join(format!(
            "xiaom-gateway-test-{}-{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("gateway.db");
        let db = Db::open(&path).unwrap();
        (db, path)
    }

    #[test]
    fn cache_roundtrip_and_clear() {
        let (db, path) = temporary_db();
        let key = "cache-key";
        let value =
            serde_json::json!({"id":"chatcmpl-test","choices":[{"message":{"content":"hi"}}]});
        db.cache_put(key, 60, "auto", "demo", &value, 3, 2, 10)
            .unwrap();
        let hit = db.cache_get(key).unwrap().unwrap();
        assert_eq!(hit["provider"], "demo");
        assert_eq!(hit["value"]["id"], "chatcmpl-test");
        assert_eq!(db.cache_stats().unwrap()["entries"], 1);
        db.cache_clear().unwrap();
        assert!(db.cache_get(key).unwrap().is_none());
        drop(db);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn context_survives_db_reopen() {
        let (db, path) = temporary_db();
        db.context_put(
            "workspace:default",
            "mode",
            &serde_json::json!({"level":"skill"}),
        )
        .unwrap();
        drop(db);
        let reopened = Db::open(&path).unwrap();
        let contexts = reopened.load_contexts().unwrap();
        assert_eq!(contexts["workspace:default"]["mode"]["level"], "skill");
        reopened
            .context_delete("workspace:default", "mode")
            .unwrap();
        assert!(reopened.load_contexts().unwrap().is_empty());
        drop(reopened);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn legacy_stream_request_json_is_scrubbed_on_open() {
        let (db, path) = temporary_db();
        db.create_stream(
            "stream-1",
            "demo/fast",
            "demo",
            r#"{"messages":[{"role":"user","content":"不要留存的原文"}]}"#,
            "openai",
        )
        .unwrap();
        drop(db);
        let reopened = Db::open(&path).unwrap();
        let session = reopened.get_stream_session("stream-1").unwrap().unwrap();
        assert!(session.request_json.contains("\"sanitized\":true"));
        assert!(!session.request_json.contains("不要留存的原文"));
        drop(reopened);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn prune_observability_removes_requests_streams_and_events() {
        let (db, path) = temporary_db();
        db.record_request(&RequestRecord {
            id: "req-old".into(),
            created_at: 1,
            method: "POST".into(),
            path: "/v1/chat/completions".into(),
            model: "demo/fast".into(),
            provider: "demo".into(),
            status: 200,
            duration_ms: 10,
            ttft_ms: 2,
            prompt_tokens: 1,
            completion_tokens: 1,
            total_tokens: 2,
            stream: false,
            tenant: "local".into(),
            key_id: "k".into(),
            error: String::new(),
        })
        .unwrap();
        db.record_provider_event("req-old", "demo", "a", "fast", "success", 200, "")
            .unwrap();
        db.conn
            .lock()
            .execute("UPDATE provider_events SET created_at=1", [])
            .unwrap();
        db.create_stream(
            "stream-old",
            "demo/fast",
            "demo",
            r#"{"sanitized":true}"#,
            "openai",
        )
        .unwrap();
        db.conn
            .lock()
            .execute("UPDATE stream_sessions SET updated_at=1", [])
            .unwrap();
        let (streams, requests, events, routes) = db.prune_observability(i64::MAX).unwrap();
        assert_eq!((streams, requests, events, routes), (1, 1, 1, 0));
        drop(db);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn routing_decision_roundtrip_and_prune() {
        let (db, path) = temporary_db();
        db.record_routing_decision(&RoutingDecisionRecord {
            id: "req-1".into(),
            created_at: Utc::now().timestamp_millis(),
            tenant: "local".into(),
            key_id: "k".into(),
            conversation_id: "c-1".into(),
            session_turn: 2,
            mode: "auto".into(),
            requested: "app-current".into(),
            intent: "code".into(),
            confidence: 0.82,
            intent_source: "current_turn".into(),
            shadow_intent: "reasoning".into(),
            shadow_confidence: 0.61,
            signals_json: "{}".into(),
            candidates_json: "[]".into(),
            selected: "demo/m".into(),
            selected_provider: "demo".into(),
            cascade_requested: false,
            cascade_mode: "off".into(),
            route_reason: "规则分类 code".into(),
            config_revision: 3,
            config_hash: "abc".into(),
            classifier_version: "rules-v1".into(),
        })
        .unwrap();
        let filter = RoutingFilter {
            conversation_id: Some("c-1".into()),
            limit: 10,
            ..Default::default()
        };
        let rows = db.routing_decisions(&filter).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["id"], "req-1");
        assert_eq!(rows[0]["request_id"], "req-1");
        assert_eq!(rows[0]["intent"], "code");
        assert!(rows[0].get("messages").is_none());
        db.update_routing_selected("req-1", "demo/fallback", "demo")
            .unwrap();
        db.update_routing_outcome("req-1", "failure").unwrap();
        let detail = db.routing_decision("req-1").unwrap().unwrap();
        assert_eq!(detail["selected"], "demo/fallback");
        assert_eq!(detail["outcome"], "failure");
        assert_eq!(db.prune_routing_decisions(i64::MAX).unwrap(), 1);
        drop(db);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
