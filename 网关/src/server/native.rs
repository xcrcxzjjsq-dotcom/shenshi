// 由 server.rs 拆分：native
use super::*;

pub(crate) async fn anthropic_messages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    let caller = match authenticate(&state, &headers, "chat") {
        Ok(caller) => caller,
        Err(response) => return response,
    };
    if !state.allow_request() {
        return rate_limited_response();
    }
    let stream = body
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let requested = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("auto")
        .to_string();
    let cfg = state.config();
    let skill = requested_skill(&headers);
    let request_id = state.next_request_id();
    let started = Instant::now();
    state.inner.request_count.fetch_add(1, Ordering::Relaxed);
    let (conversation_id, session_turn) = routing::session_meta(&headers);
    let previous_intent = state.previous_intent(&conversation_id);
    let (mut plan, mut candidates) = routing::build_plan(
        &cfg,
        &requested,
        &body,
        skill.as_deref(),
        session_turn,
        &conversation_id,
        &request_id,
        previous_intent.as_deref(),
    );
    state.record_route_plan(&plan, &caller);
    if candidates.is_empty() {
        let message = "没有满足当前请求能力的模型候选";
        state.finish_route_plan(
            &request_id,
            "no_compatible_candidate",
            503,
            started.elapsed().as_millis() as i64,
            0,
            0,
            0,
            message,
        );
        let mut response = (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(providers::anthropic_error(503, message, "api_error")),
        )
            .into_response();
        apply_route_headers(&mut response, &plan);
        return response;
    }
    let prompt_estimate = providers::extract_prompt_tokens(&body);
    let mut stream_cascade = false;
    if !stream {
        if let Some(response) = try_cascade_preflight(
            &state,
            &cfg,
            &mut plan,
            &body,
            &request_id,
            &caller,
            started,
            Protocol::Anthropic,
        )
        .await
        {
            return response;
        }
    } else {
        stream_cascade = prefer_stream_cascade_target(&cfg, &mut plan, &mut candidates);
    }
    let mut last_error = String::new();
    let max_attempts = cfg.router.max_attempts.max(1);
    let account_cursor = state.next_account_cursor();
    let mut attempt = 0usize;
    'outer: for target_index in 0..candidates.len() {
        let target = candidates[target_index].clone();
        if attempt >= max_attempts {
            break;
        }
        if !state.can_attempt(&target.provider.id) {
            continue;
        }
        let provider_budget = (target.provider.max_retries as usize + 1).max(1);
        for account_index in 0..provider_budget {
            if attempt >= max_attempts {
                break 'outer;
            }
            attempt += 1;
            let (account_id, account_key) =
                providers::account_for(&target.provider, account_index, account_cursor);
            let prepared = providers::prepare(
                &target.provider,
                account_id,
                account_key,
                &target.upstream_model,
                Protocol::Anthropic,
                body.clone(),
                stream,
                1,
            );
            let upstream_protocol = prepared.upstream_protocol;
            match send_upstream(&state, &prepared, stream, &request_id).await {
                Ok(response) => {
                    state.note_success(&target.provider.id, started.elapsed().as_millis() as i64);
                    plan.selected = target.model.clone();
                    if stream_cascade {
                        state.mark_route_cascade(&request_id, true, target_index > 0);
                    }
                    state.mark_route_selected(&request_id, &plan.selected, &target.provider.id);
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        response.status().as_u16() as i64,
                        if response.status().is_success() {
                            "success"
                        } else {
                            "http_error"
                        },
                        started.elapsed().as_millis() as i64,
                        "",
                        "",
                    );
                    if stream {
                        let session_id = Uuid::new_v4().to_string();
                        let _ = state.db().create_stream(
                            &session_id,
                            &target.model,
                            &target.provider.id,
                            &providers::stream_request_summary(&body),
                            Protocol::Anthropic.as_str(),
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            200,
                            started,
                            0,
                            true,
                            prompt_estimate,
                            0,
                            "",
                        );
                        if upstream_protocol == Protocol::Anthropic {
                            return proxy_native_stream(
                                state.clone(),
                                response,
                                session_id,
                                request_id,
                                target.model,
                                target.provider.id,
                                "anthropic",
                                started,
                                prompt_estimate,
                                Some(plan.clone()),
                            );
                        }
                        return bridge_stream(
                            state.clone(),
                            response,
                            upstream_protocol,
                            Protocol::Anthropic,
                            session_id,
                            request_id,
                            target.model.clone(),
                            target.provider.id.clone(),
                            started,
                            prompt_estimate,
                            Some(plan.clone()),
                        );
                    }
                    let status = response.status();
                    let bytes = response.bytes().await.unwrap_or_default();
                    let value = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
                    let usage = bridge_usage(upstream_protocol, &value);
                    let prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(prompt_estimate);
                    let completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    request_record(
                        &state,
                        &request_id,
                        &caller,
                        &target.model,
                        &target.provider.id,
                        status.as_u16() as i64,
                        started,
                        0,
                        false,
                        prompt,
                        completion,
                        "",
                    );
                    let is_success = status.is_success();
                    state.finish_route_plan(
                        &request_id,
                        if is_success {
                            "success"
                        } else {
                            "upstream_error"
                        },
                        status.as_u16() as i64,
                        started.elapsed().as_millis() as i64,
                        started.elapsed().as_millis() as i64,
                        prompt,
                        completion,
                        if is_success {
                            ""
                        } else {
                            "上游返回非成功状态"
                        },
                    );
                    let output = if upstream_protocol == Protocol::Anthropic {
                        bytes
                    } else {
                        Bytes::from(
                            serde_json::to_vec(&convert_to_anthropic(
                                &value,
                                upstream_protocol,
                                &target.model,
                            ))
                            .unwrap_or_default(),
                        )
                    };
                    let mut result = Response::new(Body::from(output));
                    *result.status_mut() = status;
                    result.headers_mut().insert(
                        "content-type",
                        HeaderValue::from_static("application/json; charset=utf-8"),
                    );
                    apply_route_headers(&mut result, &plan);
                    return result;
                }
                Err(failure) => {
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        failure.status as i64,
                        "upstream_error",
                        started.elapsed().as_millis() as i64,
                        &failure.message,
                        "",
                    );
                    state.note_failure(
                        &target.provider.id,
                        &target.provider,
                        failure.status,
                        &failure.message,
                    );
                    last_error = failure.message;
                    if !failure.retryable {
                        let 还有备用目标 = candidates
                            .iter()
                            .skip(target_index + 1)
                            .any(|候选| state.can_attempt(&候选.provider.id));
                        if 还有备用目标 {
                            break;
                        }
                        break 'outer;
                    }
                }
            }
        }
    }
    state.finish_route_plan(
        &request_id,
        "failure",
        502,
        started.elapsed().as_millis() as i64,
        started.elapsed().as_millis() as i64,
        0,
        0,
        &last_error,
    );
    let mut response = (
        StatusCode::BAD_GATEWAY,
        Json(providers::anthropic_error(
            502,
            &format!("Anthropic 协议请求失败: {last_error}"),
            "api_error",
        )),
    )
        .into_response();
    apply_route_headers(&mut response, &plan);
    response
}

