mod capture;
mod extract;
mod policy;
mod robots;

use std::sync::Arc;

use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Request, State, rejection::JsonRejection},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use include_dir::{Dir, include_dir};
use serde_json::json;

use capture::{Capturer, Request as CaptureRequest};

static APP: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../dist");

#[derive(Debug)]
pub enum CaptureError {
    Address,
    Private,
    Scope,
    Network,
    Redirect,
    Restricted,
    Robots,
    Rate,
    Limit,
    Format,
    Empty,
    Busy,
}

impl IntoResponse for CaptureError {
    fn into_response(self) -> Response {
        let (status, error) = match self {
            Self::Address => (
                StatusCode::BAD_REQUEST,
                "Enter a public website address beginning with https:// or http://.",
            ),
            Self::Private => (StatusCode::FORBIDDEN, "Only public websites can be saved."),
            Self::Scope => (
                StatusCode::FORBIDDEN,
                "The page points to another website. Paste the final address to approve that website.",
            ),
            Self::Network => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "The website could not be reached in time. Check the address and your connection.",
            ),
            Self::Redirect => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "The website redirected too many times.",
            ),
            Self::Restricted => (
                StatusCode::FORBIDDEN,
                "This page is unavailable or has restrictions on access or archiving.",
            ),
            Self::Robots => (
                StatusCode::FORBIDDEN,
                "This website does not allow PocketWeb to save that page.",
            ),
            Self::Rate => (
                StatusCode::TOO_MANY_REQUESTS,
                "This website is limiting requests. Try again later.",
            ),
            Self::Limit => (
                StatusCode::PAYLOAD_TOO_LARGE,
                "This page exceeds the download limit in Settings.",
            ),
            Self::Format => (
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "This address does not point to a supported web page.",
            ),
            Self::Empty => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "No readable text was available on this page.",
            ),
            Self::Busy => (
                StatusCode::CONFLICT,
                "PocketWeb is already saving a page. Try again when it finishes.",
            ),
        };
        (status, Json(json!({ "error": error }))).into_response()
    }
}

#[derive(Clone)]
struct AppState {
    authority: String,
    capture: Arc<Capturer>,
}

pub fn router(port: u16) -> Router {
    let state = AppState {
        authority: format!("127.0.0.1:{port}"),
        capture: Arc::default(),
    };
    Router::new()
        .route(
            "/api/health",
            get(|| async { Json(json!({ "app": "pocketweb", "status": "ok" })) }),
        )
        .route(
            "/api/capture",
            post(save).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route("/", get(static_root))
        .route("/*path", get(static_asset))
        .layer(middleware::from_fn_with_state(state.clone(), shield))
        .with_state(state)
}

async fn shield(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    if host != Some(state.authority.as_str()) {
        return StatusCode::MISDIRECTED_REQUEST.into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    for (name, value) in [
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cross-origin-resource-policy", "same-origin"),
        ("x-frame-options", "DENY"),
        (
            "content-security-policy",
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        ),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}

async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    request: Result<Json<CaptureRequest>, JsonRejection>,
) -> Response {
    let origin = format!("http://{}", state.authority);
    if headers.get("x-pocketweb") != Some(&HeaderValue::from_static("1"))
        || headers
            .get(header::ORIGIN)
            .is_some_and(|value| value != origin.as_str())
        || headers
            .get("sec-fetch-site")
            .is_some_and(|value| value != "same-origin" && value != "none")
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(Json(request)) = request else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Invalid capture request." })),
        )
            .into_response();
    };
    match state.capture.run(request).await {
        Ok(capture) => Json(capture).into_response(),
        Err(error) => error.into_response(),
    }
}

async fn static_root() -> Response {
    serve("index.html")
}

async fn static_asset(axum::extract::Path(path): axum::extract::Path<String>) -> Response {
    if path
        .split('/')
        .any(|piece| piece == ".." || piece == "." || piece.is_empty() || piece.contains('\\'))
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    serve(&path)
}

fn serve(path: &str) -> Response {
    let Some(file) = APP.get_file(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let kind = match path.rsplit('.').next().unwrap_or_default() {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "webp" => "image/webp",
        "webmanifest" => "application/manifest+json",
        _ => "application/octet-stream",
    };
    let cache = if path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    (
        [
            (header::CONTENT_TYPE, HeaderValue::from_static(kind)),
            (header::CACHE_CONTROL, HeaderValue::from_static(cache)),
        ],
        Body::from(file.contents()),
    )
        .into_response()
}
