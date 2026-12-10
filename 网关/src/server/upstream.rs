// 由 server.rs 拆分：upstream
use super::*;

pub(crate) struct UpstreamFailure {
    pub(crate) status: u16,
    pub(crate) message: String,
    pub(crate) retryable: bool,
    pub(crate) retry_after: Option<u64>,
}

pub(crate) async fn send_upstream(
    state: &AppState,
    prepared: &Prepared,
    stream: bool,
    request_id: &str,
) -> Result<reqwest::Response, UpstreamFailure> {
    let provider = &prepared.provider;
    let mut builder = state
        .inner
        .http
        .request(reqwest::Method::POST, &prepared.url)
        .timeout(Duration::from_secs(provider.timeout_secs.max(5)))
        .header("content-type", "application/json");
    if stream {
        builder = builder.header("accept", "text/event-stream");
    } else {
        builder = builder.header("accept", "application/json");
    }
    let kind = prepared.provider_kind.as_str();
    if !prepared.account_key.is_empty() {
        match kind {
            "anthropic" => {
                builder = builder
                    .header("x-api-key", &prepared.account_key)
                    .header("anthropic-version", "2023-06-01");
            }
            "gemini" => {
                builder = builder.header("x-goog-api-key", &prepared.account_key);
            }
            _ => {
                builder =
                    builder.header("authorization", format!("Bearer {}", prepared.account_key));
            }
        }
    }
    for (name, value) in &provider.headers {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) {
            builder = builder.header(name, value);
        }
    }
    let response = match builder.json(&prepared.body).send().await {
        Ok(response) => response,
        Err(err) => {
            let message = format!("网络请求失败: {err}");
            let _ = state.db().record_provider_event(
                request_id,
                &prepared.provider_id,
                &prepared.account_id,
                &prepared.upstream_model,
                "network_error",
                0,
                &message,
            );
            return Err(UpstreamFailure {
                status: 502,
                message,
                retryable: true,
                retry_after: None,
            });
        }
    };
    let status = response.status();
    if status.is_success() {
        let _ = state.db().record_provider_event(
            request_id,
            &prepared.provider_id,
            &prepared.account_id,
            &prepared.upstream_model,
            "success",
            status.as_u16() as i64,
            "",
        );
        return Ok(response);
    }
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok());
    let body = response.text().await.unwrap_or_default();
    let message = format!(
        "Provider {} 返回 HTTP {}: {}",
        prepared.provider_id,
        status.as_u16(),
        body.chars().take(600).collect::<String>()
    );
    let retryable = status.as_u16() == 408
        || status.as_u16() == 425
        || status.as_u16() == 429
        || status.is_server_error();
    Err(UpstreamFailure {
        status: status.as_u16(),
        message,
        retryable,
        retry_after,
    })
}

