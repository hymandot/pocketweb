use std::{io, net::Ipv4Addr, process::Command, time::Duration};

#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() -> io::Result<()> {
    let mut args = std::env::args().skip(1);
    let mut port = 4317;
    let mut open = false;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--open" => open = true,
            "--version" => {
                println!("PocketWeb {}", env!("CARGO_PKG_VERSION"));
                return Ok(());
            }
            "--port" => {
                port = args
                    .next()
                    .and_then(|value| value.parse::<u16>().ok())
                    .ok_or_else(|| io::Error::other("Enter a valid local port."))?;
            }
            _ => return Err(io::Error::other("Use pocketweb [--open] [--port PORT].")),
        }
    }
    let listener = match tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await {
        Ok(listener) => listener,
        Err(error)
            if open && error.kind() == io::ErrorKind::AddrInUse && is_running(port).await =>
        {
            return open_browser(&format!("http://127.0.0.1:{port}"));
        }
        Err(error) => return Err(error),
    };
    let port = listener.local_addr()?.port();
    let address = format!("http://127.0.0.1:{port}");
    println!("PocketWeb is ready at {address}");
    if open && let Err(error) = open_browser(&address) {
        eprintln!("Open {address} in your browser. {error}");
    }
    axum::serve(listener, pocketweb::router(port)).await
}

async fn is_running(port: u16) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(1))
        .build()
    else {
        return false;
    };
    let Ok(response) = client
        .get(format!("http://127.0.0.1:{port}/api/health"))
        .send()
        .await
    else {
        return false;
    };
    const HEALTH: &[u8] = br#"{"app":"pocketweb","status":"ok"}"#;
    if !response.status().is_success() || response.content_length() != Some(HEALTH.len() as u64) {
        return false;
    }
    response
        .bytes()
        .await
        .is_ok_and(|body| body.as_ref() == HEALTH)
}

fn open_browser(url: &str) -> io::Result<()> {
    #[cfg(target_os = "linux")]
    let command = ("xdg-open", vec![url]);
    #[cfg(target_os = "macos")]
    let command = ("open", vec![url]);
    #[cfg(target_os = "windows")]
    let command = ("rundll32", vec!["url.dll,FileProtocolHandler", url]);
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    let command = ("xdg-open", vec![url]);
    Command::new(command.0).args(command.1).spawn()?;
    Ok(())
}
