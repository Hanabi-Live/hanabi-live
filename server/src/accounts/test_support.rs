use sqlx::{Connection, Executor, PgConnection, PgPool, postgres::PgConnectOptions};
use std::{
    str::FromStr,
    sync::atomic::{AtomicU64, Ordering},
};

/// The variants that the tests use, which the engine's tests share.
#[path = "../../engine/tests/support/test_variants.rs"]
#[expect(dead_code, reason = "The server's tests use only some of the helpers.")]
pub(crate) mod test_variants;

static DATABASE_ID: AtomicU64 = AtomicU64::new(0);
const DEFAULT_MAX_CONNECTIONS: u32 = 6;

pub struct TestDb {
    pub pool: PgPool,
    admin: PgConnection,
    name: String,
}

impl TestDb {
    pub async fn create() -> Option<Self> {
        Self::with_max_connections(DEFAULT_MAX_CONNECTIONS).await
    }

    pub async fn with_max_connections(max_connections: u32) -> Option<Self> {
        let Ok(url) = std::env::var("HANABI_TEST_DATABASE_URL") else {
            eprintln!("Skipping disposable PostgreSQL test; set HANABI_TEST_DATABASE_URL.");
            return None;
        };
        let options = PgConnectOptions::from_str(&url).unwrap();
        assert!(
            options.get_host().starts_with('/')
                || matches!(options.get_host(), "localhost" | "127.0.0.1" | "::1"),
            "Tests require a disposable local PostgreSQL instance"
        );
        let mut admin = PgConnection::connect_with(&options).await.unwrap();
        let name = format!(
            "hanabi_test_{}_{}",
            std::process::id(),
            DATABASE_ID.fetch_add(1, Ordering::Relaxed)
        );
        #[expect(
            clippy::disallowed_methods,
            reason = "a database name cannot be a bound parameter"
        )]
        admin
            .execute(sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "CREATE DATABASE {name}"
            ))))
            .await
            .unwrap();
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(max_connections)
            .connect_with(options.database(&name))
            .await
            .unwrap();
        crate::migrations::apply(&mut pool.acquire().await.unwrap())
            .await
            .unwrap();
        // The engine is shared by every test database, so each one records the test variants with
        // the engine's IDs. A test can then use them by name, and the variants that a test creates
        // take IDs after them.
        let variants = test_variants::test_variants();
        let ids: Vec<i32> = variants
            .iter()
            .map(|variant| i32::try_from(variant.id).unwrap())
            .collect();
        let recipes: Vec<&str> = variants
            .iter()
            .map(|variant| variant.recipe.as_str())
            .collect();
        sqlx::query!(
            "INSERT INTO variants (id, recipe)
             SELECT id, recipe FROM UNNEST($1::integer[], $2::text[]) AS test(id, recipe)
             ON CONFLICT DO NOTHING",
            &ids,
            &recipes as &[&str]
        )
        .execute(&pool)
        .await
        .unwrap();
        // Games refer to the variants, which the server records at startup.
        crate::variants::record_variants(&pool).await.unwrap();
        Some(Self { pool, admin, name })
    }

    pub async fn user(&self, name: &str) -> i32 {
        sqlx::query_scalar!(
            "INSERT INTO users(username,normalized_username,lookalike_key,password_hash,last_ip)
             VALUES($1,$2,$2,'test-password-hash','127.0.0.1') RETURNING id",
            name,
            super::normalize_username(name)
        )
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    /// Creates an account for each name, in order, and returns their IDs. In a new database, the
    /// IDs are 1, 2, and so on.
    pub async fn users(&self, names: &[&str]) -> Vec<i32> {
        let mut ids = Vec::with_capacity(names.len());
        for name in names {
            ids.push(self.user(name).await);
        }
        ids
    }

    pub async fn close(mut self) {
        self.pool.close().await;
        #[expect(
            clippy::disallowed_methods,
            reason = "a database name cannot be a bound parameter"
        )]
        self.admin
            .execute(sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                "DROP DATABASE {} WITH (FORCE)",
                self.name
            ))))
            .await
            .unwrap();
        self.admin.close().await.unwrap();
    }
}

/// The address of a request from the server's own machine.
pub const LOCAL_PEER: &str = "127.0.0.1:1234";

/// Sends `request` to `app`, and returns the response's status, headers and body.
pub async fn send(
    app: &axum::Router,
    request: axum::http::Request<axum::body::Body>,
) -> (axum::http::StatusCode, axum::http::HeaderMap, String) {
    use tower::ServiceExt;
    let response = app.clone().oneshot(request).await.unwrap();
    let (status, headers) = (response.status(), response.headers().clone());
    let body = axum::body::to_bytes(response.into_body(), 4 * 1024 * 1024)
        .await
        .unwrap();
    (status, headers, String::from_utf8(body.to_vec()).unwrap())
}

/// Sends `request` to `app` from `peer`, such as `LOCAL_PEER`, as `send` does.
pub async fn send_from(
    app: &axum::Router,
    mut request: axum::http::Request<axum::body::Body>,
    peer: &str,
) -> (axum::http::StatusCode, axum::http::HeaderMap, String) {
    request.extensions_mut().insert(axum::extract::ConnectInfo(
        peer.parse::<std::net::SocketAddr>().unwrap(),
    ));
    send(app, request).await
}

#[tokio::test]
async fn cleanup_handles_late_backend_disconnect_without_touching_other_databases_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let other = TestDb::create().await.unwrap();
    let mut backend = PgConnection::connect_with(&db.pool.connect_options())
        .await
        .unwrap();
    db.close().await;
    assert!(backend.execute("SELECT 1").await.is_err());
    assert_eq!(
        sqlx::query_scalar!("SELECT 1 AS \"v!\"")
            .fetch_one(&other.pool)
            .await
            .unwrap(),
        1
    );
    other.close().await;
}
