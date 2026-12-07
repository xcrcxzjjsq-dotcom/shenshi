use crate::config::GatewayConfig;
use crate::providers::{self, Target};
use crate::signals::{self, Signals};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RouteCandidate {
    pub target: String,
    pub provider: String,
    pub model: String,
    pub known: bool,
    pub purpose: String,
    pub tools: bool,
    pub vision: bool,
    pub context_input: usize,
    pub cost_tier: u8,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RoutePlan {
    pub request_id: String,
    pub conversation_id: String,
    pub session_turn: u32,
    pub mode: String,
    pub requested_model: String,
    pub intent: String,
    pub confidence: f32,
    pub intent_source: String,
    pub shadow_intent: String,
    pub shadow_confidence: f32,
    pub selected: String,
    pub candidates: Vec<RouteCandidate>,
    pub cascade_requested: bool,
    pub cascade_mode: String,
    pub route_reason: String,
    pub config_revision: u64,
    pub config_hash: String,
    pub classifier_version: String,
    pub signals: Signals,
}

impl RoutePlan {
    pub fn to_json(&self) -> Value {
        json!(self)
    }
}

pub fn route_mode(cfg: &GatewayConfig, requested_model: &str, skill: Option<&str>) -> String {
    if skill.map(str::trim).is_some_and(|value| !value.is_empty()) {
        "skill".into()
    } else if providers::is_auto(requested_model, cfg) {
        "auto".into()
    } else {
        "explicit".into()
    }
}

/// 从请求头里取会话标识。只用于观测和多轮继承，不参与鉴权。
pub fn session_meta(headers: &axum::http::HeaderMap) -> (String, u32) {
    let conversation = headers
        .get("x-xiaom-conversation-id")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("")
        .chars()
        .take(128)
        .collect::<String>();
    let turn = headers
        .get("x-xiaom-turn")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(0)
        .min(100_000);
    (conversation, turn)
}

pub fn build_plan(
    cfg: &GatewayConfig,
    requested_model: &str,
    body: &Value,
    skill: Option<&str>,
    session_turn: u32,
    conversation_id: &str,
    request_id: &str,
    previous_intent: Option<&str>,
) -> (RoutePlan, Vec<Target>) {
    let mode = route_mode(cfg, requested_model, skill);
    let mut signals = signals::extract_signals(
        body,
        session_turn,
        &mode,
        cfg.router.cascade.enabled && cfg.router.cascade.mode != "off",
    );
    if signals::is_followup(&signals::last_user_text(body)) && session_turn > 1 {
        signals::inherit_followup(&mut signals, previous_intent);
    }
    if !cfg.router.shadow_classify {
        signals.shadow_intent.clear();
        signals.shadow_confidence = 0.0;
        signals.shadow_classifier.clear();
    }
    let targets = providers::candidates_with_signals(cfg, requested_model, &signals, skill);
    let candidates = targets
        .iter()
        .map(|target| candidate_from_target(target))
        .collect::<Vec<_>>();
    let selected = targets
        .first()
        .map(|target| target.model.clone())
        .unwrap_or_default();
    let route_reason = if mode == "explicit" {
        "用户显式指定模型".to_string()
    } else if mode == "skill" {
        format!("技能路由 {}", skill.unwrap_or(""))
    } else {
        format!(
            "{} 规则分类 {}（{:.0}%）",
            if cfg.router.enabled {
                "启用"
            } else {
                "禁用"
            },
            signals.intent,
            signals.confidence * 100.0
        )
    };
    let plan = RoutePlan {
        request_id: request_id.to_string(),
        conversation_id: conversation_id.to_string(),
        session_turn,
        mode,
        requested_model: requested_model.to_string(),
        intent: signals.intent.clone(),
        confidence: signals.confidence,
        intent_source: signals.intent_source.clone(),
        shadow_intent: signals.shadow_intent.clone(),
        shadow_confidence: signals.shadow_confidence,
        selected,
        candidates,
        cascade_requested: cfg.router.cascade.enabled,
        cascade_mode: cfg.router.cascade.mode.clone(),
        route_reason,
        config_revision: cfg.revision,
        config_hash: config_hash(cfg),
        classifier_version: signals.classifier.clone(),
        signals,
    };
    (plan, targets)
}

fn candidate_from_target(target: &Target) -> RouteCandidate {
    RouteCandidate {
        target: target.model.clone(),
        provider: target.provider.id.clone(),
        model: target.upstream_model.clone(),
        known: target.capabilities.known,
        purpose: target.capabilities.purpose.clone(),
        tools: target.capabilities.tools,
        vision: target.capabilities.vision,
        context_input: target.capabilities.context_input,
        cost_tier: target.capabilities.cost_tier,
    }
}

pub fn config_hash(cfg: &GatewayConfig) -> String {
    let raw = serde_json::to_vec(cfg).unwrap_or_default();
    let digest = Sha256::digest(&raw);
    format!("{:x}", digest)[..16].to_string()
}

/// 给客户端的路由头只放短字段；完整候选列表走控制面按 request_id 查询，
/// 避免把大 JSON 塞进响应头。
pub fn route_headers(plan: &RoutePlan) -> Vec<(&'static str, String)> {
    vec![
        ("x-xiaom-route-id", plan.request_id.clone()),
        ("x-xiaom-route-mode", plan.mode.clone()),
        ("x-xiaom-route-intent", plan.intent.clone()),
        (
            "x-xiaom-route-confidence",
            format!("{:.3}", plan.confidence),
        ),
        ("x-xiaom-route-selected", plan.selected.clone()),
        (
            "x-xiaom-route-cascade",
            if plan.cascade_requested {
                "on".into()
            } else {
                "off".into()
            },
        ),
        ("x-xiaom-route-shadow", plan.shadow_intent.clone()),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{GatewayConfig, ModelCapability, ProviderConfig};
    use serde_json::json;
    use std::collections::HashMap;

    fn cfg() -> GatewayConfig {
        let mut cfg = GatewayConfig::default();
        cfg.providers.push(ProviderConfig {
            id: "p".into(),
            kind: "openai_compatible".into(),
            base_url: "http://127.0.0.1:1/v1".into(),
            api_key: "x".into(),
            models: vec!["m".into()],
            model_caps: HashMap::from([(
                "m".into(),
                ModelCapability {
                    known: true,
                    purpose: "通用".into(),
                    tools: true,
                    vision: false,
                    reasoning: true,
                    json: true,
                    stream: true,
                    context_input: 10000,
                    context_output: 1000,
                    cost_tier: 1,
                },
            )]),
            priority: 1,
            enabled: true,
            accounts: vec![],
            headers: HashMap::new(),
            timeout_secs: 10,
            failure_threshold: 3,
            cooldown_secs: 30,
            max_retries: 0,
            notes: String::new(),
        });
        cfg.router.default_targets = vec!["p/m".into()];
        cfg
    }

    #[test]
    fn explicit_model_bypasses_capability_filter() {
        let cfg = cfg();
        let body = json!({"messages":[{"role":"user","content":"看图"}],"tools":[{"function":{"name":"x"}}]});
        let (plan, targets) = build_plan(&cfg, "p/m", &body, None, 1, "c", "r", None);
        assert_eq!(plan.mode, "explicit");
        assert_eq!(targets.len(), 1);
    }

    #[test]
    fn auto_route_filters_vision_requirement() {
        let cfg = cfg();
        let body = json!({"messages":[{"role":"user","content":[
            {"type":"text","text":"看图"},
            {"type":"image_url","image_url":{"url":"x"}}
        ]}]});
        let (plan, targets) = build_plan(&cfg, "auto", &body, None, 1, "c", "r", None);
        assert_eq!(plan.mode, "auto");
        assert!(targets.is_empty());
    }
}
