// 由 server.rs 拆分：complete
use super::*;

pub(crate) async fn complete_openai_nonstream(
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

pub(crate) fn usage_from_openai(value: &Value) -> (i64, i64, i64) {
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

pub(crate) fn convert_anthropic_to_openai(value: &Value, model: &str) -> Value {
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

pub(crate) fn convert_gemini_to_openai(value: &Value, model: &str) -> Value {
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
