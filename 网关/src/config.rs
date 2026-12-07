use anyhow::{Context, Result};
use rand::{distributions::Alphanumeric, Rng};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

fn default_host() -> String {
    "127.0.0.1".to_string()
}
fn default_port() -> u16 {
    18790
}
fn default_true() -> bool {
    true
}
fn default_priority() -> i32 {
    100
}
fn default_timeout() -> u64 {
    120
}
fn default_threshold() -> u32 {
    3
}
fn default_cooldown() -> u64 {
    30
}
fn default_max_attempts() -> usize {
    6
}
fn default_max_body() -> usize {
    32 * 1024 * 1024
}
fn default_cache_ttl() -> u64 {
    900
}
fn default_cache_entries() -> usize {
    200
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GatewayConfig {
    #[serde(default)]
    pub server: ServerConfig,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub providers: Vec<ProviderConfig>,
    #[serde(default)]
    pub routes: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub router: RouterConfig,
    #[serde(default)]
    pub plugins: PluginConfig,
    #[serde(default)]
    pub cache: CacheConfig,
    #[serde(default)]
    pub sandbox: SandboxConfig,
    #[serde(default)]
    pub backup: BackupConfig,
    /// 配置版本，控制面用它做乐观并发；同步写入不能把它重置回 0。
    #[serde(default)]
    pub revision: u64,
}

impl Default for GatewayConfig {
    fn default() -> Self {
        Self {
            server: ServerConfig::default(),
            auth: AuthConfig::default(),
            providers: Vec::new(),
            routes: HashMap::new(),
            router: RouterConfig::default(),
            plugins: PluginConfig::default(),
            cache: CacheConfig::default(),
            sandbox: SandboxConfig::default(),
            backup: BackupConfig::default(),
            revision: 0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ServerConfig {
    #[serde(default = "default_host")]
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default = "default_timeout")]
    pub request_timeout_secs: u64,
    #[serde(default = "default_max_body")]
    pub max_body_bytes: usize,
    #[serde(default)]
    pub public_base_url: String,
    #[serde(default = "default_true")]
    pub local_only: bool,
    /// 0 表示不限制；用于个人本机防止脚本失控刷请求。
    #[serde(default)]
    pub requests_per_minute: u64,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            host: default_host(),
            port: default_port(),
            request_timeout_secs: default_timeout(),
            max_body_bytes: default_max_body(),
            public_base_url: String::new(),
            local_only: true,
            requests_per_minute: 0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AuthConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub keys: Vec<AuthKey>,
}

impl Default for AuthConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            keys: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AuthKey {
    pub id: String,
    pub key: String,
    #[serde(default = "default_tenant")]
    pub tenant: String,
    #[serde(default)]
    pub scopes: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub daily_token_cap: u64,
    #[serde(default)]
    pub daily_request_cap: u64,
}

fn default_tenant() -> String {
    "local".to_string()
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct ModelCapability {
    /// 由模型库同步而来；false 表示未知，过滤器不做硬性排除。
    #[serde(default)]
    pub known: bool,
    /// 通用 / 标题 / 视觉 / 嵌入；网关聊天只应路由到通用或视觉。
    #[serde(default)]
    pub purpose: String,
    #[serde(default)]
    pub tools: bool,
    #[serde(default)]
    pub vision: bool,
    #[serde(default)]
    pub reasoning: bool,
    #[serde(default)]
    pub json: bool,
    #[serde(default)]
    pub stream: bool,
    #[serde(default)]
    pub context_input: usize,
    #[serde(default)]
    pub context_output: usize,
    /// 0 表示未知；数字越大越贵，用于预算观察和排序提示。
    #[serde(default)]
    pub cost_tier: u8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProviderConfig {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub models: Vec<String>,
    /// 模型能力表，key 是上游模型标识；由模型库同步填充。
    #[serde(default)]
    pub model_caps: HashMap<String, ModelCapability>,
    #[serde(default = "default_priority")]
    pub priority: i32,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub accounts: Vec<ProviderAccount>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default = "default_timeout")]
    pub timeout_secs: u64,
    #[serde(default = "default_threshold")]
    pub failure_threshold: u32,
    #[serde(default = "default_cooldown")]
    pub cooldown_secs: u64,
    #[serde(default)]
    pub max_retries: u32,
    #[serde(default)]
    pub notes: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProviderAccount {
    pub id: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_priority")]
    pub weight: i32,
    #[serde(default)]
    pub base_url: String,
}

impl ProviderConfig {
    pub fn effective_accounts(&self) -> Vec<ProviderAccount> {
        let mut accounts: Vec<ProviderAccount> = self
            .accounts
            .iter()
            .filter(|a| a.enabled && !a.api_key.is_empty())
            .cloned()
            .collect();
        if accounts.is_empty() && !self.api_key.is_empty() {
            accounts.push(ProviderAccount {
                id: "default".to_string(),
                api_key: self.api_key.clone(),
                enabled: true,
                weight: 100,
                base_url: String::new(),
            });
        }
        if accounts.is_empty() {
            // 本地无鉴权推理服务（Ollama / vLLM / llama.cpp）允许空 key。
            if matches!(self.kind.as_str(), "ollama" | "openai_compatible" | "vllm")
                && (self.base_url.starts_with("http://127.0.0.1")
                    || self.base_url.starts_with("http://localhost"))
            {
                accounts.push(ProviderAccount {
                    id: "local".to_string(),
                    api_key: String::new(),
                    enabled: true,
                    weight: 100,
                    base_url: String::new(),
                });
            }
        }
        accounts
    }

    pub fn redacted(&self) -> ProviderConfig {
        let mut cloned = self.clone();
        cloned.api_key = mask_secret(&cloned.api_key);
        cloned.accounts = cloned
            .accounts
            .into_iter()
            .map(|mut a| {
                a.api_key = mask_secret(&a.api_key);
                a
            })
            .collect();
        cloned
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RouterConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_max_attempts")]
    pub max_attempts: usize,
    /// 由本机规则决定 simple/code/reasoning/default；不调用额外模型。
    /// 兼容旧配置里的 `semantic` 字段。
    #[serde(default = "default_true", alias = "semantic")]
    pub smart_classify: bool,
    /// 影子分类只落日志，不参与路由；后续可替换为 embedding 分类器。
    #[serde(default = "default_true")]
    pub shadow_classify: bool,
    #[serde(default)]
    pub auto_models: Vec<String>,
    #[serde(default)]
    pub simple_targets: Vec<String>,
    #[serde(default)]
    pub code_targets: Vec<String>,
    #[serde(default)]
    pub reasoning_targets: Vec<String>,
    #[serde(default)]
    pub creative_targets: Vec<String>,
    #[serde(default)]
    pub default_targets: Vec<String>,
    /// 最近一次由「同步模型库」自动生成的分流目标，用于区分用户手选值。
    #[serde(default)]
    pub auto_targets: Vec<String>,
    /// Skill 名称到模型目标的独立路由；请求头 `x-xiaom-skill` 命中时优先。
    #[serde(default)]
    pub skill_routes: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub cascade: CascadeConfig,
    #[serde(default)]
    pub observation: ObservationConfig,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CascadeConfig {
    /// 默认关闭；先规则 + 影子分类阶段不改变线上请求。
    #[serde(default)]
    pub enabled: bool,
    /// off | preflight。preflight：非流式先试轻量目标；流式把轻量目标提到首位，失败由候选循环回退。
    #[serde(default = "default_cascade_mode")]
    pub mode: String,
    #[serde(default)]
    pub light_targets: Vec<String>,
    #[serde(default = "default_quality_threshold")]
    pub quality_threshold: f32,
    #[serde(default = "default_max_escalation")]
    pub max_escalation: u8,
    #[serde(default = "default_extra_latency")]
    pub max_extra_latency_ms: u64,
}

fn default_cascade_mode() -> String {
    "off".into()
}
fn default_quality_threshold() -> f32 {
    0.6
}
fn default_max_escalation() -> u8 {
    1
}
fn default_extra_latency() -> u64 {
    3000
}

impl Default for CascadeConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            mode: default_cascade_mode(),
            light_targets: Vec::new(),
            quality_threshold: default_quality_threshold(),
            max_escalation: default_max_escalation(),
            max_extra_latency_ms: default_extra_latency(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ObservationConfig {
    /// 观测总开关；关闭时停止写路由决策/尝试，也停止定时清理。
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// 网关观测数据保留天数：请求、流式会话、Provider 事件与路由决策统一使用。
    #[serde(default = "default_observation_days")]
    pub retention_days: u32,
    #[serde(default = "default_true")]
    pub log_shadow: bool,
    #[serde(default = "default_true")]
    pub log_candidates: bool,
}

fn default_observation_days() -> u32 {
    90
}

impl Default for ObservationConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            retention_days: default_observation_days(),
            log_shadow: true,
            log_candidates: true,
        }
    }
}

impl Default for RouterConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            max_attempts: default_max_attempts(),
            smart_classify: true,
            shadow_classify: true,
            auto_models: vec!["auto".into(), "xiaom/auto".into()],
            simple_targets: Vec::new(),
            code_targets: Vec::new(),
            reasoning_targets: Vec::new(),
            creative_targets: Vec::new(),
            default_targets: Vec::new(),
            auto_targets: Vec::new(),
            skill_routes: HashMap::new(),
            cascade: CascadeConfig::default(),
            observation: ObservationConfig::default(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CacheConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_cache_ttl")]
    pub ttl_secs: u64,
    #[serde(default = "default_cache_entries")]
    pub max_entries: usize,
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            ttl_secs: default_cache_ttl(),
            max_entries: default_cache_entries(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PluginConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub directories: Vec<String>,
    #[serde(default = "default_true")]
    pub hot_reload: bool,
    #[serde(default)]
    pub approval_required: Vec<String>,
    #[serde(default)]
    pub allowed_network_hosts: Vec<String>,
    #[serde(default)]
    pub denied_paths: Vec<String>,
    #[serde(default = "default_true")]
    pub allow_workspace_read: bool,
    #[serde(default)]
    pub allow_workspace_write: bool,
}

impl Default for PluginConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            directories: vec!["python/plugins".into()],
            hot_reload: true,
            approval_required: vec!["shell.run".into(), "filesystem.write".into()],
            allowed_network_hosts: Vec::new(),
            denied_paths: Vec::new(),
            allow_workspace_read: true,
            allow_workspace_write: false,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SandboxConfig {
    #[serde(default = "default_sandbox_mode")]
    pub mode: String,
    #[serde(default)]
    pub docker_image: String,
    #[serde(default)]
    pub workspace: String,
    #[serde(default = "default_timeout")]
    pub timeout_secs: u64,
}

fn default_sandbox_mode() -> String {
    "process".to_string()
}

impl Default for SandboxConfig {
    fn default() -> Self {
        Self {
            mode: default_sandbox_mode(),
            docker_image: String::new(),
            workspace: String::new(),
            timeout_secs: default_timeout(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BackupConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_backup_interval")]
    pub interval_hours: u64,
    #[serde(default = "default_backup_keep")]
    pub keep: usize,
    #[serde(default)]
    pub directory: String,
}

fn default_backup_interval() -> u64 {
    24
}
fn default_backup_keep() -> usize {
    14
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            interval_hours: default_backup_interval(),
            keep: default_backup_keep(),
            directory: String::new(),
        }
    }
}

pub fn mask_secret(value: &str) -> String {
    if value.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= 8 {
        return "****".to_string();
    }
    format!(
        "{}{}...{}",
        chars[..4].iter().collect::<String>(),
        "*".repeat(4),
        chars[chars.len() - 4..].iter().collect::<String>()
    )
}

pub fn generate_local_key() -> String {
    let suffix: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(32)
        .map(char::from)
        .collect();
    format!("xm-local-{}", suffix.to_lowercase())
}

pub fn key_fingerprint(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    let hex = format!("{:x}", digest);
    hex[..16].to_string()
}

pub fn resolve_config_path(explicit: Option<&str>) -> PathBuf {
    if let Some(path) = explicit {
        return PathBuf::from(path);
    }
    if let Ok(path) = std::env::var("XM_GATEWAY_CONFIG") {
        if !path.trim().is_empty() {
            return PathBuf::from(path);
        }
    }
    if let Ok(root) = std::env::var("XM_DATA_ROOT") {
        return PathBuf::from(root)
            .join("设置")
            .join("网关")
            .join("网关.json");
    }
    let exe = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    exe.parent()
        .unwrap_or_else(|| Path::new("."))
        .join("配置")
        .join("网关.json")
}

pub fn load_or_create(path: &Path) -> Result<GatewayConfig> {
    if path.exists() {
        let raw = fs::read_to_string(path)
            .with_context(|| format!("读取网关配置失败: {}", path.display()))?;
        let mut cfg: GatewayConfig = serde_json::from_str(&raw)
            .with_context(|| format!("解析网关配置失败: {}", path.display()))?;
        normalize_config(&mut cfg);
        return Ok(cfg);
    }
    let mut cfg = GatewayConfig::default();
    cfg.providers = provider_presets();
    normalize_config(&mut cfg);
    save(path, &cfg)?;
    Ok(cfg)
}

pub fn normalize_config(cfg: &mut GatewayConfig) {
    if cfg.auth.keys.is_empty() {
        cfg.auth.keys.push(AuthKey {
            id: "local-owner".to_string(),
            key: generate_local_key(),
            tenant: "local".to_string(),
            scopes: vec!["chat".into(), "control".into(), "plugins".into()],
            enabled: true,
            daily_token_cap: 0,
            daily_request_cap: 0,
        });
    }
    for provider in &mut cfg.providers {
        provider.id = provider.id.trim().to_string();
        if provider.kind.is_empty() {
            provider.kind = "openai_compatible".to_string();
        }
        for model in &provider.models {
            let capability = provider.model_caps.entry(model.clone()).or_default();
            if capability.purpose.trim().is_empty() {
                capability.purpose = "通用".to_string();
            }
            if !capability.known {
                // 旧配置没有能力表时保持“未知但可用”，不要让升级瞬间清空所有候选。
                capability.tools = true;
                capability.vision = true;
                capability.stream = true;
            }
        }
        if provider.timeout_secs == 0 {
            provider.timeout_secs = default_timeout();
        }
        if provider.failure_threshold == 0 {
            provider.failure_threshold = default_threshold();
        }
        if provider.cooldown_secs == 0 {
            provider.cooldown_secs = default_cooldown();
        }
    }
    if cfg.router.max_attempts == 0 {
        cfg.router.max_attempts = default_max_attempts();
    }
    if cfg.router.cascade.mode.trim().is_empty() {
        cfg.router.cascade.mode = default_cascade_mode();
    }
    if cfg.router.cascade.mode != "off" && cfg.router.cascade.mode != "preflight" {
        cfg.router.cascade.mode = "off".to_string();
    }
    if cfg.router.cascade.quality_threshold <= 0.0 || cfg.router.cascade.quality_threshold > 1.0 {
        cfg.router.cascade.quality_threshold = default_quality_threshold();
    }
    if cfg.router.cascade.max_escalation == 0 {
        cfg.router.cascade.max_escalation = default_max_escalation();
    }
    if cfg.router.cascade.max_extra_latency_ms == 0 {
        cfg.router.cascade.max_extra_latency_ms = default_extra_latency();
    }
    if cfg.router.observation.retention_days == 0 {
        cfg.router.observation.retention_days = default_observation_days();
    }
    if cfg.cache.ttl_secs == 0 {
        cfg.cache.ttl_secs = default_cache_ttl();
    }
    if cfg.cache.max_entries == 0 {
        cfg.cache.max_entries = default_cache_entries();
    }
    cfg.server.host = cfg.server.host.trim().to_string();
    if cfg.server.host.is_empty() || cfg.server.local_only {
        cfg.server.host = default_host();
    }
}

pub fn is_loopback_host(host: &str) -> bool {
    matches!(
        host.trim().to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1"
    )
}

pub fn save(path: &Path, cfg: &GatewayConfig) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let raw = serde_json::to_string_pretty(cfg)?;
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, raw)?;
    fs::rename(&temporary, path)?;
    Ok(())
}

pub fn control_key(cfg: &GatewayConfig) -> Option<String> {
    cfg.auth
        .keys
        .iter()
        .find(|k| k.enabled && (k.scopes.is_empty() || k.scopes.iter().any(|s| s == "control")))
        .map(|k| k.key.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_only_forces_loopback() {
        let mut cfg = GatewayConfig::default();
        cfg.server.local_only = true;
        cfg.server.host = "0.0.0.0".to_string();
        normalize_config(&mut cfg);
        assert_eq!(cfg.server.host, "127.0.0.1");
    }

    #[test]
    fn legacy_semantic_flag_is_read_as_smart_classify() {
        let cfg: GatewayConfig = serde_json::from_str(r#"{"router":{"semantic":false}}"#).unwrap();
        assert!(!cfg.router.smart_classify);
    }

    #[test]
    fn cache_defaults_are_off_and_bounded() {
        let cfg = GatewayConfig::default();
        assert!(!cfg.cache.enabled);
        assert_eq!(cfg.cache.ttl_secs, 900);
        assert_eq!(cfg.cache.max_entries, 200);
        assert_eq!(cfg.server.requests_per_minute, 0);
    }
}

pub fn provider_presets() -> Vec<ProviderConfig> {
    let preset = |id: &str, kind: &str, base: &str, models: &[&str]| ProviderConfig {
        id: id.to_string(),
        kind: kind.to_string(),
        base_url: base.to_string(),
        api_key: String::new(),
        models: models.iter().map(|m| m.to_string()).collect(),
        model_caps: HashMap::new(),
        priority: default_priority(),
        enabled: false,
        accounts: Vec::new(),
        headers: HashMap::new(),
        timeout_secs: default_timeout(),
        failure_threshold: default_threshold(),
        cooldown_secs: default_cooldown(),
        max_retries: 0,
        notes: "内置预设，填入密钥并启用后生效".to_string(),
    };
    vec![
        preset(
            "openai",
            "openai_compatible",
            "https://api.openai.com/v1",
            &["gpt-4o", "gpt-4.1", "gpt-5"],
        ),
        preset(
            "anthropic",
            "anthropic",
            "https://api.anthropic.com",
            &["claude-sonnet-4-5", "claude-opus-4-1"],
        ),
        preset(
            "google",
            "gemini",
            "https://generativelanguage.googleapis.com",
            &["gemini-2.5-pro", "gemini-2.5-flash"],
        ),
        preset(
            "deepseek",
            "openai_compatible",
            "https://api.deepseek.com/v1",
            &["deepseek-chat", "deepseek-reasoner"],
        ),
        preset(
            "ollama",
            "ollama",
            "http://127.0.0.1:11434/v1",
            &["qwen2.5:7b", "llama3.2:3b"],
        ),
        preset(
            "vllm",
            "openai_compatible",
            "http://127.0.0.1:8000/v1",
            &["local-model"],
        ),
        preset(
            "qwen",
            "openai_compatible",
            "https://dashscope.aliyuncs.com/compatible-mode/v1",
            &["qwen-plus", "qwen-max"],
        ),
        preset(
            "zhipu",
            "openai_compatible",
            "https://open.bigmodel.cn/api/paas/v4",
            &["glm-4.5", "glm-4-flash"],
        ),
        preset(
            "siliconflow",
            "openai_compatible",
            "https://api.siliconflow.cn/v1",
            &["Qwen/Qwen3-8B", "deepseek-ai/DeepSeek-V3"],
        ),
        preset(
            "volcengine",
            "openai_compatible",
            "https://ark.cn-beijing.volces.com/api/v3",
            &["doubao-seed-1.6"],
        ),
        preset(
            "qianfan",
            "openai_compatible",
            "https://qianfan.baidubce.com/v2",
            &["ernie-4.0-turbo-8k"],
        ),
        preset(
            "qiniu",
            "openai_compatible",
            "https://api.qnaigc.com/v1",
            &["qiniu/conatus-free"],
        ),
        preset(
            "openrouter",
            "openai_compatible",
            "https://openrouter.ai/api/v1",
            &["openrouter/auto"],
        ),
        preset(
            "lmstudio",
            "openai_compatible",
            "http://127.0.0.1:1234/v1",
            &["local-model"],
        ),
    ]
}
