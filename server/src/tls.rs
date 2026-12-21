use crate::config::Config;
use anyhow::{Context, Result, ensure};
use axum::{
    Router,
    extract::{Path, Request, State},
    http::{StatusCode, Uri, header, uri::Authority},
    middleware::{self, Next},
    response::{IntoResponse, Redirect, Response},
    routing::get,
};
use std::{collections::HashSet, path::PathBuf, sync::Arc};

/// The directory, under the server's root, of the files that answer ACME challenges.
pub const ACME_CHALLENGE_DIRECTORY: &str = "letsencrypt/.well-known/acme-challenge";

/// The host that redirects to the site's domain.
const WWW_HOST: &str = "www.hanab.live";

pub async fn configuration(
    config: &Config,
) -> Result<Option<axum_server::tls_rustls::RustlsConfig>> {
    // Optional HTTPS integrations also use Rustls when the HTTP listener is plain.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let Some(cert) = &config.tls_cert_file else {
        return Ok(None);
    };
    let key = config
        .tls_key_file
        .as_ref()
        .context("TLS private key is missing")?;
    Ok(Some(
        axum_server::tls_rustls::RustlsConfig::from_pem_file(cert, key)
            .await
            .context("Unable to load TLS certificate and private key")?,
    ))
}

/// Static services follow symlinks, so validate their roots before opening any listener.
pub fn validate_static_roots(config: &Config) -> Result<()> {
    let private_files = [Some(config.root.join(".env")), config.tls_key_file.clone()];
    let private: Vec<_> = private_files
        .into_iter()
        .flatten()
        .filter_map(|p| p.canonicalize().ok())
        .collect();
    for directory in [
        config.root.join("public"),
        config.root.join(ACME_CHALLENGE_DIRECTORY),
    ] {
        if !directory.exists() {
            continue;
        }
        let root = directory.canonicalize()?;
        let mut pending = vec![root.clone()];
        let mut visited = HashSet::new();
        while let Some(path) = pending.pop() {
            let canonical = path
                .canonicalize()
                .with_context(|| format!("Invalid static path: {}", path.display()))?;
            ensure!(
                !private.contains(&canonical),
                "A private configuration or TLS key file is reachable through static assets"
            );
            ensure!(
                canonical.file_name().is_none_or(|name| name != ".env"),
                "Environment files must not be reachable through static assets"
            );
            if canonical.is_dir() && visited.insert(canonical.clone()) {
                for entry in std::fs::read_dir(canonical)? {
                    pending.push(entry?.path());
                }
            }
        }
    }
    Ok(())
}

#[derive(Clone)]
struct RedirectState {
    origin: Arc<str>,
    acme: PathBuf,
}
fn https_origin(domain: &str, https_port: u16) -> String {
    let host = if domain.contains(':') {
        format!("[{domain}]")
    } else {
        domain.into()
    };
    if https_port == crate::config::HTTPS_PORT {
        format!("https://{host}")
    } else {
        format!("https://{host}:{https_port}")
    }
}

pub fn canonical_host_router(router: Router, domain: &str, https_port: u16) -> Router {
    if WWW_HOST.strip_prefix("www.") != Some(domain) {
        return router;
    }
    router.layer(middleware::from_fn_with_state(
        Arc::<str>::from(https_origin(domain, https_port)),
        canonical_host,
    ))
}

async fn canonical_host(State(origin): State<Arc<str>>, request: Request, next: Next) -> Response {
    let authority = request.uri().authority().cloned().or_else(|| {
        request
            .headers()
            .get(header::HOST)
            .and_then(|host| host.to_str().ok())
            .and_then(|host| host.parse::<Authority>().ok())
    });
    if authority.is_some_and(|authority| authority.host().eq_ignore_ascii_case(WWW_HOST)) {
        return Redirect::permanent(&format!(
            "{origin}{}",
            request
                .uri()
                .path_and_query()
                .map_or("/", |path| path.as_str())
        ))
        .into_response();
    }
    next.run(request).await
}