pub(crate) async fn gemini_generate(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(model_action): AxumPath<String>,
    Json(body): Json<Value>,
) -> Response {
    let caller = match authenticate(&state, &headers, "chat") {
        Ok(caller) => caller,
        Err(response) => return response,
    };
    if !state.allow_request() {
        return rate_limited_response();
    }
    let (model, action) = model_action
        .split_once(':')
        .map(|(m, a)| (m.to_string(), a.to_string()))
        .unwrap_or((model_action.clone(), "generateContent".to_string()));
    let stream = action.starts_with("streamGenerateContent");
    let cfg = state.config();
    let skill = requested_skill(&headers);
    let request_id = state.next_request_id();
    let started = Instant::now();
    state.inner.request_count.fetch_add(1, Ordering::Relaxed);
    let (conversation_id, session_turn) = routing::session_meta(&headers);
    let previous_intent = state.previous_intent(&conversation_id);
    let (mut plan, mut candidates) = routing::build_plan(
        &cfg,
        &model,
        &body,
        skill.as_deref(),
        session_turn,
        &conversation_id,
        &request_id,
        previous_intent.as_deref(),
    );
    state.record_route_plan(&plan, &caller);
    if candidates.is_empty() {
        let message = "没有满足当前请求能力的模型候选";
        state.finish_route_plan(
            &request_id,
            "no_compatible_candidate",
            503,
            started.elapsed().as_millis() as i64,
            0,
            0,
            0,
            message,
        );
        let mut response = (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(providers::gemini_error(503, message, "UNAVAILABLE")),
        )
            .into_response();
        apply_route_headers(&mut response, &plan);
        return response;
    }
    let prompt_estimate = 0;
    let mut stream_cascade = false;
    if !stream {
        if let Some(response) = try_cascade_preflight(
            &state,
            &cfg,
            &mut plan,
            &body,
            &request_id,
            &caller,
            started,
            Protocol::Gemini,
        )
        .await
        {
            return response;
        }
    } else {
        stream_cascade = prefer_stream_cascade_target(&cfg, &mut plan, &mut candidates);
    }
    let mut last_error = String::new();
    let max_attempts = cfg.router.max_attempts.max(1);
    let account_cursor = state.next_account_cursor();
    let mut attempt = 0usize;
    'outer: for target_index in 0..candidates.len() {
        let target = candidates[target_index].clone();
        if attempt >= max_attempts {
            break;
        }
        if !state.can_attempt(&target.provider.id) {
            continue;
        }
        let provider_budget = (target.provider.max_retries as usize + 1).max(1);
        for account_index in 0..provider_budget {
            if attempt >= max_attempts {
                break 'outer;
            }
            attempt += 1;
            let (account_id, account_key) =
                providers::account_for(&target.provider, account_index, account_cursor);
            let prepared = providers::prepare(
                &target.provider,
                account_id,
                account_key,
                &target.upstream_model,
                Protocol::Gemini,
                body.clone(),
                stream,
                1,
            );
            let upstream_protocol = prepared.upstream_protocol;
            match send_upstream(&state, &prepared, stream, &request_id).await {
                Ok(response) => {
                    state.note_success(&target.provider.id, started.elapsed().as_millis() as i64);
                    plan.selected = target.model.clone();
                    if stream_cascade {
                        state.mark_route_cascade(&request_id, true, target_index > 0);
                    }
                    state.mark_route_selected(&request_id, &plan.selected, &target.provider.id);
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        response.status().as_u16() as i64,
                        if response.status().is_success() {
                            "success"
                        } else {
                            "http_error"
                        },
                        started.elapsed().as_millis() as i64,
                        "",
                        "",
                    );
                    if stream {
                        let session_id = Uuid::new_v4().to_string();
                        let _ = state.db().create_stream(
                            &session_id,
                            &target.model,
                            &target.provider.id,
                            &providers::stream_request_summary(&body),
                            Protocol::Gemini.as_str(),
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            200,
                            started,
                            0,
                            true,
                            prompt_estimate,
                            0,
                            "",
                        );
                        if upstream_protocol == Protocol::Gemini {
                            return proxy_native_stream(
                                state.clone(),
                                response,
                                session_id,
                                request_id,
                                target.model,
                                target.provider.id,
                                "gemini",
                                started,
                                prompt_estimate,
                                Some(plan.clone()),
                            );
                        }
                        return bridge_stream(
                            state.clone(),
                            response,
                            upstream_protocol,
                            Protocol::Gemini,
                            session_id,
                            request_id,
                            target.model.clone(),
                            target.provider.id.clone(),
                            started,
                            prompt_estimate,
                            Some(plan.clone()),
                        );
                    }
                    let status = response.status();
                    let bytes = response.bytes().await.unwrap_or_default();
                    let value = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
                    let usage = bridge_usage(upstream_protocol, &value);
                    let prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    let completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0);
                    request_record(
                        &state,
                        &request_id,
                        &caller,
                        &target.model,
                        &target.provider.id,
                        status.as_u16() as i64,
                        started,
                        0,
                        false,
                        prompt,
                        completion,
                        "",
                    );
                    let is_success = status.is_success();
                    state.finish_route_plan(
                        &request_id,
                        if is_success {
                            "success"
                        } else {
                            "upstream_error"
                        },
                        status.as_u16() as i64,
                        started.elapsed().as_millis() as i64,
                        started.elapsed().as_millis() as i64,
                        prompt,
                        completion,
                        if is_success {
                            ""
                        } else {
                            "上游返回非成功状态"
                        },
                    );
                    let output = if upstream_protocol == Protocol::Gemini {
                        bytes
                    } else {
                        Bytes::from(
                            serde_json::to_vec(&convert_to_gemini(
                                &value,
                                upstream_protocol,
                                &target.model,
                            ))
                            .unwrap_or_default(),
                        )
                    };
                    let mut result = Response::new(Body::from(output));
                    *result.status_mut() = status;
                    result.headers_mut().insert(
                        "content-type",
                        HeaderValue::from_static("application/json; charset=utf-8"),
                    );
                    apply_route_headers(&mut result, &plan);
                    return result;
                }
                Err(failure) => {
                    state.record_route_attempt(
                        &request_id,
                        attempt as i64,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        &target,
                        failure.status as i64,
                        "upstream_error",
                        started.elapsed().as_millis() as i64,
                        &failure.message,
                        "",
                    );
                    state.note_failure(
                        &target.provider.id,
                        &target.provider,
                        failure.status,
                        &failure.message,
                    );
                    last_error = failure.message;
                    if !failure.retryable {
                        let 还有备用目标 = candidates
                            .iter()
                            .skip(target_index + 1)
                            .any(|候选| state.can_attempt(&候选.provider.id));
                        if 还有备用目标 {
                            break;
                        }
                        break 'outer;
                    }
                }
            }
        }
    }
    state.finish_route_plan(
        &request_id,
        "failure",
        502,
        started.elapsed().as_millis() as i64,
        started.elapsed().as_millis() as i64,
        0,
        0,
        &last_error,
    );
    let mut response = (
        StatusCode::BAD_GATEWAY,
        Json(providers::gemini_error(
            502,
            &format!("Gemini 协议请求失败: {last_error}"),
            "INTERNAL",
        )),
    )
        .into_response();
    apply_route_headers(&mut response, &plan);
    response
}

