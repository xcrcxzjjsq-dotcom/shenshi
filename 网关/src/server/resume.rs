// 由 server.rs 拆分：resume
use super::*;

/// 给每个 SSE 网络分片补一个标准 `id:`。
/// 同一分片内如果包含多个事件，SSE 规范会让后续事件继承这个 id；
/// 续传时按 seq 去重，正好把这一批事件当作一个原子批次。
pub(crate) fn 带序号(seq: i64, bytes: &[u8]) -> Bytes {
    let raw = String::from_utf8_lossy(bytes);
    if raw.starts_with("id:") {
        return Bytes::copy_from_slice(bytes);
    }
    Bytes::from(format!("id: {seq}\n{raw}"))
}

#[derive(Deserialize)]
pub(crate) struct ResumeQuery {
    #[serde(default)]
    pub(crate) from_seq: i64,
}

pub(crate) async fn resume_stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<String>,
    Query(query): Query<ResumeQuery>,
) -> Response {
    if let Err(response) = authenticate(&state, &headers, "chat") {
        return response;
    }
    let session = match state.db().get_stream_session(&id) {
        Ok(Some(session)) => session,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(providers::openai_error(404, "断点会话不存在", "not_found")),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(providers::openai_error(500, &err.to_string(), "db_error")),
            )
                .into_response();
        }
    };
    let chunks = match state.db().get_stream_chunks(&id, query.from_seq) {
        Ok(chunks) => chunks,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(providers::openai_error(500, &err.to_string(), "db_error")),
            )
                .into_response();
        }
    };
    let active = state.live_stream(&id);
    let protocol = session.protocol.clone();
    let status = session.status.clone();
    let task_status = status.clone();
    let (tx, rx) = mpsc::channel::<Result<Bytes, io::Error>>(128);
    let mut last_seq = query.from_seq;
    tokio::spawn(async move {
        let mut saw_done = false;
        for chunk in chunks {
            last_seq = last_seq.max(chunk.seq);
            let mut event = chunk.event;
            if !event.ends_with("\n\n") {
                event.push_str("\n\n");
            }
            if event.contains("[DONE]") {
                saw_done = true;
            }
            let numbered = 带序号(last_seq, event.as_bytes());
            if tx.send(Ok(numbered)).await.is_err() {
                return;
            }
        }
        if let Some(mut receiver) = active.map(|sender| sender.subscribe()) {
            loop {
                match receiver.recv().await {
                    Ok((seq, bytes)) => {
                        if seq <= last_seq {
                            continue;
                        }
                        last_seq = seq;
                        let raw = String::from_utf8_lossy(&bytes);
                        if raw.contains("[DONE]") {
                            saw_done = true;
                        }
                        let numbered = 带序号(seq, &bytes);
                        if tx.send(Ok(numbered)).await.is_err() {
                            return;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
        if protocol == "openai" && !saw_done && task_status == "completed" {
            let done = Bytes::from("data: [DONE]\n\n");
            let _ = tx.send(Ok(带序号(last_seq + 1, &done))).await;
        }
    });
    let mut response = Response::new(Body::from_stream(ReceiverStream::new(rx)));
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
        HeaderValue::from_str(&id).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response.headers_mut().insert(
        "x-xiaom-session-status",
        HeaderValue::from_str(&status).unwrap_or_else(|_| HeaderValue::from_static("")),
    );
    response
}

