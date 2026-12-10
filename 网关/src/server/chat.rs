// 由 server.rs 拆分：chat
use super::*;

pub(crate) async fn openai_chat(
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
    let cache_key = if cfg.cache.enabled
        && !stream
        && body.get("tools").is_none()
        && body.get("functions").is_none()
    {
        providers::request_cache_key(&requested, &body, skill.as_deref())
            .map(|key| format!("{key}:r{}", cfg.revision))
    } else {
        None
    };
    if let Some(key) = cache_key.as_deref() {
        if let Ok(Some(entry)) = state.db().cache_get(key) {
            let cached = entry.get("value").cloned().unwrap_or(Value::Null);
            let cache_provider = entry
                .get("provider")
                .and_then(|v| v.as_str())
                .unwrap_or("cache")
                .to_string();
            let prompt = entry
                .get("prompt_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let completion = entry
                .get("completion_tokens")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            plan.mode = "cache".into();
            plan.selected = format!("{cache_provider}/cache");
            state.mark_route_selected(&request_id, &plan.selected, &cache_provider);
            request_record(
                &state,
                &request_id,
                &caller,
                &requested,
                &cache_provider,
                200,
                started,
                0,
                false,
                prompt,
                completion,
                "",
            );
            state.finish_route_plan(
                &request_id,
                "cache_hit",
                200,
                started.elapsed().as_millis() as i64,
                0,
                prompt,
                completion,
                "",
            );
            let mut response =
                Response::new(Body::from(serde_json::to_vec(&cached).unwrap_or_default()));
            response.headers_mut().insert(
                "content-type",
                HeaderValue::from_static("application/json; charset=utf-8"),
            );
            response
                .headers_mut()
                .insert("x-xiaom-cache", HeaderValue::from_static("hit"));
            response.headers_mut().insert(
                "x-xiaom-request-id",
                HeaderValue::from_str(&request_id).unwrap_or_else(|_| HeaderValue::from_static("")),
            );
            apply_route_headers(&mut response, &plan);
            return response;
        }
    }
    if candidates.is_empty() {
        state.finish_route_plan(
            &request_id,
            "no_compatible_candidate",
            503,
            started.elapsed().as_millis() as i64,
            0,
            plan.signals.context_length as i64,
            0,
            "没有与工具/视觉/上下文要求兼容的候选模型",
        );
        let error = providers::openai_error(
            503,
            "没有可用的候选 Provider。请检查模型能力、上下文窗口和网关分流配置。",
            "no_compatible_candidate",
        );
        request_record(
            &state,
            &request_id,
            &caller,
            &requested,
            "",
            503,
            started,
            0,
            stream,
            plan.signals.context_length as i64,
            0,
            "no_compatible_candidate",
        );
        let mut response = (StatusCode::SERVICE_UNAVAILABLE, Json(error)).into_response();
        apply_route_headers(&mut response, &plan);
        return response;
    }
    let account_cursor = state.next_account_cursor();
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
            Protocol::OpenAi,
        )
        .await
        {
            return response;
        }
    } else {
        stream_cascade = prefer_stream_cascade_target(&cfg, &mut plan, &mut candidates);
    }
    let max_attempts = cfg.router.max_attempts.max(1);
    let mut attempt = 0usize;
    let mut attempt_seq = 0i64;
    let mut last_failure: Option<(u16, String, String)> = None;

    for (target_index, target) in candidates.iter().enumerate() {
        if attempt >= max_attempts {
            break;
        }
        if !state.can_attempt(&target.provider.id) {
            continue;
        }
        let accounts = target.provider.effective_accounts();
        if accounts.is_empty() {
            state.note_failure(
                &target.provider.id,
                &target.provider,
                401,
                "Provider 没有可用账户或密钥",
            );
            last_failure = Some((
                401,
                format!("Provider {} 没有可用账户或密钥", target.provider.id),
                target.provider.id.clone(),
            ));
            continue;
        }
        let provider_budget = (target.provider.max_retries as usize + 1).max(1);
        for account_index in 0..provider_budget {
            if attempt >= max_attempts {
                break;
            }
            attempt += 1;
            let (account_id, account_key) =
                providers::account_for(&target.provider, account_index, account_cursor);
            let prepared = providers::prepare(
                &target.provider,
                account_id,
                account_key,
                &target.upstream_model,
                Protocol::OpenAi,
                body.clone(),
                stream,
                attempt,
            );
            match send_upstream(&state, &prepared, stream, &request_id).await {
                Ok(response) => {
                    state.note_success(&target.provider.id, started.elapsed().as_millis() as i64);
                    plan.selected = target.model.clone();
                    if stream_cascade {
                        state.mark_route_cascade(&request_id, true, target_index > 0);
                    }
                    attempt_seq += 1;
                    state.record_route_attempt(
                        &request_id,
                        attempt_seq,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        target,
                        200,
                        "success",
                        started.elapsed().as_millis() as i64,
                        "",
                        if plan.mode == "auto" {
                            &plan.route_reason
                        } else {
                            ""
                        },
                    );
                    state.mark_route_selected(&request_id, &target.model, &target.provider.id);
                    if stream {
                        if prepared.upstream_protocol == Protocol::OpenAi {
                            let session_id = Uuid::new_v4().to_string();
                            let _ = state.db().create_stream(
                                &session_id,
                                &target.model,
                                &target.provider.id,
                                &providers::stream_request_summary(&body),
                                Protocol::OpenAi.as_str(),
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
                            return stream_openai(
                                state.clone(),
                                response,
                                session_id,
                                request_id,
                                target.model.clone(),
                                target.provider.id.clone(),
                                started,
                                prompt_estimate,
                                plan.clone(),
                            );
                        }
                        let session_id = Uuid::new_v4().to_string();
                        let _ = state.db().create_stream(
                            &session_id,
                            &target.model,
                            &target.provider.id,
                            &providers::stream_request_summary(&body),
                            Protocol::OpenAi.as_str(),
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
                        return bridge_stream(
                            state.clone(),
                            response,
                            prepared.upstream_protocol,
                            Protocol::OpenAi,
                            session_id,
                            request_id,
                            target.model.clone(),
                            target.provider.id.clone(),
                            started,
                            prompt_estimate,
                            Some(plan.clone()),
                        );
                    }
                    return complete_openai_nonstream(
                        state.clone(),
                        response,
                        request_id,
                        caller,
                        target.model.clone(),
                        target.provider.id.clone(),
                        prepared.upstream_protocol,
                        started,
                        prompt_estimate,
                        cache_key.clone(),
                        plan.clone(),
                    )
                    .await;
                }
                Err(failure) => {
                    state.note_failure(
                        &target.provider.id,
                        &target.provider,
                        failure.status,
                        &failure.message,
                    );
                    let _ = state.db().record_provider_event(
                        &request_id,
                        &target.provider.id,
                        &prepared.account_id,
                        &target.upstream_model,
                        "upstream_error",
                        failure.status as i64,
                        &failure.message,
                    );
                    last_failure = Some((
                        failure.status,
                        failure.message.clone(),
                        target.provider.id.clone(),
                    ));
                    attempt_seq += 1;
                    state.record_route_attempt(
                        &request_id,
                        attempt_seq,
                        if target_index == 0 {
                            "primary"
                        } else {
                            "fallback"
                        },
                        target,
                        failure.status as i64,
                        "upstream_error",
                        started.elapsed().as_millis() as i64,
                        &failure.message,
                        "",
                    );
                    if !failure.retryable {
                        // 上游明确拒绝（如 401/402/403）时，换账户重试没有意义，但分类路由的备用目标仍应尝试。
                        let 还有备用目标 = candidates
                            .iter()
                            .skip(target_index + 1)
                            .any(|候选| state.can_attempt(&候选.provider.id));
                        if 还有备用目标 {
                            break;
                        }
                        let error = providers::openai_error(
                            failure.status,
                            &failure.message,
                            "upstream_error",
                        );
                        request_record(
                            &state,
                            &request_id,
                            &caller,
                            &target.model,
                            &target.provider.id,
                            failure.status as i64,
                            started,
                            0,
                            stream,
                            0,
                            0,
                            &failure.message,
                        );
                        state.finish_route_plan(
                            &request_id,
                            "failure",
                            failure.status as i64,
                            started.elapsed().as_millis() as i64,
                            0,
                            0,
                            0,
                            &failure.message,
                        );
                        let mut response = (
                            StatusCode::from_u16(failure.status).unwrap_or(StatusCode::BAD_GATEWAY),
                            Json(error),
                        )
                            .into_response();
                        apply_route_headers(&mut response, &plan);
                        return response;
                    }
                    let backoff = failure.retry_after.unwrap_or(0).max(
                        (200u64.saturating_mul(1u64 << attempt.min(5))) + (attempt as u64 % 3) * 50,
                    );
                    sleep(Duration::from_millis(backoff.min(5000))).await;
                }
            }
        }
    }
    let (status, message, provider, error_code) = match last_failure {
        Some((status, message, provider)) => (status, message, provider, "all_providers_failed"),
        None => (
            503,
            "所有候选 Provider 正在冷却中（最近上游限流或失败），请稍后重试".to_string(),
            "cooldown".to_string(),
            "all_providers_cooling",
        ),
    };
    let http_status = if status == 429 || status == 503 {
        status
    } else {
        502
    };
    let error = providers::openai_error(
        http_status,
        &format!("所有候选 Provider 暂不可用: {message}"),
        error_code,
    );
    request_record(
        &state,
        &request_id,
        &caller,
        &requested,
        &provider,
        http_status as i64,
        started,
        0,
        stream,
        0,
        0,
        &message,
    );
    state.finish_route_plan(
        &request_id,
        if error_code == "all_providers_cooling" {
            "all_providers_cooling"
        } else {
            "failure"
        },
        http_status as i64,
        started.elapsed().as_millis() as i64,
        0,
        0,
        0,
        &message,
    );
    let mut response = (
        StatusCode::from_u16(http_status).unwrap_or(StatusCode::BAD_GATEWAY),
        Json(error),
    )
        .into_response();
    apply_route_headers(&mut response, &plan);
    response
}