pub(crate) fn proxy_native_stream(
    state: AppState,
    upstream: reqwest::Response,
    session_id: String,
    request_id: String,
    model: String,
    provider: String,
    protocol: &'static str,
    started: Instant,
    prompt_estimate: i64,
    plan: Option<RoutePlan>,
) -> Response {
    let db = state.db().clone();
    let (tx, rx) = mpsc::channel::<Result<Bytes, io::Error>>(128);
    let task_session = session_id.clone();
    let record_id = request_id.clone();
    let task_plan = plan.clone();
    let native_protocol = if protocol == "anthropic" {
        Protocol::Anthropic
    } else {
        Protocol::Gemini
    };
    let live = state.register_live_stream(&session_id);
    tokio::spawn(async move {
        let mut upstream_stream = upstream.bytes_stream();
        let mut seq = 0i64;
        let mut first_at: Option<Instant> = None;
        let mut parse_buffer = String::new();
        let mut utf8 = 流式UTF8::default();
        let mut prompt_tokens = prompt_estimate;
        let mut completion_tokens = 0i64;
        let mut completion_chars = 0i64;
        let mut usage: Option<Value> = None;
        while let Some(item) = upstream_stream.next().await {
            match item {
                Ok(bytes) => {
                    if first_at.is_none() {
                        first_at = Some(Instant::now());
                    }
                    seq += 1;
                    let 文本 = utf8.推入(&bytes);
                    parse_buffer.push_str(&文本.replace("\r\n", "\n"));
                    while let Some(position) = parse_buffer.find("\n\n") {
                        let event = parse_buffer[..position].to_string();
                        parse_buffer.drain(..position + 2);
                        let data = event
                            .lines()
                            .filter_map(|line| line.strip_prefix("data:"))
                            .map(str::trim_start)
                            .collect::<Vec<_>>()
                            .join("\n");
                        if data.is_empty() || data.trim() == "[DONE]" {
                            continue;
                        }
                        let Ok(value) = serde_json::from_str::<Value>(&data) else {
                            continue;
                        };
                        completion_chars +=
                            native_stream_text(native_protocol, &value).chars().count() as i64;
                        if let Some(usage_value) = bridge_usage(native_protocol, &value) {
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
                    }
                    let raw = 文本.clone();
                    let _ = db.append_stream_chunk(&task_session, seq, &raw, "", "");
                    let numbered = 带序号(seq, &bytes);
                    let _ = live.send((seq, numbered.clone()));
                    let _ = tx.send(Ok(numbered)).await;
                }
                Err(err) => {
                    let message = format!("原生流上游中断: {err}");
                    let duration = started.elapsed().as_millis() as i64;
                    let ttft = first_at
                        .map(|at| at.saturating_duration_since(started).as_millis() as i64)
                        .unwrap_or(duration);
                    let final_completion = usage
                        .as_ref()
                        .and_then(|v| v.get("completion_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or_else(|| (completion_chars / 3).max(0));
                    let final_prompt = usage
                        .as_ref()
                        .and_then(|v| v.get("prompt_tokens"))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(prompt_tokens);
                    let _ = db.finish_request(
                        &record_id,
                        duration,
                        ttft,
                        502,
                        final_prompt,
                        final_completion,
                        &message,
                    );
                    if task_plan.is_some() {
                        state.finish_route_plan(
                            &record_id,
                            "error",
                            502,
                            duration,
                            ttft,
                            final_prompt,
                            final_completion,
                            &message,
                        );
                    }
                    let _ = db.finish_stream(&task_session, "error");
                    state.finish_live_stream(&task_session);
                    let _ = tx
                        .send(Err(io::Error::new(io::ErrorKind::Other, message)))
                        .await;
                    return;
                }
            }
        }
        if let Some(value) = usage.as_ref() {
            prompt_tokens = value
                .get("prompt_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(prompt_tokens);
            completion_tokens = value
                .get("completion_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(completion_tokens);
        }
        let final_completion = if completion_tokens > 0 {
            completion_tokens
        } else {
            (completion_chars / 3).max(0)
        };
        let duration = started.elapsed().as_millis() as i64;
        let ttft = first_at
            .map(|at| at.saturating_duration_since(started).as_millis() as i64)
            .unwrap_or(duration);
        let _ = db.finish_request(
            &record_id,
            duration,
            ttft,
            200,
            prompt_tokens,
            final_completion,
            "",
        );
        if task_plan.is_some() {
            state.finish_route_plan(
                &record_id,
                "success",
                200,
                duration,
                ttft,
                prompt_tokens,
                final_completion,
                "",
            );
        }
        let _ = db.finish_stream(&task_session, "completed");
        state.finish_live_stream(&task_session);
    });
    let stream = ReceiverStream::new(rx);
    let mut response = Response::new(Body::from_stream(stream));
    response.headers_mut().insert(
        "content-type",
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    response.headers_mut().insert(
        "cache-control",
        HeaderValue::from_static("no-cache, no-transform"),
    );
    response.headers_mut().insert(
        "x-xiaom-session-id",
        HeaderValue::from_str(&session_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-request-id",
        HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-protocol",
        HeaderValue::from_str(protocol).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    if let Some(plan) = plan.as_ref() {
        apply_route_headers(&mut response, plan);
    }
    let _ = model;
    let _ = provider;
    response
}

