use crate::config::{GatewayConfig, ModelCapability, ProviderConfig};
use crate::signals::{self, Signals};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Protocol {
    OpenAi,
    Anthropic,
    Gemini,
}

impl Protocol {
    pub fn as_str(self) -> &'static str {
        match self {
            Protocol::OpenAi => "openai",
            Protocol::Anthropic => "anthropic",
            Protocol::Gemini => "gemini",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Target {
    pub provider: ProviderConfig,
    pub model: String,
    pub upstream_model: String,
    pub capabilities: ModelCapability,
}

#[derive(Clone, Debug)]
pub struct Prepared {
    pub provider_id: String,
    pub provider_kind: String,
    pub account_id: String,
    pub account_key: String,
    pub upstream_model: String,
    pub url: String,
    pub body: Value,
    pub upstream_protocol: Protocol,
    pub provider: ProviderConfig,
}

pub fn is_auto(model: &str, cfg: &GatewayConfig) -> bool {
    let trimmed = model.trim();
    cfg.router.auto_models.iter().any(|m| m == trimmed) || trimmed.is_empty()
}

#[cfg(test)]
pub fn resolve_targets(
    cfg: &GatewayConfig,
    requested_model: &str,
    body: &Value,
    skill: Option<&str>,
) -> Vec<String> {
    let signals = signals::extract_signals(body, 0, "auto", false);
    resolve_targets_with_signals(cfg, requested_model, &signals, skill)
}

pub fn resolve_targets_with_signals(
    cfg: &GatewayConfig,
    requested_model: &str,
    signals: &Signals,
    skill: Option<&str>,
) -> Vec<String> {
    let mut targets: Vec<String> = Vec::new();
    if let Some(skill) = skill.map(str::trim).filter(|value| !value.is_empty()) {
        if let Some(configured) = cfg.router.skill_routes.get(skill) {
            if !configured.is_empty() {
                return configured.clone();
            }
        }
    }
    if is_auto(requested_model, cfg) {
        let configured = if !cfg.router.enabled || !cfg.router.smart_classify {
            &cfg.router.default_targets
        } else {
            match signals.intent.as_str() {
                "code" => &cfg.router.code_targets,
                "reasoning" => &cfg.router.reasoning_targets,
                "creative" if !cfg.router.creative_targets.is_empty() => {
                    &cfg.router.creative_targets
                }
                "simple" => &cfg.router.simple_targets,
                _ => &cfg.router.default_targets,
            }
        };
        targets.extend(configured.iter().cloned());
        if targets.is_empty() {
            targets.extend(auto_fallback(cfg, signals));
        }
    } else if let Some(alias) = cfg.routes.get(requested_model) {
        targets.extend(alias.iter().cloned());
    } else {
        targets.push(requested_model.to_string());
    }
    if targets.is_empty() {
        targets.push(requested_model.to_string());
    }
    targets
}

fn auto_fallback(cfg: &GatewayConfig, signals: &Signals) -> Vec<String> {
    let mut enabled: Vec<&ProviderConfig> = cfg.providers.iter().filter(|p| p.enabled).collect();
    enabled.sort_by_key(|p| p.priority);
    let mut targets = Vec::new();
    for provider in enabled {
        for model in &provider.models {
            let capability = capabilities_for(provider, model);
            if capability.known && !purpose_allows_chat(&capability.purpose) {
                continue;
            }
            if !capability.known || capability_allows(&capability, signals) {
                targets.push(format!("{}/{}", provider.id, model));
            }
        }
    }
    targets
}

fn capabilities_for(provider: &ProviderConfig, upstream_model: &str) -> ModelCapability {
    provider
        .model_caps
        .get(upstream_model)
        .cloned()
        .unwrap_or_default()
}

fn purpose_allows_chat(purpose: &str) -> bool {
    let purpose = purpose.trim();
    purpose.is_empty() || purpose == "通用" || purpose == "视觉"
}

fn capability_allows(capability: &ModelCapability, signals: &Signals) -> bool {
    if !capability.known {
        return true;
    }
    if !purpose_allows_chat(&capability.purpose) {
        return false;
    }
    if signals.requirements.tools && !capability.tools {
        return false;
    }
    if signals.requirements.vision && !capability.vision {
        return false;
    }
    if signals.requirements.stream && !capability.stream {
        return false;
    }
    if signals.requirements.json && !capability.json {
        return false;
    }
    if capability.context_input > 0
        && signals
            .context_length
            .saturating_add(signals.max_output_tokens)
            > capability.context_input
    {
        return false;
    }
    true
}

fn provider_for_target<'a>(
    cfg: &'a GatewayConfig,
    target: &str,
) -> Option<(&'a ProviderConfig, String)> {
    if let Some((prefix, rest)) = target.split_once('/') {
        if let Some(provider) = cfg.providers.iter().find(|p| p.enabled && p.id == prefix) {
            let upstream = if rest.is_empty() {
                provider.models.first().cloned().unwrap_or_default()
            } else {
                rest.to_string()
            };
            return Some((provider, upstream));
        }
    }
    for provider in cfg.providers.iter().filter(|p| p.enabled) {
        if provider.models.iter().any(|m| m == target) || provider.models.is_empty() {
            return Some((provider, target.to_string()));
        }
    }
    None
}

pub fn target_for_label(cfg: &GatewayConfig, label: &str) -> Option<Target> {
    let (provider, upstream) = provider_for_target(cfg, label)?;
    let capability = capabilities_for(provider, &upstream);
    Some(Target {
        provider: provider.clone(),
        model: if label.contains('/') {
            label.to_string()
        } else {
            format!("{}/{}", provider.id, upstream)
        },
        upstream_model: upstream,
        capabilities: capability,
    })
}

#[cfg(test)]
pub fn candidates(
    cfg: &GatewayConfig,
    requested_model: &str,
    body: &Value,
    skill: Option<&str>,
) -> Vec<Target> {
    let signals = signals::extract_signals(body, 0, "auto", false);
    candidates_with_signals(cfg, requested_model, &signals, skill)
}

pub fn candidates_with_signals(
    cfg: &GatewayConfig,
    requested_model: &str,
    signals: &Signals,
    skill: Option<&str>,
) -> Vec<Target> {
    let explicit = !is_auto(requested_model, cfg)
        && !cfg.routes.contains_key(requested_model)
        && skill.is_none();
    let mut targets = Vec::new();
    for name in resolve_targets_with_signals(cfg, requested_model, signals, skill) {
        if let Some((provider, upstream)) = provider_for_target(cfg, &name) {
            let capability = capabilities_for(provider, &upstream);
            // 用户显式指定的模型优先于能力过滤；自动/技能路由才做兼容性筛选。
            if !explicit && !capability_allows(&capability, signals) {
                continue;
            }
            let model = if name.contains('/') {
                name.clone()
            } else {
                format!("{}/{}", provider.id, upstream)
            };
            targets.push(Target {
                provider: provider.clone(),
                model,
                upstream_model: upstream,
                capabilities: capability,
            });
        }
    }
    if targets.is_empty() {
        let mut enabled: Vec<ProviderConfig> = cfg
            .providers
            .iter()
            .filter(|p| p.enabled)
            .cloned()
            .collect();
        enabled.sort_by_key(|p| p.priority);
        for provider in enabled {
            if let Some(model) = provider.models.first().cloned() {
                let capability = capabilities_for(&provider, &model);
                if !explicit && !capability_allows(&capability, signals) {
                    continue;
                }
                if !explicit && capability.known && !purpose_allows_chat(&capability.purpose) {
                    continue;
                }
                targets.push(Target {
                    model: format!("{}/{}", provider.id, model),
                    provider,
                    upstream_model: model,
                    capabilities: capability,
                });
            }
        }
    }
    // 分类目标和别名路由必须按配置顺序尝试：第一项是主目标，后续项是故障回退。
    // 不能再按 Provider 优先级重排，否则低优先级的主目标会被高优先级回退项顶掉。
    targets
}

/// 按账户权重生成槽位，再用请求级游标做加权轮询。
/// 权重只影响首轮分布；失败重试仍会按槽位继续轮换。
pub fn account_for(provider: &ProviderConfig, attempt: usize, cursor: usize) -> (String, String) {
    let accounts = provider.effective_accounts();
    if accounts.is_empty() {
        return ("none".to_string(), String::new());
    }
    let slots: usize = accounts
        .iter()
        .map(|account| account.weight.max(1) as usize)
        .sum::<usize>()
        .max(1);
    let slot = cursor.wrapping_add(attempt) % slots;
    let mut seen = 0usize;
    for account in &accounts {
        let weight = account.weight.max(1) as usize;
        if slot < seen + weight {
            return (account.id.clone(), account.api_key.clone());
        }
        seen += weight;
    }
    let last = accounts.last().expect("accounts is not empty");
    (last.id.clone(), last.api_key.clone())
}

pub fn request_cache_key(model: &str, body: &Value, skill: Option<&str>) -> Option<String> {
    let mut normalized = body.clone();
    let object = normalized.as_object_mut()?;
    object.remove("stream");
    object.remove("stream_options");
    let canonical = serde_json::to_string(&normalized).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(model.trim().as_bytes());
    hasher.update(b"\n");
    hasher.update(skill.unwrap_or("").as_bytes());
    hasher.update(b"\n");
    hasher.update(canonical.as_bytes());
    Some(format!("{:x}", hasher.finalize()))
}

fn base(provider: &ProviderConfig) -> String {
    provider.base_url.trim_end_matches('/').to_string()
}

pub fn endpoint(
    provider: &ProviderConfig,
    upstream_model: &str,
    stream: bool,
    protocol: Protocol,
) -> String {
    let base_url = base(provider);
    let model = urlencoding::encode(upstream_model);
    match provider.kind.as_str() {
        "anthropic" => {
            if base_url.ends_with("/messages") {
                base_url
            } else if base_url.ends_with("/v1") {
                format!("{}/messages", base_url)
            } else {
                format!("{}/v1/messages", base_url)
            }
        }
        "gemini" => {
            let action = if stream {
                "streamGenerateContent?alt=sse"
            } else {
                "generateContent"
            };
            if base_url.contains("/v1beta/models/") {
                format!("{}{}", base_url, action)
            } else {
                format!("{}/v1beta/models/{}:{}", base_url, model, action)
            }
        }
        _ => match protocol {
            Protocol::OpenAi => {
                if base_url.ends_with("/chat/completions") {
                    base_url
                } else {
                    format!("{}/chat/completions", base_url)
                }
            }
            Protocol::Anthropic => {
                if base_url.ends_with("/messages") {
                    base_url
                } else {
                    format!("{}/v1/messages", base_url)
                }
            }
            Protocol::Gemini => {
                let action = if stream {
                    "streamGenerateContent?alt=sse"
                } else {
                    "generateContent"
                };
                format!("{}/v1beta/models/{}:{}", base_url, model, action)
            }
        },
    }
}

pub fn upstream_protocol(provider: &ProviderConfig) -> Protocol {
    match provider.kind.as_str() {
        "anthropic" => Protocol::Anthropic,
        "gemini" => Protocol::Gemini,
        _ => Protocol::OpenAi,
    }
}

pub fn prepare(
    provider: &ProviderConfig,
    account_id: String,
    account_key: String,
    upstream_model: &str,
    front_protocol: Protocol,
    body: Value,
    stream: bool,
    _attempt: usize,
) -> Prepared {
    let up_protocol = upstream_protocol(provider);
    let transformed = if front_protocol == up_protocol {
        let mut out = body.clone();
        if let Some(obj) = out.as_object_mut() {
            obj.insert("model".into(), json!(upstream_model));
            if stream {
                obj.insert("stream".into(), json!(true));
            }
        }
        out
    } else {
        match up_protocol {
            Protocol::OpenAi => to_openai_request(&body, upstream_model, front_protocol, stream),
            Protocol::Anthropic => {
                to_anthropic_request(&body, upstream_model, front_protocol, stream)
            }
            Protocol::Gemini => to_gemini_request(&body, upstream_model, front_protocol),
        }
    };
    let mut prepared = Prepared {
        provider_id: provider.id.clone(),
        provider_kind: provider.kind.clone(),
        account_id,
        account_key,
        upstream_model: upstream_model.to_string(),
        url: endpoint(provider, upstream_model, stream, up_protocol),
        body: transformed,
        upstream_protocol: up_protocol,
        provider: provider.clone(),
    };
    if up_protocol == Protocol::Gemini {
        prepared.body = sanitize_gemini_body(prepared.body);
    }
    prepared
}

fn message_text(message: &Value) -> String {
    let content = message.get("content").cloned().unwrap_or(Value::Null);
    match content {
        Value::String(s) => s,
        Value::Array(items) => items
            .iter()
            .filter_map(|item| {
                item.get("text")
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
            })
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// OpenAI 的 `tools` 结构统一转成 Anthropic 的 `name/description/input_schema`。
fn openai_tool_defs(body: &Value) -> Vec<Value> {
    body.get("tools")
        .and_then(|v| v.as_array())
        .map(|tools| {
            tools
                .iter()
                .filter_map(|tool| {
                    let function = tool.get("function").unwrap_or(tool);
                    let name = function.get("name").and_then(|v| v.as_str())?;
                    Some(json!({
                        "name": name,
                        "description": function.get("description").cloned().unwrap_or(Value::Null),
                        "input_schema": function.get("parameters").cloned().unwrap_or(json!({"type":"object","properties":{}}))
                    }))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn anthropic_tool_defs(body: &Value) -> Vec<Value> {
    body.get("tools")
        .and_then(|v| v.as_array())
        .map(|tools| {
            tools
                .iter()
                .filter_map(|tool| {
                    let name = tool.get("name").and_then(|v| v.as_str())?;
                    Some(json!({
                        "type": "function",
                        "function": {
                            "name": name,
                            "description": tool.get("description").cloned().unwrap_or(Value::Null),
                            "parameters": tool.get("input_schema").cloned().unwrap_or(json!({"type":"object","properties":{}}))
                        }
                    }))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn gemini_tool_defs(body: &Value) -> Vec<Value> {
    body.get("tools")
        .and_then(|v| v.as_array())
        .map(|tools| {
            let mut declarations = Vec::new();
            for tool in tools {
                if let Some(list) = tool.get("functionDeclarations").and_then(|v| v.as_array()) {
                    declarations.extend(list.iter().cloned());
                } else if let Some(name) = tool.get("name").and_then(|v| v.as_str()) {
                    declarations.push(json!({
                        "name": name,
                        "description": tool.get("description").cloned().unwrap_or(Value::Null),
                        "parameters": tool.get("parameters").cloned().unwrap_or(json!({"type":"object","properties":{}}))
                    }));
                }
            }
            declarations
        })
        .unwrap_or_default()
}

fn parse_arguments(raw: &str) -> Value {
    serde_json::from_str::<Value>(raw)
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

fn text_blocks(value: &Value) -> Vec<Value> {
    match value.get("content") {
        Some(Value::String(text)) if !text.is_empty() => {
            vec![json!({"type": "text", "text": text})]
        }
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|item| {
                let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("text");
                if kind != "text" {
                    return None;
                }
                item.get("text")
                    .and_then(|v| v.as_str())
                    .map(|text| json!({"type": "text", "text": text}))
            })
            .collect(),
        _ => Vec::new(),
    }
}

fn split_data_uri(url: &str) -> Option<(String, String)> {
    let (header, data) = url.strip_prefix("data:")?.split_once(',')?;
    let mime = header
        .split(';')
        .next()
        .unwrap_or("application/octet-stream");
    Some((mime.to_string(), data.to_string()))
}

fn data_uri(mime: &str, data: &str) -> String {
    format!("data:{mime};base64,{data}")
}

/// OpenAI 消息内容（文本/图片/音频）转 Anthropic content blocks。
fn openai_content_blocks(message: &Value) -> Vec<Value> {
    let mut blocks = Vec::new();
    match message.get("content") {
        Some(Value::String(text)) if !text.is_empty() => {
            blocks.push(json!({"type": "text", "text": text}));
        }
        Some(Value::Array(items)) => {
            for item in items {
                let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("text");
                match kind {
                    "text" | "input_text" => {
                        if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                            if !text.is_empty() {
                                blocks.push(json!({"type": "text", "text": text}));
                            }
                        }
                    }
                    "image_url" => {
                        let url = item
                            .pointer("/image_url/url")
                            .and_then(|v| v.as_str())
                            .or_else(|| item.get("image_url").and_then(|v| v.as_str()))
                            .unwrap_or("");
                        if let Some((mime, data)) = split_data_uri(url) {
                            blocks.push(json!({
                                "type": "image",
                                "source": {"type": "base64", "media_type": mime, "data": data}
                            }));
                        } else if !url.is_empty() {
                            blocks.push(json!({
                                "type": "image",
                                "source": {"type": "url", "url": url}
                            }));
                        }
                    }
                    "input_audio" => {
                        // Anthropic 原生不支持音频输入，保留占位文本避免整轮丢失。
                        blocks.push(json!({
                            "type": "text",
                            "text": "[音频输入：当前 Anthropic 协议不支持音频，已跳过]"
                        }));
                    }
                    _ => {}
                }
            }
        }
        _ => {}
    }
    blocks
}

/// OpenAI 消息内容转 Gemini parts，图片与音频走 inlineData/fileData。
fn openai_gemini_parts(message: &Value) -> Vec<Value> {
    let mut parts = Vec::new();
    match message.get("content") {
        Some(Value::String(text)) if !text.is_empty() => {
            parts.push(json!({"text": text}));
        }
        Some(Value::Array(items)) => {
            for item in items {
                let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("text");
                match kind {
                    "text" | "input_text" => {
                        if let Some(text) = item.get("text").and_then(|v| v.as_str()) {
                            if !text.is_empty() {
                                parts.push(json!({"text": text}));
                            }
                        }
                    }
                    "image_url" => {
                        let url = item
                            .pointer("/image_url/url")
                            .and_then(|v| v.as_str())
                            .or_else(|| item.get("image_url").and_then(|v| v.as_str()))
                            .unwrap_or("");
                        if let Some((mime, data)) = split_data_uri(url) {
                            parts.push(json!({
                                "inlineData": {"mimeType": mime, "data": data}
                            }));
                        } else if !url.is_empty() {
                            parts.push(json!({
                                "fileData": {"mimeType": "image/*", "fileUri": url}
                            }));
                        }
                    }
                    "input_audio" => {
                        let data = item
                            .pointer("/input_audio/data")
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        if !data.is_empty() {
                            let format = item
                                .pointer("/input_audio/format")
                                .and_then(|v| v.as_str())
                                .unwrap_or("wav");
                            parts.push(json!({
                                "inlineData": {
                                    "mimeType": format!("audio/{format}"),
                                    "data": data
                                }
                            }));
                        }
                    }
                    _ => {}
                }
            }
        }
        _ => {}
    }
    parts
}

/// Anthropic image block 转 OpenAI content part。
fn anthropic_image_part(block: &Value) -> Option<Value> {
    let source = block.get("source")?;
    match source.get("type").and_then(|v| v.as_str()) {
        Some("base64") => {
            let mime = source
                .get("media_type")
                .and_then(|v| v.as_str())
                .unwrap_or("image/png");
            let data = source.get("data").and_then(|v| v.as_str())?;
            Some(json!({"type": "image_url", "image_url": {"url": data_uri(mime, data)}}))
        }
        Some("url") => source
            .get("url")
            .and_then(|v| v.as_str())
            .map(|url| json!({"type": "image_url", "image_url": {"url": url}})),
        _ => None,
    }
}

/// Gemini part（inlineData/fileData）转 OpenAI content part。
fn gemini_media_part(part: &Value) -> Option<Value> {
    if let Some(inline) = part.get("inlineData").or_else(|| part.get("inline_data")) {
        let mime = inline
            .get("mimeType")
            .or_else(|| inline.get("mime_type"))
            .and_then(|v| v.as_str())
            .unwrap_or("image/png");
        let data = inline.get("data").and_then(|v| v.as_str())?;
        if mime.starts_with("audio/") {
            return Some(json!({"type": "text", "text": "[音频输入：已保留在 Gemini 协议内]"}));
        }
        return Some(json!({"type": "image_url", "image_url": {"url": data_uri(mime, data)}}));
    }
    if let Some(file) = part.get("fileData").or_else(|| part.get("file_data")) {
        let uri = file
            .get("fileUri")
            .or_else(|| file.get("file_uri"))
            .and_then(|v| v.as_str())?;
        return Some(json!({"type": "image_url", "image_url": {"url": uri}}));
    }
    None
}

fn openai_tool_calls(value: &Value) -> Vec<Value> {
    value
        .get("tool_calls")
        .and_then(|v| v.as_array())
        .map(|calls| {
            calls
                .iter()
                .filter_map(|call| {
                    let function = call.get("function")?;
                    let name = function.get("name").and_then(|v| v.as_str())?;
                    let args = function
                        .get("arguments")
                        .and_then(|v| v.as_str())
                        .map(parse_arguments)
                        .unwrap_or_else(|| function.get("arguments").cloned().unwrap_or(json!({})));
                    Some(json!({
                        "id": call.get("id").and_then(|v| v.as_str()).unwrap_or("call_xiaom"),
                        "name": name,
                        "input": args
                    }))
                })
                .collect()
        })
        .unwrap_or_default()
}

#[allow(dead_code)]
fn anthropic_tool_uses(value: &Value) -> Vec<Value> {
    value
        .get("content")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter(|item| item.get("type").and_then(|v| v.as_str()) == Some("tool_use"))
                .map(|item| {
                    json!({
                        "id": item.get("id").cloned().unwrap_or_else(|| json!(format!("call_xiaom_{}", Uuid::new_v4().simple()))),
                        "function": {
                            "name": item.get("name").cloned().unwrap_or(json!("tool")),
                            "arguments": item.get("input").cloned().unwrap_or(json!({})).to_string()
                        }
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

#[allow(dead_code)]
fn gemini_function_calls(value: &Value) -> Vec<Value> {
    value
        .pointer("/candidates/0/content/parts")
        .and_then(|v| v.as_array())
        .map(|parts| {
            parts
                .iter()
                .filter_map(|part| part.get("functionCall"))
                .map(|call| {
                    json!({
                        "id": format!("call_xiaom_{}", Uuid::new_v4().simple()),
                        "function": {
                            "name": call.get("name").cloned().unwrap_or(json!("tool")),
                            "arguments": call.get("args").cloned().unwrap_or(json!({})).to_string()
                        }
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

#[allow(dead_code)]
fn flatten_prompt(body: &Value) -> (Option<String>, String) {
    let mut system = None;
    let mut lines = Vec::new();
    if let Some(s) = body.get("system").and_then(|v| v.as_str()) {
        if !s.is_empty() {
            system = Some(s.to_string());
        }
    }
    if let Some(messages) = body.get("messages").and_then(|v| v.as_array()) {
        for message in messages {
            let role = message
                .get("role")
                .and_then(|v| v.as_str())
                .unwrap_or("user");
            if role == "system" {
                let text = message_text(message);
                if !text.is_empty() {
                    system = Some(match system {
                        Some(prev) => format!("{}\n{}", prev, text),
                        None => text,
                    });
                }
                continue;
            }
            lines.push(format!("{}: {}", role, message_text(message)));
        }
    }
    (system, lines.join("\n"))
}

fn to_openai_request(body: &Value, model: &str, from: Protocol, stream: bool) -> Value {
    match from {
        Protocol::OpenAi => {
            let mut out = body.clone();
            if let Some(obj) = out.as_object_mut() {
                obj.insert("model".into(), json!(model));
            }
            out
        }
        Protocol::Anthropic => {
            let mut messages = Vec::new();
            let mut system_parts = Vec::new();
            if let Some(system) = body.get("system").and_then(|v| v.as_str()) {
                system_parts.push(system.to_string());
            }
            if let Some(items) = body.get("messages").and_then(|v| v.as_array()) {
                for message in items {
                    let role = message
                        .get("role")
                        .and_then(|v| v.as_str())
                        .unwrap_or("user");
                    let mut text = String::new();
                    let mut image_parts: Vec<Value> = Vec::new();
                    let mut tool_calls = Vec::new();
                    let mut tool_results = Vec::new();
                    if let Some(blocks) = message.get("content").and_then(|v| v.as_array()) {
                        for block in blocks {
                            match block.get("type").and_then(|v| v.as_str()) {
                                Some("text") => {
                                    if let Some(part) = block.get("text").and_then(|v| v.as_str()) {
                                        text.push_str(part);
                                    }
                                }
                                Some("image") => {
                                    if let Some(part) = anthropic_image_part(block) {
                                        image_parts.push(part);
                                    }
                                }
                                Some("tool_use") => {
                                    tool_calls.push(json!({
                                        "id": block.get("id").cloned().unwrap_or_else(|| json!(format!("call_xiaom_{}", Uuid::new_v4().simple()))),
                                        "type": "function",
                                        "function": {
                                            "name": block.get("name").cloned().unwrap_or(json!("tool")),
                                            "arguments": block.get("input").cloned().unwrap_or(json!({})).to_string()
                                        }
                                    }));
                                }
                                Some("tool_result") => {
                                    let content = block
                                        .get("content")
                                        .map(|value| match value {
                                            Value::String(s) => s.clone(),
                                            Value::Array(items) => items
                                                .iter()
                                                .filter_map(|item| {
                                                    item.get("text").and_then(|v| v.as_str())
                                                })
                                                .collect::<Vec<_>>()
                                                .join("\n"),
                                            _ => String::new(),
                                        })
                                        .unwrap_or_default();
                                    tool_results.push(json!({
                                        "role": "tool",
                                        "tool_call_id": block.get("tool_use_id").cloned().unwrap_or(json!("call_xiaom")),
                                        "content": content
                                    }));
                                }
                                _ => {}
                            }
                        }
                    } else if let Some(part) = message.get("content").and_then(|v| v.as_str()) {
                        text.push_str(part);
                    }
                    for result in tool_results {
                        messages.push(result);
                    }
                    if !text.is_empty() || !tool_calls.is_empty() || !image_parts.is_empty() {
                        let content_value = if image_parts.is_empty() {
                            json!(text)
                        } else {
                            let mut parts = Vec::new();
                            if !text.is_empty() {
                                parts.push(json!({"type": "text", "text": text}));
                            }
                            parts.extend(image_parts);
                            json!(parts)
                        };
                        let mut assistant = json!({
                            "role": if role == "assistant" { "assistant" } else { "user" },
                            "content": content_value
                        });
                        if !tool_calls.is_empty() {
                            assistant
                                .as_object_mut()
                                .unwrap()
                                .insert("tool_calls".into(), json!(tool_calls));
                        }
                        messages.push(assistant);
                    }
                }
            }
            let mut out = json!({
                "model": model,
                "messages": messages,
                "stream": stream
            });
            if !system_parts.is_empty() {
                out.as_object_mut()
                    .unwrap()
                    .insert("system".into(), json!(system_parts.join("\n")));
            }
            if let Some(max) = body.get("max_tokens") {
                out.as_object_mut()
                    .unwrap()
                    .insert("max_tokens".into(), max.clone());
            }
            let tools = anthropic_tool_defs(body);
            if !tools.is_empty() {
                out.as_object_mut()
                    .unwrap()
                    .insert("tools".into(), json!(tools));
            }
            for key in ["temperature", "top_p"] {
                if let Some(value) = body.get(key) {
                    out.as_object_mut()
                        .unwrap()
                        .insert(key.into(), value.clone());
                }
            }
            out
        }
        Protocol::Gemini => {
            let mut system = None;
            let mut messages = Vec::new();
            let mut tool_names: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();
            if let Some(inst) = body
                .pointer("/systemInstruction/parts/0/text")
                .and_then(|v| v.as_str())
            {
                system = Some(inst.to_string());
            }
            if let Some(contents) = body.get("contents").and_then(|v| v.as_array()) {
                for content in contents {
                    let role = content
                        .get("role")
                        .and_then(|v| v.as_str())
                        .unwrap_or("user");
                    let mut text = String::new();
                    let mut image_parts: Vec<Value> = Vec::new();
                    let mut tool_calls = Vec::new();
                    let mut tool_results = Vec::new();
                    if let Some(parts) = content.get("parts").and_then(|v| v.as_array()) {
                        for part in parts {
                            if let Some(value) = part.get("text").and_then(|v| v.as_str()) {
                                text.push_str(value);
                            }
                            if let Some(media) = gemini_media_part(part) {
                                image_parts.push(media);
                            }
                            if let Some(call) = part.get("functionCall") {
                                let id = format!("call_xiaom_{}", Uuid::new_v4().simple());
                                let name =
                                    call.get("name").and_then(|v| v.as_str()).unwrap_or("tool");
                                tool_names.insert(id.clone(), name.to_string());
                                tool_calls.push(json!({
                                    "id": id,
                                    "type": "function",
                                    "function": {
                                        "name": name,
                                        "arguments": call.get("args").cloned().unwrap_or(json!({})).to_string()
                                    }
                                }));
                            }
                            if let Some(response) = part.get("functionResponse") {
                                let name = response
                                    .get("name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("tool");
                                let payload =
                                    response.get("response").cloned().unwrap_or(json!({}));
                                let result_text = payload
                                    .get("result")
                                    .map(|v| match v {
                                        Value::String(s) => s.clone(),
                                        _ => v.to_string(),
                                    })
                                    .unwrap_or_else(|| payload.to_string());
                                let call_id = tool_names
                                    .iter()
                                    .find(|(_, mapped)| mapped.as_str() == name)
                                    .map(|(id, _)| id.clone())
                                    .unwrap_or_else(|| {
                                        format!("call_xiaom_{}", Uuid::new_v4().simple())
                                    });
                                tool_results.push(json!({
                                    "role": "tool",
                                    "tool_call_id": call_id,
                                    "content": result_text
                                }));
                            }
                        }
                    }
                    let has_media = !image_parts.is_empty();
                    let content_value = if image_parts.is_empty() {
                        json!(text)
                    } else {
                        let mut out_parts = Vec::new();
                        if !text.is_empty() {
                            out_parts.push(json!({"type": "text", "text": text}));
                        }
                        out_parts.extend(image_parts);
                        json!(out_parts)
                    };
                    if role == "model" {
                        let mut assistant = json!({"role": "assistant", "content": content_value});
                        if !tool_calls.is_empty() {
                            assistant
                                .as_object_mut()
                                .unwrap()
                                .insert("tool_calls".into(), json!(tool_calls));
                        }
                        messages.push(assistant);
                    } else {
                        for result in tool_results {
                            messages.push(result);
                        }
                        if !text.is_empty() || has_media {
                            messages.push(json!({"role": "user", "content": content_value}));
                        }
                    }
                }
            }
            if let Some(system) = system {
                messages.insert(0, json!({"role": "system", "content": system}));
            }
            let mut out = json!({
                "model": model,
                "messages": messages,
                "stream": stream
            });
            let tools = gemini_tool_defs(body);
            if !tools.is_empty() {
                out.as_object_mut().unwrap().insert("tools".into(), json!(
                    tools.into_iter().map(|tool| json!({
                        "type": "function",
                        "function": {
                            "name": tool.get("name").cloned().unwrap_or(json!("tool")),
                            "description": tool.get("description").cloned().unwrap_or(Value::Null),
                            "parameters": tool.get("parameters").cloned().unwrap_or(json!({"type":"object","properties":{}}))
                        }
                    })).collect::<Vec<_>>()
                ));
            }
            out
        }
    }
}

fn to_anthropic_request(body: &Value, model: &str, from: Protocol, stream: bool) -> Value {
    match from {
        Protocol::Anthropic => {
            let mut out = body.clone();
            if let Some(obj) = out.as_object_mut() {
                obj.insert("model".into(), json!(model));
                obj.insert("stream".into(), json!(stream));
            }
            out
        }
        Protocol::OpenAi => {
            let mut system_parts = Vec::new();
            let mut messages = Vec::new();
            let mut pending_tool_results: Vec<Value> = Vec::new();
            let mut tool_names: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();
            if let Some(items) = body.get("messages").and_then(|v| v.as_array()) {
                for message in items {
                    let role = message
                        .get("role")
                        .and_then(|v| v.as_str())
                        .unwrap_or("user");
                    if role == "system" {
                        system_parts.push(message_text(message));
                        continue;
                    }
                    if role == "tool" {
                        let call_id = message
                            .get("tool_call_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("call_xiaom");
                        pending_tool_results.push(json!({
                            "type": "tool_result",
                            "tool_use_id": call_id,
                            "content": message_text(message)
                        }));
                        continue;
                    }
                    if !pending_tool_results.is_empty() {
                        messages.push(json!({
                            "role": "user",
                            "content": std::mem::take(&mut pending_tool_results)
                        }));
                    }
                    if role == "assistant" {
                        let mut blocks = text_blocks(message);
                        for call in openai_tool_calls(message) {
                            let id = call["id"].as_str().unwrap_or("call_xiaom").to_string();
                            let name = call["function"]["name"]
                                .as_str()
                                .unwrap_or("tool")
                                .to_string();
                            tool_names.insert(id.clone(), name.clone());
                            blocks.push(json!({
                                "type": "tool_use",
                                "id": id,
                                "name": name,
                                "input": call["function"]["arguments"].clone()
                            }));
                        }
                        if !blocks.is_empty() {
                            messages.push(json!({"role": "assistant", "content": blocks}));
                        }
                    } else {
                        let blocks = openai_content_blocks(message);
                        if !blocks.is_empty() {
                            messages.push(json!({
                                "role": "user",
                                "content": blocks
                            }));
                        }
                    }
                }
            }
            if !pending_tool_results.is_empty() {
                messages.push(json!({"role": "user", "content": pending_tool_results}));
            }
            let _ = tool_names;
            let mut out = json!({
                "model": model,
                "max_tokens": body.get("max_tokens").or_else(|| body.get("max_completion_tokens")).cloned().unwrap_or(json!(4096)),
                "messages": messages,
                "stream": stream
            });
            if !system_parts.is_empty() {
                out.as_object_mut()
                    .unwrap()
                    .insert("system".into(), json!(system_parts.join("\n")));
            }
            let tools = openai_tool_defs(body);
            if !tools.is_empty() {
                out.as_object_mut()
                    .unwrap()
                    .insert("tools".into(), json!(tools));
            }
            if let Some(choice) = body.get("tool_choice") {
                let mapped = match choice {
                    Value::String(s) if s == "auto" => json!({"type":"auto"}),
                    Value::String(s) if s == "none" => json!({"type":"none"}),
                    Value::String(s) if s == "required" => json!({"type":"any"}),
                    Value::Object(obj) => {
                        if let Some(name) = obj
                            .get("function")
                            .and_then(|value| value.get("name"))
                            .and_then(|value| value.as_str())
                        {
                            json!({"type":"tool","name":name})
                        } else {
                            json!({"type":"auto"})
                        }
                    }
                    _ => json!({"type":"auto"}),
                };
                out.as_object_mut()
                    .unwrap()
                    .insert("tool_choice".into(), mapped);
            }
            for key in ["temperature", "top_p"] {
                if let Some(value) = body.get(key) {
                    out.as_object_mut()
                        .unwrap()
                        .insert(key.into(), value.clone());
                }
            }
            if let Some(stop) = body.get("stop") {
                let seq = match stop {
                    Value::String(s) => json!([s]),
                    Value::Array(_) => stop.clone(),
                    _ => Value::Null,
                };
                if !seq.is_null() {
                    out.as_object_mut()
                        .unwrap()
                        .insert("stop_sequences".into(), seq);
                }
            }
            out
        }
        Protocol::Gemini => to_anthropic_request(
            &to_openai_request(body, model, Protocol::Gemini, stream),
            model,
            Protocol::OpenAi,
            stream,
        ),
    }
}

fn to_gemini_request(body: &Value, model: &str, from: Protocol) -> Value {
    match from {
        Protocol::Anthropic => to_gemini_request(
            &to_openai_request(body, model, Protocol::Anthropic, false),
            model,
            Protocol::OpenAi,
        ),
        Protocol::Gemini => {
            let mut out = body.clone();
            out.as_object_mut()
                .unwrap()
                .insert("_xiaom_model".into(), json!(model));
            out
        }
        Protocol::OpenAi => {
            let mut system_parts = Vec::new();
            let mut contents = Vec::new();
            let mut tool_names: std::collections::HashMap<String, String> =
                std::collections::HashMap::new();
            if let Some(messages) = body.get("messages").and_then(|v| v.as_array()) {
                for message in messages {
                    let role = message
                        .get("role")
                        .and_then(|v| v.as_str())
                        .unwrap_or("user");
                    if role == "system" {
                        system_parts.push(message_text(message));
                        continue;
                    }
                    let mut parts: Vec<Value> = Vec::new();
                    if role == "tool" {
                        let call_id = message
                            .get("tool_call_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("call_xiaom");
                        let name = tool_names
                            .get(call_id)
                            .cloned()
                            .unwrap_or_else(|| "tool".to_string());
                        parts.push(json!({
                            "functionResponse": {
                                "name": name,
                                "response": {"result": message_text(message)}
                            }
                        }));
                        contents.push(json!({"role": "user", "parts": parts}));
                        continue;
                    }
                    parts.extend(openai_gemini_parts(message));
                    for call in openai_tool_calls(message) {
                        let id = call["id"].as_str().unwrap_or("call_xiaom").to_string();
                        let name = call["function"]["name"]
                            .as_str()
                            .unwrap_or("tool")
                            .to_string();
                        tool_names.insert(id, name.clone());
                        parts.push(json!({
                            "functionCall": {
                                "name": name,
                                "args": call["function"]["arguments"].clone()
                            }
                        }));
                    }
                    if !parts.is_empty() {
                        contents.push(json!({
                            "role": if role == "assistant" { "model" } else { "user" },
                            "parts": parts
                        }));
                    }
                }
            }
            let mut out = json!({
                "contents": contents,
                "generationConfig": {
                    "temperature": body.get("temperature").cloned().unwrap_or(json!(0.7)),
                    "maxOutputTokens": body.get("max_tokens").or_else(|| body.get("max_completion_tokens")).cloned().unwrap_or(json!(4096))
                }
            });
            if !system_parts.is_empty() {
                out.as_object_mut().unwrap().insert(
                    "systemInstruction".into(),
                    json!({"parts":[{"text":system_parts.join("\n")}]}),
                );
            }
            let tools = openai_tool_defs(body);
            if !tools.is_empty() {
                let declarations: Vec<Value> = tools
                    .iter()
                    .map(|tool| {
                        json!({
                            "name": tool.get("name").cloned().unwrap_or(json!("tool")),
                            "description": tool.get("description").cloned().unwrap_or(Value::Null),
                            "parameters": tool.get("input_schema").cloned().unwrap_or(json!({"type":"object","properties":{}}))
                        })
                    })
                    .collect();
                out.as_object_mut().unwrap().insert(
                    "tools".into(),
                    json!([{"functionDeclarations": declarations}]),
                );
            }
            out.as_object_mut()
                .unwrap()
                .insert("_xiaom_model".into(), json!(model));
            out
        }
    }
}

pub fn sanitize_gemini_body(mut body: Value) -> Value {
    if let Some(obj) = body.as_object_mut() {
        obj.remove("_xiaom_model");
    }
    body
}

pub fn extract_prompt_tokens(body: &Value) -> i64 {
    signals::estimate_prompt_tokens(body) as i64
}

/// 流式会话只留可审计的元信息，不落库任何提示词、附件或工具参数原文。
pub fn stream_request_summary(body: &Value) -> String {
    let message_count = body
        .get("messages")
        .and_then(|v| v.as_array())
        .or_else(|| body.get("contents").and_then(|v| v.as_array()))
        .map(|items| items.len())
        .unwrap_or(0);
    json!({
        "sanitized": true,
        "model": body.get("model").and_then(|v| v.as_str()).unwrap_or(""),
        "stream": body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false),
        "message_count": message_count,
        "prompt_tokens_estimate": extract_prompt_tokens(body),
    })
    .to_string()
}

pub fn openai_error(status: u16, message: &str, kind: &str) -> Value {
    json!({
        "error": {
            "message": message,
            "type": kind,
            "param": Value::Null,
            "code": status
        }
    })
}

pub fn anthropic_error(_status: u16, message: &str, kind: &str) -> Value {
    json!({
        "type": "error",
        "error": {"type": kind, "message": message}
    })
}

pub fn gemini_error(status: u16, message: &str, kind: &str) -> Value {
    json!({
        "error": {"code": status, "message": message, "status": kind}
    })
}

#[allow(dead_code)]
pub fn strip_model_prefix(model: &str) -> &str {
    model.split_once('/').map(|(_, m)| m).unwrap_or(model)
}

#[allow(dead_code)]
pub fn request_without_system(body: &Value) -> Map<String, Value> {
    body.as_object().cloned().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{GatewayConfig, ProviderAccount, ProviderConfig};

    #[test]
    fn stream_request_summary_keeps_only_metadata() {
        let body = json!({
            "model": "gpt-test",
            "stream": true,
            "messages": [
                {"role": "system", "content": "机密系统提示词"},
                {"role": "user", "content": "不要把这段原文写进库"}
            ]
        });
        let summary = stream_request_summary(&body);
        assert!(summary.contains("\"sanitized\":true"));
        assert!(summary.contains("\"message_count\":2"));
        assert!(!summary.contains("机密系统提示词"));
        assert!(!summary.contains("不要把这段原文写进库"));
    }

    fn provider_with_accounts() -> ProviderConfig {
        ProviderConfig {
            id: "demo".into(),
            kind: "openai_compatible".into(),
            base_url: "http://local".into(),
            api_key: String::new(),
            models: vec!["fast".into()],
            model_caps: Default::default(),
            priority: 10,
            enabled: true,
            accounts: vec![
                ProviderAccount {
                    id: "a".into(),
                    api_key: "ka".into(),
                    enabled: true,
                    weight: 3,
                    base_url: String::new(),
                },
                ProviderAccount {
                    id: "b".into(),
                    api_key: "kb".into(),
                    enabled: true,
                    weight: 1,
                    base_url: String::new(),
                },
            ],
            headers: Default::default(),
            timeout_secs: 120,
            failure_threshold: 3,
            cooldown_secs: 20,
            max_retries: 2,
            notes: String::new(),
        }
    }

    #[test]
    fn account_weight_creates_three_to_one_slots() {
        let provider = provider_with_accounts();
        assert_eq!(account_for(&provider, 0, 0).0, "a");
        assert_eq!(account_for(&provider, 0, 1).0, "a");
        assert_eq!(account_for(&provider, 0, 2).0, "a");
        assert_eq!(account_for(&provider, 0, 3).0, "b");
        assert_eq!(account_for(&provider, 0, 4).0, "a");
    }

    #[test]
    fn smart_classify_off_uses_default_targets_only() {
        let mut cfg = GatewayConfig::default();
        cfg.router.smart_classify = false;
        cfg.router.default_targets = vec!["demo/fast".into()];
        cfg.router.code_targets = vec!["demo/fast".into()];
        let body = json!({"messages":[{"role":"user","content":"帮我写一段 Rust 代码"}]});
        assert_eq!(
            resolve_targets(&cfg, "auto", &body, None),
            vec!["demo/fast"]
        );
    }

    #[test]
    fn smart_classify_on_can_choose_code_target() {
        let mut cfg = GatewayConfig::default();
        cfg.router.smart_classify = true;
        cfg.router.default_targets = vec!["demo/fast".into()];
        cfg.router.code_targets = vec!["demo/code".into()];
        let body = json!({"messages":[{"role":"user","content":"帮我写一段 Rust 代码"}]});
        assert_eq!(
            resolve_targets(&cfg, "auto", &body, None),
            vec!["demo/code"]
        );
    }

    #[test]
    fn category_target_order_survives_provider_priority() {
        let mut fallback = provider_with_accounts();
        fallback.id = "glm".into();
        fallback.models = vec!["glm-4.7".into()];
        fallback.priority = 1;

        let mut primary = provider_with_accounts();
        primary.id = "flash".into();
        primary.models = vec!["hy4-flash".into()];
        primary.priority = 99;

        let mut cfg = GatewayConfig::default();
        cfg.providers = vec![fallback, primary];
        cfg.router.smart_classify = true;
        cfg.router.default_targets = vec!["glm/glm-4.7".into()];
        cfg.router.simple_targets = vec!["flash/hy4-flash".into(), "glm/glm-4.7".into()];
        let body = json!({"messages":[{"role":"user","content":"你好"}]});
        let list = candidates(&cfg, "auto", &body, None);
        assert_eq!(list[0].provider.id, "flash");
        assert_eq!(list[1].provider.id, "glm");
    }

    #[test]
    fn cache_key_ignores_stream_but_keeps_prompt() {
        let body =
            json!({"model":"auto","messages":[{"role":"user","content":"你好"}],"stream":true});
        let a = request_cache_key("auto", &body, None).unwrap();
        let b = request_cache_key("auto", &body, None).unwrap();
        assert_eq!(a, b);
        let mut other = body.clone();
        other["messages"][0]["content"] = json!("再见");
        assert_ne!(a, request_cache_key("auto", &other, None).unwrap());
    }
}
