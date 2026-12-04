use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use tower::ServiceExt;

const PORT: u16 = 4317;

fn client(path: &str, host: &str) -> axum::http::request::Builder {
    Request::builder().uri(path).header("host", host)
}

#[tokio::test]
async fn serves_the_app_and_security_headers_over_loopback() {
    let response = pocketweb::router(PORT)
        .oneshot(client("/", "127.0.0.1:4317").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["x-frame-options"], "DENY");
    assert!(
        response.headers()["content-security-policy"]
            .to_str()
            .unwrap()
            .contains("default-src 'none'")
    );
    let body = to_bytes(response.into_body(), 16384).await.unwrap();
    assert!(std::str::from_utf8(&body).unwrap().contains("PocketWeb"));
}

#[tokio::test]
async fn rejects_foreign_hosts_and_origins() {
    let get = |host| {
        Request::builder()
            .uri("/api/health")
            .header("host", host)
            .body(Body::empty())
            .unwrap()
    };
    assert_eq!(
        pocketweb::router(PORT)
            .oneshot(get("example.org"))
            .await
            .unwrap()
            .status(),
        StatusCode::MISDIRECTED_REQUEST
    );
    let post = client("/api/capture", "127.0.0.1:4317")
        .method("POST")
        .header("content-type", "application/json")
        .header("x-pocketweb", "1")
        .header("origin", "https://example.org")
        .body(Body::from(
            r#"{"url":"https://example.org","images":false,"maxBytes":1048576}"#,
        ))
        .unwrap();
    assert_eq!(
        pocketweb::router(PORT)
            .oneshot(post)
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn checks_the_address_before_any_network_requests() {
    let post = client("/api/capture", "127.0.0.1:4317")
        .method("POST")
        .header("content-type", "application/json")
        .header("x-pocketweb", "1")
        .header("origin", "http://127.0.0.1:4317")
        .body(Body::from(
            r#"{"url":"http://127.0.0.1","images":false,"maxBytes":1048576}"#,
        ))
        .unwrap();
    let response = pocketweb::router(PORT).oneshot(post).await.unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    let body = to_bytes(response.into_body(), 1024).await.unwrap();
    assert!(
        std::str::from_utf8(&body)
            .unwrap()
            .contains("Only public websites")
    );
}

#[tokio::test]
async fn static_paths_and_large_requests_stay_bounded() {
    let request = client("/%2e%2e/Cargo.toml", "127.0.0.1:4317")
        .body(Body::empty())
        .unwrap();
    assert_eq!(
        pocketweb::router(PORT)
            .oneshot(request)
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );
    let post = client("/api/capture", "127.0.0.1:4317")
        .method("POST")
        .header("content-type", "application/json")
        .header("x-pocketweb", "1")
        .body(Body::from(" ".repeat(17_000)))
        .unwrap();
    assert!(
        pocketweb::router(PORT)
            .oneshot(post)
            .await
            .unwrap()
            .status()
            .is_client_error()
    );
}
