// 由 server.rs 拆分：context_tools
use super::*;

pub(crate) fn normalize_context_scope(raw: &str) -> Result<String, Response> {
    let value = raw.trim();
    match value {
        "workspace" | "default" => return Ok("workspace:default".to_string()),
        _ => {}
    }
    let (kind, name) = value.split_once(':').unwrap_or((value, ""));
    if !matches!(kind, "workspace" | "skill" | "plugin") {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"ok":false,"error":{"message":"上下文 scope 只能是 workspace、skill 或 plugin"}})),
        )
            .into_response());
    }
    if kind != "workspace" && name.trim().is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(json!({"ok":false,"error":{"message":"skill/plugin scope 必须带名称，例如 skill:filesystem"}})),
        )
            .into_response());
    }
    Ok(if kind == "workspace" {
        "workspace:default".to_string()
    } else {
        format!("{kind}:{}", name.trim())
    })
}

pub(crate) fn context_path_error(message: &str) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({"ok":false,"error":{"message":message}})),
    )
        .into_response()
}

pub(crate) async fn context_get_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((scope, key)): AxumPath<(String, String)>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let scope = match normalize_context_scope(&scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    match state.context_get(&scope, key.trim()) {
        Some(value) => {
            Json(json!({"ok":true,"scope":scope,"key":key,"value":value})).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(
                json!({"ok":false,"scope":scope,"key":key,"error":{"message":"上下文 key 不存在"}}),
            ),
        )
            .into_response(),
    }
}

pub(crate) async fn context_put_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((scope, key)): AxumPath<(String, String)>,
    Json(value): Json<Value>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let scope = match normalize_context_scope(&scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    state.context_put(&scope, key.trim(), value.clone());
    Json(json!({"ok":true,"scope":scope,"key":key,"value":value})).into_response()
}

pub(crate) async fn context_delete_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath((scope, key)): AxumPath<(String, String)>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let scope = match normalize_context_scope(&scope) {
        Ok(scope) => scope,
        Err(response) => return response,
    };
    let removed = state.context_delete(&scope, key.trim());
    Json(json!({"ok":true,"scope":scope,"key":key,"removed":removed})).into_response()
}

#[derive(Deserialize)]
pub(crate) struct ContextResolveQuery {
    #[serde(default)]
    pub(crate) skill: String,
    #[serde(default)]
    pub(crate) plugin: String,
}

pub(crate) async fn context_resolve_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(key): AxumPath<String>,
    Query(query): Query<ContextResolveQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    if key.trim().is_empty() {
        return context_path_error("上下文 key 不能为空");
    }
    let skill = if query.skill.trim().is_empty() {
        requested_skill(&headers)
    } else {
        Some(query.skill.trim().to_string())
    };
    match state.context_resolve(
        key.trim(),
        skill.as_deref(),
        Some(query.plugin.trim()).filter(|value| !value.is_empty()),
    ) {
        Some((scope, value)) => {
            Json(json!({"ok":true,"key":key,"scope":scope,"value":value})).into_response()
        }
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({"ok":false,"key":key,"error":{"message":"三级上下文中没有该 key"}})),
        )
            .into_response(),
    }
}

pub(crate) async fn list_tools(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(response) = authenticate(&state, &headers, "plugins") {
        return response;
    }
    if let Err(err) = state.plugins.ensure_started().await {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"error": {"message": err.to_string(), "type": "plugin_unavailable"}})),
        )
            .into_response();
    }
    let tools = state.plugins.tools();
    let openai_tools: Vec<Value> = tools
        .iter()
        .map(|tool| {
            json!({
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.input_schema
                },
                "x-xiaom-risk": tool.risk,
                "x-xiaom-plugin": tool.plugin_id
            })
        })
        .collect();
    Json(json!({"object":"list","data":tools,"tools":openai_tools})).into_response()
}

#[derive(Deserialize)]
pub(crate) struct ToolCallBody {
    pub(crate) tool: String,
    #[serde(default)]
    pub(crate) arguments: Value,
    #[serde(default)]
    pub(crate) approved: bool,
    #[serde(default)]
    pub(crate) skill: String,
}

pub(crate) async fn call_tool(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<ToolCallBody>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "plugins") {
        return response;
    }
    // 公开工具接口不接受调用方自证审批；审批只能走控制面。
    execute_tool(state, body, false).await
}

pub(crate) async fn execute_tool(state: AppState, body: ToolCallBody, allow_approval: bool) -> Response {
    let approved = allow_approval && body.approved;
    let requires_approval = state.config().plugins.approval_required.iter().any(|item| {
        let item = item.trim();
        body.tool == item
            || body
                .tool
                .strip_prefix(item)
                .is_some_and(|rest| rest.starts_with('.'))
    });
    if requires_approval && !allow_approval {
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "ok": false,
                "approval_required": true,
                "error": {
                    "message": "该工具需要审批，请从主程序审批后经控制面执行",
                    "type": "approval_required"
                }
            })),
        )
            .into_response();
    }
    let request_id = state.next_request_id();
    let started = Instant::now();
    match state
        .plugins
        .call_tool(&body.tool, body.arguments, approved, &request_id)
        .await
    {
        Ok(result) => {
            let plugin_id = body
                .tool
                .split_once('.')
                .map(|(prefix, _)| prefix)
                .unwrap_or("tool");
            state.context_put(
                &format!("plugin:{plugin_id}"),
                "last_result",
                result.clone(),
            );
            if !body.skill.trim().is_empty() {
                state.context_put(
                    &format!("skill:{}", body.skill.trim()),
                    "last_result",
                    result.clone(),
                );
            }
            state.context_put("workspace:default", "last_tool_result", result.clone());
            let _ = state.db().record_plugin_call(
                &request_id,
                &body.tool,
                &body.tool,
                approved,
                "ok",
                started.elapsed().as_millis() as i64,
                "",
            );
            Json(json!({"ok": true, "request_id": request_id, "result": result})).into_response()
        }
        Err(err) => {
            let message = err.to_string();
            let approval = message.starts_with("APPROVAL_REQUIRED");
            let _ = state.db().record_plugin_call(
                &request_id,
                &body.tool,
                &body.tool,
                approved,
                if approval {
                    "approval_required"
                } else {
                    "error"
                },
                started.elapsed().as_millis() as i64,
                &message,
            );
            let status = if approval {
                StatusCode::CONFLICT
            } else {
                StatusCode::BAD_REQUEST
            };
            (
                status,
                Json(json!({
                    "ok": false,
                    "request_id": request_id,
                    "approval_required": approval,
                    "error": {"message": message, "type": if approval {"approval_required"} else {"tool_error"}}
                })),
            )
                .into_response()
        }
    }
}