pub fn redirect_router(root: &std::path::Path, domain: &str, https_port: u16) -> Router {
    let origin = https_origin(domain, https_port);
    Router::new()
        .route("/.well-known/acme-challenge/{token}", get(challenge))
        .fallback(redirect)
        .with_state(RedirectState {
            origin: origin.into(),
            acme: root.join(ACME_CHALLENGE_DIRECTORY),
        })
}
async fn redirect(State(state): State<RedirectState>, uri: Uri) -> Response {
    (
        StatusCode::MOVED_PERMANENTLY,
        [(
            header::LOCATION,
            format!(
                "{}{}",
                state.origin,
                uri.path_and_query().map_or("/", |p| p.as_str())
            ),
        )],
    )
        .into_response()
}
async fn challenge(State(state): State<RedirectState>, Path(token): Path<String>) -> Response {
    if token.is_empty()
        || !token
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    let path = state.acme.join(token);
    let Ok(resolved) = tokio::fs::canonicalize(&path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(root) = tokio::fs::canonicalize(&state.acme).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !resolved.starts_with(root) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match tokio::fs::read(resolved).await {
        Ok(bytes) => ([(header::CONTENT_TYPE, "text/plain")], bytes).into_response(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            StatusCode::NOT_FOUND.into_response()
        }
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
#[cfg(test)]
pub(crate) fn fixture_root(label: &str) -> Result<PathBuf> {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join(format!("{label}-{:032x}", rand::random::<u128>()));
    std::fs::create_dir_all(&root)?;
    Ok(root)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::{Method, Request},
    };
    use tower::ServiceExt;

    fn canonical_router(domain: &str, port: u16) -> Router {
        canonical_host_router(
            Router::new().fallback(|| async { "unchanged" }),
            domain,
            port,
        )
    }

    #[tokio::test]
    async fn www_requests_redirect_over_http1_and_http2() -> Result<()> {
        for host in ["www.hanab.live", "WWW.HANAB.LIVE"] {
            for http2 in [false, true] {
                let path = "/lobby/table/12?name=a%2Fb&return=%2F12";
                let request = if http2 {
                    Request::builder()
                        .version(axum::http::Version::HTTP_2)
                        .uri(format!("https://{host}{path}"))
                } else {
                    Request::builder().uri(path).header(header::HOST, host)
                };
                let response = canonical_router("hanab.live", 443)
                    .oneshot(request.body(Body::empty())?)
                    .await?;
                assert_eq!(response.status(), StatusCode::PERMANENT_REDIRECT);
                assert_eq!(
                    response.headers()[header::LOCATION],
                    format!("https://hanab.live{path}")
                );
                assert!(!response.headers().contains_key(header::SET_COOKIE));
            }
        }
        let response = canonical_router("hanab.live", 8443)
            .oneshot(
                Request::builder()
                    .method(Method::HEAD)
                    .uri("/game/12")
                    .header(header::HOST, "www.hanab.live:8443")
                    .body(Body::empty())?,
            )
            .await?;
        assert_eq!(response.status(), StatusCode::PERMANENT_REDIRECT);
        assert_eq!(
            response.headers()[header::LOCATION],
            "https://hanab.live:8443/game/12"
        );
        Ok(())
    }

    #[tokio::test]
    async fn www_sockets_and_background_requests_also_redirect() -> Result<()> {
        for request in [
            Request::builder().uri("/ws?version=42"),
            Request::builder().uri("/api/v1/identity/token"),
            Request::builder().method(Method::POST).uri("/login"),
            Request::builder()
                .uri("/public/main.js")
                .header("sec-fetch-mode", "no-cors"),
            Request::builder()
                .uri("/")
                .header(header::UPGRADE, "websocket"),
        ] {
            let response = canonical_router("hanab.live", 443)
                .oneshot(
                    request
                        .header(header::HOST, "www.hanab.live")
                        .body(Body::empty())?,
                )
                .await?;
            assert_eq!(response.status(), StatusCode::PERMANENT_REDIRECT);
        }
        Ok(())
    }

    #[tokio::test]
    async fn canonical_redirect_does_not_change_other_deployments_or_trust_arbitrary_hosts()
    -> Result<()> {
        for (domain, host) in [
            ("hanab.live", "hanab.live"),
            ("hanab.live", "hanab.live:443"),
            ("hanab.live", "evil.invalid"),
            ("hanab.live", "www.hanab.live.evil.invalid"),
            ("localhost", "www.hanab.live"),
            ("example.invalid", "www.hanab.live"),
        ] {
            let response = canonical_router(domain, 443)
                .oneshot(
                    Request::builder()
                        .uri("/lobby")
                        .header(header::HOST, host)
                        .body(Body::empty())?,
                )
                .await?;
            assert_eq!(response.status(), StatusCode::OK);
        }
        Ok(())
    }

    fn config(root: &std::path::Path) -> Config {
        Config::from_values(
            root,
            &[
                ("SESSION_SECRET", "x".repeat(128)),
                ("TLS_CERT_FILE", "cert.pem".into()),
                ("TLS_KEY_FILE", "key.pem".into()),
            ]
            .into_iter()
            .map(|(k, v)| (k.into(), v))
            .collect(),
        )
        .unwrap()
    }
    #[tokio::test]
    async fn tls_handshake_redirect_and_private_assets() -> Result<()> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let root = fixture_root("tls")?;
        let cert = rcgen::generate_simple_self_signed(vec!["localhost".into()])?;
        std::fs::write(root.join("cert.pem"), cert.cert.pem())?;
        std::fs::write(root.join("key.pem"), cert.signing_key.serialize_pem())?;
        let config = config(&root);
        let tls = configuration(&config).await?.context("TLS")?;
        let listener = std::net::TcpListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let address = listener.local_addr()?;
        let handle = axum_server::Handle::new();
        let server = tokio::spawn(
            axum_server::from_tcp_rustls(listener, tls)?
                .handle(handle.clone())
                .serve(
                    Router::new()
                        .route("/", get(|| async { "secure" }))
                        .into_make_service(),
                ),
        );
        let mut roots = rustls::RootCertStore::empty();
        roots.add(cert.cert.der().clone())?;
        let client = rustls::ClientConfig::builder_with_provider(Arc::new(
            rustls::crypto::aws_lc_rs::default_provider(),
        ))
        .with_safe_default_protocol_versions()?
        .with_root_certificates(roots)
        .with_no_client_auth();
        let stream = tokio::net::TcpStream::connect(address).await?;
        let mut stream = tokio_rustls::TlsConnector::from(Arc::new(client))
            .connect("localhost".try_into()?, stream)
            .await?;
        stream
            .write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
            .await?;
        let mut body = String::new();
        stream.read_to_string(&mut body).await?;
        ensure!(
            body.contains("200 OK") && body.contains("secure"),
            "TLS request failed"
        );
        handle.graceful_shutdown(Some(std::time::Duration::from_secs(2)));
        server.await??;
        std::fs::create_dir_all(root.join(ACME_CHALLENGE_DIRECTORY))?;
        std::fs::write(
            root.join(ACME_CHALLENGE_DIRECTORY).join("test_token"),
            "proof",
        )?;
        let router = redirect_router(&root, "localhost", address.port());
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/game/1?turn=4")
                    .header("Host", "evil.invalid")
                    .body(Body::empty())?,
            )
            .await?;
        ensure!(
            response.headers()["location"]
                == format!("https://localhost:{}/game/1?turn=4", address.port()),
            "Untrusted Host affected redirect"
        );
        let response = router
            .oneshot(
                Request::builder()
                    .uri("/.well-known/acme-challenge/test_token")
                    .body(Body::empty())?,
            )
            .await?;
        ensure!(
            to_bytes(response.into_body(), 1024).await? == "proof",
            "ACME token not served"
        );
        std::fs::create_dir(root.join("public"))?;
        std::fs::write(root.join("favicon.ico"), b"fixture favicon")?;
        std::os::unix::fs::symlink(root.join("favicon.ico"), root.join("public/favicon.ico"))?;
        validate_static_roots(&config)?;
        std::os::unix::fs::symlink(root.join("key.pem"), root.join("public/key"))?;
        ensure!(
            validate_static_roots(&config).is_err(),
            "Public symlink exposed private key"
        );
        std::fs::remove_dir_all(root)?;
        Ok(())
    }
}
