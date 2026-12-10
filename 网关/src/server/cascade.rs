// 由 server.rs 拆分：cascade
use super::*;

/// 受控级联 preflight：只在非流式请求、规则置信度达到门槛、且意图允许降级时，
/// 先试一个轻量目标；失败、超时或上游非成功状态立即回到正常主链路。
pub(crate) async fn try_cascade_preflight(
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
pub(crate) async fn convert_protocol_response(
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
pub(crate) fn prefer_stream_cascade_target(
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

