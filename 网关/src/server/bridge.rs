// 由 server.rs 拆分：bridge
use super::*;

/// 流式 UTF-8 解码器：网络分块可能在任意字节处切开一个多字节字符。
/// 这里保留末尾不完整序列，等下一块到达后再拼接，避免 `from_utf8_lossy`
/// 把每个分块都独立解码时产生 `�`。
#[derive(Default)]
pub(crate) struct 流式UTF8 {
    余: Vec<u8>,
}

impl 流式UTF8 {
    pub(crate) fn 推入(&mut self, 字节: &[u8]) -> String {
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
pub(crate) fn extract_openai_delta(bytes: &[u8]) -> (String, String, Option<i64>, Option<i64>) {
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

pub(crate) fn stream_openai(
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

pub(crate) fn openai_tool_chunk(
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

pub(crate) fn openai_sse_chunk(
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

pub(crate) fn native_stream_text(protocol: Protocol, value: &Value) -> String {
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

pub(crate) fn upstream_text(value: &Value, protocol: Protocol) -> String {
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

pub(crate) fn tool_calls_for_front(value: &Value, upstream: Protocol, model: &str) -> Value {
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

pub(crate) fn convert_to_anthropic(value: &Value, upstream: Protocol, model: &str) -> Value {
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

pub(crate) fn convert_to_gemini(value: &Value, upstream: Protocol, model: &str) -> Value {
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

pub(crate) fn bridge_usage(protocol: Protocol, value: &Value) -> Option<Value> {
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

pub(crate) fn bridge_native_error(front: Protocol, message: &str) -> Bytes {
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

pub(crate) fn anthropic_tool_start(index: i64, id: &str, name: &str) -> Bytes {
    Bytes::from(format!(
        "event: content_block_start\ndata: {}\n\n",
        json!({"type":"content_block_start","index":index,"content_block":{"type":"tool_use","id":id,"name":name,"input":{}}})
    ))
}

pub(crate) fn anthropic_tool_delta(index: i64, partial: &str) -> Bytes {
    Bytes::from(format!(
        "event: content_block_delta\ndata: {}\n\n",
        json!({"type":"content_block_delta","index":index,"delta":{"type":"input_json_delta","partial_json":partial}})
    ))
}

pub(crate) fn anthropic_tool_stop(index: i64) -> Bytes {
    Bytes::from(format!(
        "event: content_block_stop\ndata: {}\n\n",
        json!({"type":"content_block_stop","index":index})
    ))
}

pub(crate) fn gemini_function_call_chunk(model: &str, name: &str, args: &str) -> Bytes {
    let args_value: Value = serde_json::from_str(args).unwrap_or(json!({}));
    Bytes::from(format!(
        "data: {}\n\n",
        json!({"candidates":[{"content":{"parts":[{"functionCall":{"name":name,"args":args_value}}],"role":"model"},"index":0}],"modelVersion":model})
    ))
}

pub(crate) fn bridge_start(front: Protocol, model: &str, message_id: &str) -> Bytes {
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

pub(crate) fn bridge_text(front: Protocol, model: &str, text: &str) -> Bytes {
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

pub(crate) fn bridge_end(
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
pub(crate) fn bridge_stream(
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

