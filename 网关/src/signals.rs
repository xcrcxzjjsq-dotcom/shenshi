//! 统一路由信号层。
//!
//! 这里只做确定性、可回放的信号提取：
//! - 结构信号：上下文 token、工具、附件、会话轮次、最大输出
//! - 规则意图：规则分类先上线，结果直接参与路由
//! - 影子分类：只记录第二套判断，不改变线上选择
//!
//! 不引入额外模型依赖，避免网关首 token 被 Python/ML 运行时拖慢。

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const CLASSIFIER_VERSION: &str = "rules-v1";
pub const SHADOW_VERSION: &str = "linear-shadow-v0";

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Requirements {
    pub tools: bool,
    pub vision: bool,
    pub json: bool,
    pub stream: bool,
    pub min_context: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Policy {
    /// auto | explicit | skill
    pub route_mode: String,
    /// 仅表示允许做级联；是否真的执行还要看级联配置和请求形态。
    pub allow_cascade: bool,
    /// 仅表示允许在预算观察模式下给出降级建议；当前不硬拦。
    pub allow_downgrade: bool,
    pub budget_mode: String,
}

impl Default for Policy {
    fn default() -> Self {
        Self {
            route_mode: "auto".into(),
            allow_cascade: true,
            allow_downgrade: true,
            budget_mode: "observe".into(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Signals {
    pub intent: String,
    pub confidence: f32,
    pub classifier: String,
    pub intent_source: String,
    pub shadow_intent: String,
    pub shadow_confidence: f32,
    pub shadow_classifier: String,
    pub context_length: usize,
    pub max_output_tokens: usize,
    pub has_tools: bool,
    pub tool_count: usize,
    pub has_attachments: bool,
    pub session_turn: u32,
    pub estimated_complexity: u8,
    pub requirements: Requirements,
    pub policy: Policy,
}

/// 提取当前请求的确定性信号。
/// `route_mode` 由调用方判断：auto / explicit / skill。
pub fn extract_signals(
    body: &Value,
    session_turn: u32,
    route_mode: &str,
    allow_cascade: bool,
) -> Signals {
    let last_text = last_user_text(body);
    let all_text = collect_text(body, true);
    let context_length = estimate_tokens(&all_text);
    let max_output_tokens = max_output_tokens(body);
    let tool_count = tool_count(body);
    let has_tools = tool_count > 0;
    let has_attachments = has_media(body);
    let stream = body
        .get("stream")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);

    let (intent, confidence) = classify_primary(&last_text);
    let (shadow_intent, shadow_confidence) = classify_shadow(&last_text);
    let estimated_complexity = estimate_complexity(
        context_length,
        max_output_tokens,
        tool_count,
        has_attachments,
        &intent,
    );

    Signals {
        intent,
        confidence,
        classifier: CLASSIFIER_VERSION.into(),
        intent_source: "current_turn".into(),
        shadow_intent,
        shadow_confidence,
        shadow_classifier: SHADOW_VERSION.into(),
        context_length,
        max_output_tokens,
        has_tools,
        tool_count,
        has_attachments,
        session_turn,
        estimated_complexity,
        requirements: Requirements {
            tools: has_tools,
            vision: has_attachments,
            json: wants_json(body),
            stream,
            min_context: context_length,
        },
        policy: Policy {
            route_mode: route_mode.into(),
            allow_cascade,
            allow_downgrade: true,
            budget_mode: "observe".into(),
        },
    }
}

/// 追问继承只改变意图，不改变工具/附件/上下文等硬需求。
/// 调用方负责提供上一轮已确认的意图，并负责 TTL 和重置。
pub fn inherit_followup(signals: &mut Signals, previous_intent: Option<&str>) {
    let Some(previous) = previous_intent
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return;
    };
    // 这里不重新读正文；调用方只在已经判定 is_followup 时调用。
    if previous == "unknown" {
        return;
    }
    signals.intent = previous.to_string();
    signals.intent_source = "inherited".into();
    signals.confidence = (signals.confidence * 0.75).clamp(0.45, 0.9);
}

fn wants_json(body: &Value) -> bool {
    body.get("response_format")
        .map(|value| !value.is_null())
        .unwrap_or(false)
        || body
            .get("generationConfig")
            .and_then(|value| value.get("responseMimeType"))
            .and_then(|value| value.as_str())
            .map(|value| value.contains("json"))
            .unwrap_or(false)
}

fn max_output_tokens(body: &Value) -> usize {
    for key in [
        "max_tokens",
        "max_completion_tokens",
        "max_output_tokens",
        "maxOutputTokens",
    ] {
        if let Some(value) = body.get(key).and_then(|value| value.as_u64()) {
            return value as usize;
        }
    }
    body.get("generationConfig")
        .and_then(|value| value.get("maxOutputTokens"))
        .and_then(|value| value.as_u64())
        .unwrap_or(0) as usize
}

fn tool_count(body: &Value) -> usize {
    let mut count = 0usize;
    if let Some(items) = body.get("tools").and_then(|value| value.as_array()) {
        count += items.len();
    }
    if let Some(items) = body.get("functions").and_then(|value| value.as_array()) {
        count += items.len();
    }
    count
}

/// 取最后一条用户消息；不把 system、工具结果和早期对话混进意图判断。
pub fn last_user_text(body: &Value) -> String {
    if let Some(messages) = body.get("messages").and_then(|value| value.as_array()) {
        for message in messages.iter().rev() {
            let role = message
                .get("role")
                .and_then(|value| value.as_str())
                .unwrap_or("");
            if role != "user" {
                continue;
            }
            let mut text = String::new();
            if let Some(content) = message.get("content") {
                append_content_text(content, &mut text);
            }
            if !text.trim().is_empty() {
                return text;
            }
        }
    }
    if let Some(contents) = body.get("contents").and_then(|value| value.as_array()) {
        for content in contents.iter().rev() {
            let role = content
                .get("role")
                .and_then(|value| value.as_str())
                .unwrap_or("user");
            if role != "user" && !role.is_empty() {
                continue;
            }
            let mut text = String::new();
            if let Some(parts) = content.get("parts") {
                append_content_text(parts, &mut text);
            }
            if !text.trim().is_empty() {
                return text;
            }
        }
    }
    for key in ["prompt", "input", "query"] {
        if let Some(text) = body.get(key).and_then(|value| value.as_str()) {
            if !text.trim().is_empty() {
                return text.to_string();
            }
        }
    }
    String::new()
}

fn append_content_text(content: &Value, out: &mut String) {
    match content {
        Value::String(text) => out.push_str(text),
        Value::Array(items) => {
            for item in items {
                if let Some(text) = item.get("text").and_then(|value| value.as_str()) {
                    out.push_str(text);
                    out.push('\n');
                } else if item
                    .get("type")
                    .and_then(|value| value.as_str())
                    .is_some_and(|kind| kind == "text")
                {
                    if let Some(text) = item.get("content").and_then(|value| value.as_str()) {
                        out.push_str(text);
                        out.push('\n');
                    }
                }
            }
        }
        Value::Object(object) => {
            if let Some(text) = object.get("text").and_then(|value| value.as_str()) {
                out.push_str(text);
            }
        }
        _ => {}
    }
}

fn collect_text(body: &Value, include_system: bool) -> String {
    let mut text = String::new();
    if include_system {
        if let Some(system) = body.get("system") {
            append_content_text(system, &mut text);
        }
        if let Some(system) = body.get("systemInstruction") {
            if let Some(parts) = system.get("parts") {
                append_content_text(parts, &mut text);
            }
        }
    }
    for key in ["messages", "contents"] {
        if let Some(items) = body.get(key).and_then(|value| value.as_array()) {
            for item in items {
                if let Some(content) = item.get("content") {
                    append_content_text(content, &mut text);
                }
                if let Some(parts) = item.get("parts") {
                    append_content_text(parts, &mut text);
                }
            }
        }
    }
    if let Some(value) = body.get("tools") {
        text.push_str(&value.to_string());
    }
    if let Some(value) = body.get("functions") {
        text.push_str(&value.to_string());
    }
    text
}

/// 只扫描真正的输入消息，不扫描 `tools` / `functions` 的 JSON Schema。
/// 工具定义里可能存在名为 `file`、`image`、`audio` 的参数，若整包递归扫描，
/// 会把纯文本请求误判为需要视觉能力，导致无视觉模型被网关排除。
fn has_media(body: &Value) -> bool {
    if let Some(messages) = body.get("messages") {
        return has_media_value(messages);
    }
    if let Some(input) = body.get("input") {
        return has_media_value(input);
    }
    false
}

fn has_media_value(value: &Value) -> bool {
    match value {
        Value::Array(items) => items.iter().any(has_media_value),
        Value::Object(object) => {
            for key in [
                "image_url",
                "image",
                "input_image",
                "inline_data",
                "inlineData",
                "file_data",
                "fileData",
                "file",
                "document",
                "audio",
                "video",
            ] {
                if object.get(key).is_some() {
                    return true;
                }
            }
            object.values().any(has_media_value)
        }
        _ => false,
    }
}

/// 中文按 1 token/字、其他字符按 1/3 token 估算；只用于路由与预算观察，
/// 不作为计费依据。比旧的 chars/3 更接近中文实际消耗。
pub fn estimate_tokens(text: &str) -> usize {
    let mut cjk = 0usize;
    let mut other = 0usize;
    for ch in text.chars() {
        if ch.is_ascii() {
            other += 1;
        } else if is_cjk(ch) {
            cjk += 1;
        } else {
            other += 1;
        }
    }
    cjk + (other.saturating_add(2) / 3)
}

fn is_cjk(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xF900..=0xFAFF
            | 0x3040..=0x30FF
            | 0xAC00..=0xD7AF
    )
}

pub fn estimate_prompt_tokens(body: &Value) -> usize {
    estimate_tokens(&collect_text(body, true))
}

fn estimate_complexity(
    context_length: usize,
    max_output_tokens: usize,
    tool_count: usize,
    has_attachments: bool,
    intent: &str,
) -> u8 {
    let mut score = 1i32;
    if context_length > 1_500 {
        score += 1;
    }
    if context_length > 8_000 {
        score += 1;
    }
    if context_length > 32_000 {
        score += 1;
    }
    if max_output_tokens > 2_000 {
        score += 1;
    }
    if tool_count > 0 {
        score += 1;
    }
    if tool_count > 4 {
        score += 1;
    }
    if has_attachments {
        score += 1;
    }
    if matches!(intent, "reasoning" | "code") {
        score += 1;
    }
    score.clamp(1, 5) as u8
}

pub fn is_followup(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    let new_topic = [
        "换个话题",
        "新问题",
        "另外",
        "重新开始",
        "从头",
        "换一个任务",
        "new topic",
    ];
    if new_topic.iter().any(|needle| lower.contains(needle)) {
        return false;
    }
    let followups = [
        "继续",
        "再详细",
        "展开",
        "进一步",
        "接着说",
        "往下",
        "细化",
        "补充",
        "再来",
        "再说",
        "为什么",
        "解释一下",
        "同上",
        "按这个",
        "继续写",
        "more",
        "continue",
        "elaborate",
    ];
    followups.iter().any(|needle| lower.contains(needle))
        || lower.chars().count() <= 12 && lower.ends_with(['。', '？', '?'])
}

fn classify_primary(text: &str) -> (String, f32) {
    let lower = text.to_lowercase();
    let code_hits = count_hits(
        &lower,
        &[
            "代码",
            "编程",
            "报错",
            "bug",
            "编译",
            "函数",
            "重构",
            "接口",
            "rust",
            "python",
            "javascript",
            "typescript",
            "sql",
            "regex",
            "stack trace",
            "exception",
        ],
    );
    let reasoning_hits = count_hits(
        &lower,
        &[
            "推理",
            "证明",
            "数学",
            "分析",
            "为什么",
            "根因",
            "架构",
            "规划",
            "比较",
            "论文",
            "复杂",
            "逐步",
            "chain of thought",
        ],
    );
    let creative_hits = count_hits(
        &lower,
        &[
            "写小说",
            "故事",
            "文案",
            "创意",
            "标题",
            "诗",
            "海报",
            "剧本",
            "广告",
            "设计",
            "roleplay",
            "故事",
        ],
    );
    let length = text.chars().count();
    let (intent, hits) = if code_hits > 0 && code_hits >= reasoning_hits {
        ("code", code_hits)
    } else if reasoning_hits > 0 {
        ("reasoning", reasoning_hits)
    } else if creative_hits > 0 {
        ("creative", creative_hits)
    } else if length > 0 && length <= 40 {
        ("simple", 1)
    } else {
        ("default", 0)
    };
    let confidence = if intent == "simple" {
        0.58 + (1.0 - (length as f32 / 40.0)).max(0.0) * 0.18
    } else {
        (0.58 + (hits.min(4) as f32) * 0.08 + (length.min(240) as f32 / 240.0) * 0.06)
            .clamp(0.0, 0.94)
    };
    (intent.into(), confidence)
}

/// 影子分类器：只做第二套可解释的线性打分，不参与线上路由。
/// 以后替换成 embedding 分类器时，保持同样的输出契约即可。
fn classify_shadow(text: &str) -> (String, f32) {
    let lower = text.to_lowercase();
    let mut code = 0.0f32;
    let mut reasoning = 0.0f32;
    let mut creative = 0.0f32;
    for (word, weight) in [
        ("代码", 0.22),
        ("bug", 0.2),
        ("报错", 0.2),
        ("函数", 0.14),
        ("重构", 0.2),
        ("rust", 0.18),
        ("python", 0.18),
        ("sql", 0.18),
    ] {
        if lower.contains(word) {
            code += weight;
        }
    }
    for (word, weight) in [
        ("为什么", 0.18),
        ("证明", 0.22),
        ("分析", 0.16),
        ("架构", 0.2),
        ("推理", 0.2),
        ("规划", 0.16),
    ] {
        if lower.contains(word) {
            reasoning += weight;
        }
    }
    for (word, weight) in [
        ("写", 0.16),
        ("故事", 0.22),
        ("文案", 0.22),
        ("创意", 0.2),
        ("设计", 0.16),
        ("剧本", 0.2),
    ] {
        if lower.contains(word) {
            creative += weight;
        }
    }
    let length = text.chars().count();
    let simple = if length <= 40 { 0.24 } else { 0.04 };
    let mut best = ("default", 0.05f32);
    for (intent, score) in [
        ("code", code),
        ("reasoning", reasoning),
        ("creative", creative),
        ("simple", simple),
    ] {
        if score > best.1 {
            best = (intent, score);
        }
    }
    let total = code + reasoning + creative + simple + 0.12;
    let confidence = (best.1 / total).clamp(0.0, 0.95);
    (best.0.into(), confidence)
}

fn count_hits(text: &str, words: &[&str]) -> usize {
    words.iter().filter(|word| text.contains(**word)).count()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn classifies_last_user_turn_only() {
        let body = json!({
            "messages": [
                {"role": "user", "content": "帮我写一个 Rust 函数"},
                {"role": "assistant", "content": "好的"},
                {"role": "user", "content": "再详细一点"}
            ]
        });
        assert_eq!(last_user_text(&body), "再详细一点");
        let signals = extract_signals(&body, 3, "auto", true);
        assert_eq!(signals.intent, "simple");
        assert!(is_followup("再详细一点"));
    }

    #[test]
    fn recognizes_tools_images_and_json() {
        let body = json!({
            "messages": [{"role": "user", "content": [
                {"type": "text", "text": "看图并返回 JSON"},
                {"type": "image_url", "image_url": {"url": "data:image/png;base64,xxx"}}
            ]}],
            "tools": [{"type": "function", "function": {"name": "read_file"}}],
            "response_format": {"type": "json_object"},
            "max_tokens": 1200
        });
        let signals = extract_signals(&body, 1, "auto", true);
        assert!(signals.has_tools);
        assert!(signals.has_attachments);
        assert!(signals.requirements.json);
        assert_eq!(signals.max_output_tokens, 1200);
        assert!(signals.estimated_complexity >= 3);
    }

    #[test]
    fn tool_schema_media_field_does_not_require_vision() {
        let body = json!({
            "messages": [{"role": "user", "content": "只处理文字，不要图片"}],
            "tools": [
                {"type": "function", "function": {"name": "read_file", "parameters": {"type": "object", "properties": {"file": {"type": "string"}, "image": {"type": "string"}}}}}
            ]
        });
        let signals = extract_signals(&body, 1, "auto", true);
        assert!(signals.has_tools);
        assert!(!signals.has_attachments);
        assert!(!signals.requirements.vision);
    }

    #[test]
    fn chinese_token_estimate_is_not_three_chars_per_token() {
        let value = estimate_tokens("这是一段中文");
        assert_eq!(value, 6);
    }

    #[test]
    fn new_topic_is_not_followup() {
        assert!(!is_followup("换个话题，帮我写个故事"));
        assert!(is_followup("继续展开"));
    }
}
