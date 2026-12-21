use crate::{
    actors::HubCommand,
    lifecycle::{Control, Lifecycle, Runtime, StopReason},
    operations::{Operation, router},
};
use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{Request, StatusCode},
};
use hanabi_protocol::UserId;
use sqlx::PgPool;
use std::{
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::mpsc;
use tower::ServiceExt;

pub(crate) struct Harness {
    pub control: Arc<Control>,
    pub operations: Arc<Mutex<Vec<Operation>>>,
    pub stops: mpsc::Receiver<StopReason>,
    task: tokio::task::JoinHandle<()>,
}
impl Harness {
    /// A harness with a store for the test database.
    pub async fn new(pool: PgPool) -> Self {
        let state = crate::state::LiveState::for_test(&pool).await.unwrap();
        Self::with_store(crate::store::Store::fixture(pool, state))
    }
    pub fn with_store(store: crate::store::Store) -> Self {
        let (hub, mut commands) = mpsc::channel(16);
        let (stop, stops) = mpsc::channel(1);
        let operations = Arc::new(Mutex::new(Vec::new()));
        let events = operations.clone();
        let task = tokio::spawn(async move {
            while let Some(command) = commands.recv().await {
                match command {
                    HubCommand::Operations { command, reply } => {
                        events.lock().unwrap().push(command);
                        let _ = reply.send(Ok(()));
                    }
                    HubCommand::Inspect(reply) => {
                        let _ = reply.send(Ok(()));
                    }
                    _ => {}
                }
            }
        });
        let control = Control::new(
            Lifecycle::new(tokio_util::sync::CancellationToken::new()),
            hub,
            Runtime {
                store,
                integrations: crate::integrations::IntegrationSlot::default(),
                info: Arc::new(crate::server_info::ServerInfo::new(
                    false,
                    "localhost",
                    None,
                )),
            },
            PathBuf::from(env!("CARGO_MANIFEST_DIR")),
            "test-commit".into(),
            stop,
        );
        control.lifecycle.activate();
        Self {
            control,
            operations,
            stops,
            task,
        }
    }
    pub async fn close(self) {
        self.control.lifecycle.drain().await;
        self.task.abort();
        let _ = self.task.await;
    }
}
async fn request(app: Router, path: &str, body: Option<&str>) -> (StatusCode, String) {
    let read = matches!(path.split('?').next(), Some("/metrics" | "/version"));
    let mut request = Request::builder()
        .method(if read { "GET" } else { "POST" })
        .uri(path)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(Body::from(body.unwrap_or("").to_owned()))
        .unwrap();
    request
        .extensions_mut()
        .insert(ConnectInfo("127.0.0.1:1234".parse::<SocketAddr>().unwrap()));
    let response = app.oneshot(request).await.unwrap();
    assert_eq!(response.headers()["cache-control"], "no-store");
    let status = response.status();
    (
        status,
        String::from_utf8(
            to_bytes(response.into_body(), 1024 * 1024)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap(),
    )
}
#[tokio::test]
async fn graceful_stop_is_loopback_only_and_rejects_repeated_requests() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let mut h = Harness::new(db.pool.clone()).await;
    let app = router(h.control.clone());
    for (peer, header) in [
        ("192.0.2.1:1234", None),
        ("127.0.0.1:1234", Some(("Origin", "http://localhost"))),
        ("127.0.0.1:1234", Some(("Host", "rebound.example:8081"))),
    ] {
        let mut builder = Request::builder().method("POST").uri("/gracefulStop");
        if let Some((name, value)) = header {
            builder = builder.header(name, value);
        }
        let mut request = builder.body(Body::empty()).unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo(peer.parse::<SocketAddr>().unwrap()));
        assert_eq!(
            app.clone().oneshot(request).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
    }
    assert!(h.stops.try_recv().is_err());
    let long = format!("/gracefulStop?message={}", "a".repeat(501));
    assert_eq!(
        request(app.clone(), &long, None).await.0,
        StatusCode::BAD_REQUEST
    );
    assert!(h.stops.try_recv().is_err());
    // A stop needs a reason, because the server stays down until someone starts it.
    for missing in ["/gracefulStop", "/gracefulStop?message=+"] {
        let (status, text) = request(app.clone(), missing, None).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{missing}");
        assert!(text.contains("message"), "{missing}: {text}");
    }
    assert!(h.stops.try_recv().is_err());
    assert_eq!(
        request(
            app.clone(),
            "/gracefulStop?message=+Upgrading+the+database.+",
            None
        )
        .await
        .0,
        StatusCode::OK
    );
    assert!(matches!(
        h.stops.recv().await,
        Some(StopReason::GracefulStop(message)) if message == "Upgrading the database."
    ));
    assert!(h.operations.lock().unwrap().is_empty());
    assert_eq!(
        request(app, "/gracefulStop?message=Again", None).await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    h.close().await;
}
#[tokio::test]
async fn loopback_routes_admission() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let h = Harness::new(db.pool.clone()).await;
    let app = router(h.control.clone());
    let (status, body) = request(app.clone(), "/version", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body.contains("test-commit"), "{body}");
    // Each command takes only its own parameters, and a body only if it reads one.
    for (path, body, expected) in [
        ("/version?verbose", None, "takes no parameters"),
        ("/gracefulStop?message=a&message=b", None, "more than once"),
        (
            "/ban?username=Alice",
            Some("username=Alice"),
            "takes no parameters",
        ),
        (
            "/ban",
            Some("username=Alice&reason=x"),
            "This URL takes: username",
        ),
    ] {
        let (status, text) = request(app.clone(), path, body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{path}");
        assert!(text.contains(expected), "{path}: {text}");
    }
    let mut with_body = Request::builder()
        .uri("/version")
        .body(Body::from("x"))
        .unwrap();
    with_body
        .extensions_mut()
        .insert(ConnectInfo("127.0.0.1:1234".parse::<SocketAddr>().unwrap()));
    assert_eq!(
        app.clone().oneshot(with_body).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    // A command that changes state takes only POST.
    let mut get_stop = Request::builder()
        .uri("/gracefulStop")
        .body(Body::empty())
        .unwrap();
    get_stop
        .extensions_mut()
        .insert(ConnectInfo("127.0.0.1:1234".parse::<SocketAddr>().unwrap()));
    assert_eq!(
        app.clone().oneshot(get_stop).await.unwrap().status(),
        StatusCode::METHOD_NOT_ALLOWED
    );
    for removed in ["/getLongTables", "/terminate?tableId=7"] {
        assert_eq!(
            request(app.clone(), removed, None).await.0,
            StatusCode::NOT_FOUND
        );
    }
    let mut browser = Request::builder()
        .method("POST")
        .uri("/gracefulStop")
        .header("Origin", "")
        .body(Body::empty())
        .unwrap();
    browser
        .extensions_mut()
        .insert(ConnectInfo("127.0.0.1:1234".parse::<SocketAddr>().unwrap()));
    assert_eq!(
        app.clone().oneshot(browser).await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
    let mut remote = Request::builder()
        .method("POST")
        .uri("/gracefulStop")
        .body(Body::empty())
        .unwrap();
    remote
        .extensions_mut()
        .insert(ConnectInfo("192.0.2.1:1234".parse::<SocketAddr>().unwrap()));
    assert_eq!(
        app.clone().oneshot(remote).await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
    h.control.lifecycle.drain().await;
    assert_eq!(
        request(app, "/gracefulStop?message=Upgrading", None)
            .await
            .0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    h.close().await;
}
#[tokio::test]
async fn moderation_uses_canonical_accounts_and_persists_ip_actions() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let user = db.user("Alice").await;
    let h = Harness::new(db.pool.clone()).await;
    let app = router(h.control.clone());
    assert_eq!(
        request(app.clone(), "/ban", Some("username=ALICE")).await.1,
        "success\n"
    );
    let banned: bool = sqlx::query_scalar!(
        "SELECT EXISTS(SELECT 1 FROM ip_restrictions r JOIN ip_restriction_types t ON t.id=r.restriction
         WHERE r.user_id=$1 AND t.name='ban') AS \"v!\"",
        user
    )
    .fetch_one(&db.pool)
    .await
    .unwrap();
    assert!(banned);
    assert!(
        request(app.clone(), "/ban", Some("username=Alice"))
            .await
            .1
            .contains("already banned")
    );
    assert_eq!(
        request(app.clone(), "/mute", Some("username=Alice"))
            .await
            .1,
        "success\n"
    );
    assert!(
        request(app.clone(), "/mute", Some("username=Alice"))
            .await
            .1
            .contains("already muted")
    );
    assert_eq!(
        request(app.clone(), "/ban", Some("")).await.0,
        StatusCode::BAD_REQUEST
    );
    assert!(
        request(app.clone(), "/ban", Some("username=Missing"))
            .await
            .1
            .contains("does not exist")
    );
    let (status, body) = request(app.clone(), "/metrics", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let metrics: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert!(metrics["database"]["totalConnections"].as_u64().unwrap() > 0);
    assert!(
        h.operations.lock().unwrap().iter().any(
            |o| matches!(o,Operation::Ban{user_id,..} if *user_id==UserId::new(user).unwrap())
        )
    );
    // The IP stays banned and muted after its account is deleted.
    assert_eq!(
        request(app.clone(), "/deleteUser", Some("username=alice"))
            .await
            .1,
        "Deleted the user \"Alice\" and their games: 0\n"
    );
    assert!(
        request(app.clone(), "/deleteUser", Some("username=Alice"))
            .await
            .1
            .contains("does not exist")
    );
    let kept = sqlx::query!(
        "SELECT COUNT(*) FILTER (WHERE t.name='ban') AS \"banned!\",
         COUNT(*) FILTER (WHERE t.name='mute') AS \"muted!\"
         FROM ip_restrictions r JOIN ip_restriction_types t ON t.id=r.restriction"
    )
    .fetch_one(&db.pool)
    .await
    .unwrap();
    assert_eq!((kept.banned, kept.muted), (1, 1));
    h.close().await;
    db.close().await;
}

#[tokio::test]
async fn metrics_report_actual_primary_and_archive_connection_budgets() -> anyhow::Result<()> {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return Ok(());
    };
    let result:anyhow::Result<()>=async{
    let options = db.pool.connect_options();
    let test_url = url::Url::parse(&std::env::var("HANABI_TEST_DATABASE_URL")?)?;
    let host = test_url
        .query_pairs()
        .find(|(key, _)| key == "host").map_or_else(|| options.get_host().to_owned(), |(_, value)| value.into_owned());
    let password = percent_encoding::percent_decode_str(test_url.password().unwrap_or(""))
        .decode_utf8()?
        .into_owned();
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let config = crate::config::Config::from_values(
        &root,
        &[
            ("SESSION_SECRET", "test".repeat(32)),
            ("DB_HOST", host),
            ("DB_PORT", options.get_port().to_string()),
            ("DB_USER", options.get_username().to_owned()),
            ("DB_PASSWORD", password),
            (
                "DB_NAME",
                options
                    .get_database()
                    .expect("disposable database")
                    .to_owned(),
            ),
        ]
        .into_iter()
        .map(|(key, value)| (key.into(), value))
        .collect(),
    )?;
    let store = crate::store::Store::connect(&config).await?;
    let h = Harness::with_store(store.clone());
    let (status, body) = request(router(h.control.clone()), "/metrics", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let report: serde_json::Value = serde_json::from_str(&body)?;
    for (pool, max) in [
        (
            &report["database"],
            u64::from(crate::store::PRIMARY_CONNECTIONS),
        ),
        (
            &report["lobbyDatabase"],
            u64::from(crate::store::LOBBY_READ_CONNECTIONS),
        ),
    ] {
        assert_eq!(pool["maxConnections"], max);
        assert!((1..=max).contains(&pool["totalConnections"].as_u64().unwrap()));
    }
    assert_eq!(
        store.lobby_reads.options().get_max_connections(),
        crate::store::LOBBY_READ_CONNECTIONS
    );
    let mut reader = store.lobby_reads.acquire().await?;
    #[expect(clippy::disallowed_methods, reason = "test SQL that sets up database state or failures directly")]
    let read_only: String = sqlx::query_scalar("SHOW default_transaction_read_only").fetch_one(&mut *reader).await?;
    assert_eq!(read_only, "on");
    let reader_pid: i32 = sqlx::query_scalar!("SELECT pg_backend_pid() AS \"v!\"").fetch_one(&mut *reader).await?;
    let slow_read = tokio::spawn(async move {
        sqlx::query!("SELECT pg_sleep(10)").execute(&mut *reader).await
    });
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            let running: bool = sqlx::query_scalar!("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND state='active' AND query='SELECT pg_sleep(10)') AS \"v!\"", reader_pid).fetch_one(&store.primary).await?;
            if running { return Ok::<_, sqlx::Error>(()); }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await??;
    store.cancel_lobby_reads().await?;
    let cancelled = tokio::time::timeout(Duration::from_millis(500), slow_read).await??
        .expect_err("Background read survived maintenance cancellation");
    assert_eq!(cancelled.as_database_error().and_then(sqlx::error::DatabaseError::code).as_deref(), Some("57014"));
    let usable: i32 = sqlx::query_scalar!("SELECT 1 AS \"v!\"").fetch_one(&store.primary).await?;
    assert_eq!(usable, 1, "Read cancellation interfered with the primary pool");
    h.close().await;
    store.close().await;
    Ok(())
    }.await;
    db.close().await;
    result
}
#[tokio::test]
async fn rename_follows_the_rules_of_new_names_postgres() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let alice = db.user("Alice").await;
    db.user("Bob").await;
    let h = Harness::new(db.pool.clone()).await;
    let app = router(h.control.clone());
    let rename = |body: &'static str| request(app.clone(), "/renameUser", Some(body));
    assert_eq!(
        rename("username=alice&newUsername=Alicia").await.1,
        "success\n"
    );
    // A connection keeps the name that it started with, so the account must connect again.
    assert!(
        h.operations.lock().unwrap().iter().any(
            |o| matches!(o, Operation::Rename { user_id } if *user_id == UserId::new(alice).unwrap())
        ),
        "The rename did not close the connections of the account"
    );
    let renamed = sqlx::query!(
        "SELECT username,normalized_username,lookalike_key FROM users WHERE id=$1",
        alice
    )
    .fetch_one(&db.pool)
    .await
    .unwrap();
    assert_eq!(
        (
            renamed.username.as_str(),
            renamed.normalized_username.as_str(),
            renamed.lookalike_key.as_str()
        ),
        ("Alicia", "alicia", "alicia")
    );
    // A new capitalization of the same name is not too similar to itself.
    assert_eq!(
        rename("username=Alicia&newUsername=ALICIA").await.1,
        "success\n"
    );
    // Another account cannot take a name that differs only in its capitalization.
    assert!(
        rename("username=Bob&newUsername=alicia")
            .await
            .1
            .contains("too similar")
    );
    assert!(
        rename("username=Bob&newUsername=..")
            .await
            .1
            .contains("reserved")
    );
    assert!(
        rename("username=Missing&newUsername=Carol")
            .await
            .1
            .contains("does not exist")
    );
    assert_eq!(rename("username=Bob").await.0, StatusCode::BAD_REQUEST);
    h.close().await;
    db.close().await;
}
