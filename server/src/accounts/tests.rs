use super::*;
use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use serde_json::{Value, json};
use tower::ServiceExt;

pub(super) fn config() -> AccountConfig {
    AccountConfig {
        secret: "synthetic-account-test-signing-key".into(),
        domain: "example.invalid".into(),
        use_tls: true,
        version: "42".into(),
        is_dev: false,
    }
}

/// A hub that carries out every operation at once, as when no one is connected.
pub(super) fn hub() -> mpsc::Sender<HubCommand> {
    let (sender, mut receiver) = mpsc::channel(1);
    tokio::spawn(async move {
        while let Some(command) = receiver.recv().await {
            if let HubCommand::Operations { reply, .. } = command {
                let _ = reply.send(Ok(()));
            }
        }
    });
    sender
}

pub(super) async fn request(
    app: &Router,
    method: &str,
    path: &str,
    body: &str,
    cookie: Option<&str>,
    json_body: bool,
) -> (StatusCode, HeaderMap, String) {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header(
            header::CONTENT_TYPE,
            if json_body {
                "application/json"
            } else {
                "application/x-www-form-urlencoded"
            },
        )
        .extension(ConnectInfo(
            "127.0.0.1:12345".parse::<SocketAddr>().unwrap(),
        ));
    if let Some(cookie) = cookie {
        request = request.header(header::COOKIE, cookie);
    }
    let response = app
        .clone()
        .oneshot(request.body(Body::from(body.to_owned())).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let body = String::from_utf8(
        to_bytes(response.into_body(), 65536)
            .await
            .unwrap()
            .to_vec(),
    )
    .unwrap();
    (status, headers, body)
}

async fn login_from(app: &Router, ip: &str, username: &str, password: &str) -> Response {
    let request = Request::builder()
        .method("POST")
        .uri("/login")
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .extension(ConnectInfo(SocketAddr::new(ip.parse().unwrap(), 12345)))
        .body(Body::from(format!(
            "username={username}&password={password}&version=42&createAccount=true"
        )))
        .unwrap();
    app.clone().oneshot(request).await.unwrap()
}

#[tokio::test]
async fn login_limit_blocks_guessing_before_hashing_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    let (attacker, player) = ("203.0.113.9", "203.0.113.10");
    assert_eq!(
        login_from(&app, player, "Alice", "correct").await.status(),
        StatusCode::OK
    );
    for _ in 0..3 {
        assert_eq!(
            login_from(&app, player, "Alice", "correct").await.status(),
            StatusCode::OK,
            "successful logins do not use up the limit"
        );
    }
    // The guesses go to more than one account, so that no account reaches its own limit.
    let others = ["Bob", "Cathy"];
    for name in others {
        assert_eq!(
            login_from(&app, player, name, "correct").await.status(),
            StatusCode::OK
        );
    }
    for index in 0..20 {
        let name = ["Alice", "Bob", "Cathy"][index % 3];
        assert_eq!(
            login_from(&app, attacker, name, "wrong").await.status(),
            StatusCode::UNAUTHORIZED
        );
    }
    let blocked = login_from(&app, attacker, "Alice", "correct").await;
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    let wait: u64 = blocked.headers()[header::RETRY_AFTER]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=900).contains(&wait));
    let body = to_bytes(blocked.into_body(), 1024).await.unwrap();
    assert!(String::from_utf8_lossy(&body).contains("Too many login attempts"));
    assert_eq!(
        login_from(&app, player, "Alice", "correct").await.status(),
        StatusCode::OK,
        "other addresses can still log in"
    );
    db.close().await;
}

#[tokio::test]
async fn failed_logins_make_unknown_clients_wait_but_not_the_owner_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let state = Accounts {
        pool: db.pool.clone(),
        config: config(),
        limits: rate_limit::LoginLimits::default(),
        hub: hub(),
    };
    let login = |ip: &'static str, password: &str, headers: &HeaderMap| {
        let headers = headers.clone();
        let request = LoginRequest {
            username: "Alice".into(),
            password: password.into(),
            version: Some(config().version),
            create_account: true,
            ..LoginRequest::default()
        };
        let state = &state;
        async move {
            login_inner(state, ip, &headers, request)
                .await
                .unwrap()
                .status()
        }
    };
    let unknown = HeaderMap::new();
    let owner = "198.18.1.1";
    let created = login_inner(
        &state,
        owner,
        &unknown,
        LoginRequest {
            username: "Alice".into(),
            password: "correct".into(),
            version: Some(config().version),
            create_account: true,
            ..LoginRequest::default()
        },
    )
    .await
    .unwrap();
    assert_eq!(created.status(), StatusCode::OK);
    // The owner's browser keeps the cookies of the sign-in.
    let cookies = created
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|value| value.to_str().unwrap().split(';').next().unwrap())
        .collect::<Vec<_>>()
        .join("; ");
    let mut known = HeaderMap::new();
    known.insert(header::COOKIE, cookies.parse().unwrap());

    // The guesses come from more than one address, so that no address reaches its own limit.
    let guess = |password: &'static str| login("198.18.2.1", password, &unknown);
    for _ in 0..10 {
        assert_eq!(guess("wrong").await, StatusCode::UNAUTHORIZED);
    }
    assert_eq!(guess("wrong").await, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(
        login("198.18.2.2", "correct", &unknown).await,
        StatusCode::TOO_MANY_REQUESTS,
        "an unknown client cannot keep guessing"
    );
    let wait = |pool: PgPool| async move {
        sqlx::query_scalar!(
            "SELECT EXTRACT(EPOCH FROM datetime_blocked_until - NOW())::float8 AS \"seconds!\"
             FROM login_failures"
        )
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    let first = wait(db.pool.clone()).await;
    assert!((50.0..=60.0).contains(&first), "{first}");

    // After the wait, the next group of failed logins doubles it.
    sqlx::query!("UPDATE login_failures SET datetime_blocked_until = NOW()")
        .execute(&db.pool)
        .await
        .unwrap();
    for _ in 0..10 {
        assert_eq!(
            login("198.18.2.3", "wrong", &unknown).await,
            StatusCode::UNAUTHORIZED
        );
    }
    let second = wait(db.pool.clone()).await;
    assert!((110.0..=120.0).contains(&second), "{second}");

    // The owner's browser is not held back, and its sign-in forgives the failed logins.
    assert_eq!(login(owner, "correct", &known).await, StatusCode::OK);
    assert_eq!(
        login("198.18.2.4", "correct", &unknown).await,
        StatusCode::OK
    );

    // A known browser has its own limit, so a copied cookie is no way around the wait.
    for _ in 0..rate_limit::DEVICE_LIMIT {
        assert_eq!(
            login(owner, "wrong", &known).await,
            StatusCode::UNAUTHORIZED
        );
    }
    assert_eq!(
        login(owner, "correct", &known).await,
        StatusCode::TOO_MANY_REQUESTS
    );
    db.close().await;
}

#[tokio::test]
async fn login_refused_for_password_work_does_not_count_against_the_account_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let state = Accounts {
        pool: db.pool.clone(),
        config: config(),
        limits: rate_limit::LoginLimits::default(),
        hub: hub(),
    };
    let login = |ip: &'static str, password: &'static str| {
        let request = LoginRequest {
            username: "Alice".into(),
            password: password.into(),
            version: Some(config().version),
            create_account: true,
            ..LoginRequest::default()
        };
        let state = &state;
        async move { login_inner(state, ip, &HeaderMap::new(), request).await }
    };
    assert_eq!(
        login("198.18.3.1", "correct").await.unwrap().status(),
        StatusCode::OK
    );
    // This address has no password checks left.
    let busy = "198.18.3.2";
    while rate_limit::charge_password_work(busy).is_ok() {}
    for _ in 0..20 {
        let refused = login(busy, "wrong").await.unwrap_err();
        assert!(refused.is::<TooMuchPasswordWork>());
    }
    let wait = sqlx::query_scalar!(
        "SELECT EXTRACT(EPOCH FROM datetime_blocked_until - NOW())::float8 AS \"seconds!\"
             FROM login_failures"
    )
    .fetch_optional(&db.pool)
    .await
    .unwrap();
    assert_eq!(wait, None, "no password was checked");
    assert_eq!(
        login("198.18.3.3", "correct").await.unwrap().status(),
        StatusCode::OK,
        "the account does not make other clients wait"
    );
    db.close().await;
}

#[tokio::test]
async fn login_requires_matching_release_sha_or_bot_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let version = "a".repeat(40);
    let app = router(
        db.pool.clone(),
        AccountConfig {
            version: version.clone(),
            ..config()
        },
        hub(),
    );
    for submitted in [format!("version={version}"), "client=bot".into()] {
        let (status, _, _) = request(
            &app,
            "POST",
            "/login",
            &format!("username=Alice&password=test&{submitted}&createAccount=true"),
            None,
            false,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
    }
    let is_bot = |name: &'static str| {
        sqlx::query_scalar!("SELECT is_bot FROM users WHERE username=$1", name).fetch_one(&db.pool)
    };
    assert!(
        is_bot("Alice").await.unwrap(),
        "a bot login flags an existing account"
    );
    let bob = "username=Bob&password=test&client=bot&createAccount=true";
    let (status, _, _) = request(&app, "POST", "/login", bob, None, false).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        is_bot("Bob").await.unwrap(),
        "a bot login flags a new account"
    );
    let cathy = format!("username=Cathy&password=test&version={version}&createAccount=true");
    let (status, _, _) = request(&app, "POST", "/login", &cathy, None, false).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        !is_bot("Cathy").await.unwrap(),
        "a client login does not flag an account"
    );
    let alice = format!("username=Alice&password=test&version={version}");
    let (status, headers, body) = request(&app, "POST", "/login", &alice, None, false).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(body.contains(BOT_ACCOUNT), "{body}");
    assert!(
        headers.get(header::SET_COOKIE).is_none(),
        "a refused login gets no session"
    );
    let (status, headers, body) = request(
        &app,
        "POST",
        "/login",
        "username=Alice&password=test&client=app",
        None,
        false,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "an app cannot sign in to a bot"
    );
    assert!(body.contains(BOT_ACCOUNT), "{body}");
    assert!(headers.get(header::SET_COOKIE).is_none());
    let dana = "username=Dana&password=test&client=app&createAccount=true";
    let (status, _, _) = request(&app, "POST", "/login", dana, None, false).await;
    assert_eq!(status, StatusCode::OK, "an app sends no version");
    assert!(
        !is_bot("Dana").await.unwrap(),
        "an app login does not flag an account"
    );
    for submitted in ["b".repeat(40), "42".into(), version[..12].into()] {
        let (status, _, body) = request(
            &app,
            "POST",
            "/login",
            &format!("username=Alice&password=test&version={submitted}&createAccount=true"),
            None,
            false,
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert!(body.contains("outdated version"));
        assert!(body.contains(&version));
        let payload: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(
            payload["code"],
            hanabi_protocol::NoticeCode::OutdatedClient.name()
        );
    }
    db.close().await;
}

#[test]
fn client_version_validation_rejects_missing_versions() {
    let error = validate_client_version("", "42").unwrap_err();
    assert!(error.contains("perform a refresh"));
    assert!(error.contains("unknown"));
    assert!(validate_client_version("", "").is_err());
    let error = validate_client_version("old", "current").unwrap_err();
    assert!(error.contains("You are on: old\n"));
    assert!(error.contains("The latest: current\n"));
}

#[tokio::test]
async fn accounts_without_password_hash_require_reset_before_login_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let id = db.user("ResetRequired").await;
    sqlx::query!("UPDATE users SET password_hash=NULL WHERE id=$1", id)
        .execute(&db.pool)
        .await
        .unwrap();
    let app = router(db.pool.clone(), config(), hub());
    for extra in ["", "&newPassword=unverified"] {
        let (status, headers, body) = request(
            &app,
            "POST",
            "/login",
            &format!(
                "username=ResetRequired&password=anything&version=42&createAccount=true{extra}"
            ),
            None,
            false,
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert!(!headers.contains_key(header::SET_COOKIE));
        let error: Notice = serde_json::from_str(&body).unwrap();
        assert!(error.message.contains("requires a password reset"));
        assert_eq!(
            error.code,
            Some(hanabi_protocol::NoticeCode::PasswordResetRequired)
        );
    }
    let stored: Option<String> =
        sqlx::query_scalar!("SELECT password_hash FROM users WHERE id=$1", id)
            .fetch_one(&db.pool)
            .await
            .unwrap();
    assert!(stored.is_none());
    let reset = hash_password("127.0.0.1", "reset-password".into())
        .await
        .unwrap();
    sqlx::query!("UPDATE users SET password_hash=$2 WHERE id=$1", id, reset)
        .execute(&db.pool)
        .await
        .unwrap();
    let (status, headers, _) = request(
        &app,
        "POST",
        "/login",
        "username=ResetRequired&password=reset-password&version=42&createAccount=true",
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(headers.contains_key(header::SET_COOKIE));
    db.close().await;
}

#[tokio::test]
async fn native_accounts_http_and_identity_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    assert_eq!(
        request(&app, "GET", "/api/v1/identity/token", "", None, false)
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(
            &app,
            "POST",
            "/login",
            "username=Alice&password=old&version=bad&createAccount=true",
            None,
            false
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    let (status, headers, _) = request(
        &app,
        "POST",
        "/login",
        "username=Alice&password=old&version=42&createAccount=true",
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let header = headers[header::SET_COOKIE].to_str().unwrap();
    for required in [
        "HttpOnly",
        "SameSite=Strict",
        "Domain=example.invalid",
        "Secure",
        "Max-Age=31536000",
    ] {
        assert!(header.contains(required));
    }
    let cookie = header.split(';').next().unwrap();
    assert_eq!(
        request(
            &app,
            "GET",
            "/api/v1/identity/token",
            "",
            Some(cookie),
            false
        )
        .await
        .0,
        StatusCode::OK
    );
    let id: i32 = sqlx::query_scalar!("SELECT id FROM users WHERE username='Alice'")
        .fetch_one(&db.pool)
        .await
        .unwrap();
    assert_eq!(
        cookie::decode(
            cookie.split_once('=').unwrap().1,
            &config().secret,
            OffsetDateTime::now_utc().unix_timestamp()
        )
        .unwrap(),
        cookie::Session { id, version: 0 }
    );
    assert_eq!(
        request(
            &app,
            "POST",
            "/login",
            "username=Alice&password=wrong&version=42&createAccount=true",
            None,
            false
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    let (status, headers, _) = request(
        &app,
        "POST",
        "/login",
        "username=Alice&password=old&newPassword=new&client=app&createAccount=true",
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // A password change ends other sessions, but keeps the one that changed it. It also revokes
    // the identity token of the old sessions.
    assert_eq!(
        sqlx::query_scalar!(
            "SELECT COUNT(*) FROM user_identity_tokens WHERE user_id=$1",
            id
        )
        .fetch_one(&db.pool)
        .await
        .unwrap(),
        Some(0)
    );
    assert_eq!(
        request(
            &app,
            "GET",
            "/api/v1/identity/token",
            "",
            Some(cookie),
            false
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    let header = headers[header::SET_COOKIE].to_str().unwrap();
    let cookie = header.split(';').next().unwrap();
    assert_eq!(
        request(
            &app,
            "GET",
            "/api/v1/identity/token",
            "",
            Some(cookie),
            false
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        request(
            &app,
            "POST",
            "/login",
            "username=Alice&password=old&version=42&createAccount=true",
            None,
            false
        )
        .await
        .0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        request(
            &app,
            "POST",
            "/login",
            "username=Alice&password=new&version=42&createAccount=true",
            None,
            false
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        request(&app, "GET", "/api/v1/identity/token", "", None, false)
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    let (status, _, body) = request(
        &app,
        "GET",
        "/api/v1/identity/token",
        "",
        Some(cookie),
        false,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let token: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(token["username"], "Alice");
    assert_eq!(token["userId"], id);
    assert_eq!(token["token"].as_str().unwrap().len(), 128);
    let lookup = json!({"token":token["token"]}).to_string();
    let (status, _, body) = request(&app, "POST", "/api/v1/identity", &lookup, None, true).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap(),
        json!({"userId": id, "username": "Alice"})
    );
    let (_, _, body) = request(
        &app,
        "POST",
        "/api/v1/identity/token",
        "",
        Some(cookie),
        false,
    )
    .await;
    let replacement: Value = serde_json::from_str(&body).unwrap();
    assert_ne!(replacement["token"], token["token"]);
    assert_eq!(
        request(&app, "POST", "/api/v1/identity", &lookup, None, true)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    sqlx::query!(
        "UPDATE user_identity_tokens SET datetime_expires=NOW() WHERE user_id=$1",
        id
    )
    .execute(&db.pool)
    .await
    .unwrap();
    assert_eq!(
        request(
            &app,
            "POST",
            "/api/v1/identity",
            &json!({"token":replacement["token"]}).to_string(),
            None,
            true
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    for body in [
        "broken".to_owned(),
        json!({"token":null}).to_string(),
        json!({"token":""}).to_string(),
        json!({"token":replacement["token"],"username":"Alice"}).to_string(),
    ] {
        let (status, _, response) =
            request(&app, "POST", "/api/v1/identity", &body, None, true).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        serde_json::from_str::<Notice>(&response).unwrap();
    }
    sqlx::query!("INSERT INTO ip_restrictions(ip,restriction) SELECT '127.0.0.1',id FROM ip_restriction_types WHERE name='ban'")
        .execute(&db.pool)
        .await
        .unwrap();
    assert_eq!(
        request(
            &app,
            "POST",
            "/login",
            "username=Alice&password=new&version=42&createAccount=true",
            None,
            false
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        request(
            &app,
            "GET",
            "/api/v1/identity/token",
            "",
            Some(cookie),
            false
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let (status, headers, _) = request(&app, "POST", "/logout?dev", "", Some(cookie), false).await;
    assert_eq!(status, StatusCode::SEE_OTHER);
    assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    assert_eq!(headers[header::LOCATION], "/?dev");
    assert!(
        headers[header::SET_COOKIE]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    db.close().await;
}

fn set_cookies(headers: &HeaderMap) -> Vec<String> {
    headers
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|value| {
            value
                .to_str()
                .unwrap()
                .split(';')
                .next()
                .unwrap()
                .to_owned()
        })
        .collect()
}

#[test]
fn tabs_choose_among_signed_in_accounts() {
    let secret = &config().secret;
    let now = OffsetDateTime::now_utc().unix_timestamp();
    let alice = cookie::Session { id: 1, version: 0 };
    let bob = cookie::Session { id: 2, version: 1 };
    let old_bob = cookie::Session { id: 2, version: 0 };
    let [alice_cookie, bob_cookie, old_bob_cookie] =
        [alice, bob, old_bob].map(|session| cookie::encode(session, secret, now).unwrap());
    let headers = HeaderMap::from_iter([(
        header::COOKIE,
        format!(
            "hanabi.sid.2={old_bob_cookie}; hanabi.sid={bob_cookie}; hanabi.sid.1={alice_cookie}; hanabi.sid.3={bob_cookie}"
        )
        .parse()
        .unwrap(),
    )]);
    let id = |requested| session(&headers, secret, requested).map(|session| session.id);
    assert_eq!(id(None), Some(2));
    assert_eq!(id(Some(1)), Some(1));
    // The latest sign-in also covers its own account, and it is newer than the account's cookie.
    assert_eq!(session(&headers, secret, Some(2)), Some(bob));
    // A cookie must belong to the account named after it.
    assert_eq!(id(Some(3)), None);
    assert_eq!(id(Some(4)), None);
    for query in ["account=0", "account=x", "account="] {
        assert!(account_query(Some(query), &["account"]).is_err(), "{query}");
    }
}

#[tokio::test]
async fn cookie_for_a_missing_account_is_not_a_session_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    let session = cookie::Session {
        id: i32::MAX,
        version: 0,
    };
    let value = cookie::encode(
        session,
        &config().secret,
        OffsetDateTime::now_utc().unix_timestamp(),
    )
    .unwrap();
    let cookie = format!("hanabi.sid={value}");
    let (status, _, _) = request(
        &app,
        "GET",
        "/api/v1/identity/token",
        "",
        Some(&cookie),
        false,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    db.close().await;
}

#[tokio::test]
async fn tabs_sign_in_and_out_of_separate_accounts_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    let mut jar = Vec::new();
    let mut ids = Vec::new();
    for name in ["Alice", "Bob"] {
        let body = format!("username={name}&password=secret&version=42&createAccount=true");
        let (status, headers, body) = request(&app, "POST", "/login", &body, None, false).await;
        assert_eq!(status, StatusCode::OK);
        let id = serde_json::from_str::<Value>(&body).unwrap()["userId"]
            .as_i64()
            .unwrap();
        let cookies = set_cookies(&headers);
        assert_eq!(cookies.len(), 3);
        assert!(cookies[1].starts_with(&format!("hanabi.sid.{id}=")));
        assert!(cookies[2].starts_with(&format!("hanabi.device.{id}=")));
        jar.retain(|cookie: &String| !cookie.starts_with("hanabi.sid="));
        jar.extend(cookies);
        ids.push(id);
    }
    let cookie = jar.join("; ");
    for (id, expected) in [(ids[0], StatusCode::OK), (ids[1], StatusCode::OK)] {
        let path = format!("/api/v1/identity/token?account={id}");
        assert_eq!(
            request(&app, "GET", &path, "", Some(&cookie), false)
                .await
                .0,
            expected
        );
    }
    // Signing out of an older account keeps the latest sign-in for new tabs.
    let path = format!("/logout?account={}", ids[0]);
    let (_, headers, _) = request(&app, "POST", &path, "", Some(&cookie), false).await;
    assert_eq!(set_cookies(&headers), [format!("hanabi.sid.{}=", ids[0])]);
    // Signing out ends the session, so a copy of its cookie stops working.
    let path = format!("/api/v1/identity/token?account={}", ids[0]);
    assert_eq!(
        request(&app, "GET", &path, "", Some(&cookie), false)
            .await
            .0,
        StatusCode::UNAUTHORIZED
    );
    // Signing out of the latest account also clears it for new tabs.
    let path = format!("/logout?account={}", ids[1]);
    let (_, headers, _) = request(&app, "POST", &path, "", Some(&cookie), false).await;
    assert_eq!(
        set_cookies(&headers),
        [format!("hanabi.sid.{}=", ids[1]), "hanabi.sid=".to_owned()]
    );
    db.close().await;
}

#[tokio::test]
async fn a_new_username_cannot_look_like_an_existing_one_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    let register = |name: &str| {
        url::form_urlencoded::Serializer::new(String::new())
            .append_pair("username", name)
            .append_pair("password", "secret")
            .append_pair("version", "42")
            .append_pair("createAccount", "true")
            .finish()
    };
    let (status, _, _) = request(&app, "POST", "/login", &register("Alice"), None, false).await;
    assert_eq!(status, StatusCode::OK);
    // A capital i and a Cyrillic A.
    for lookalike in ["AIice", "\u{410}lice"] {
        let (status, _, body) =
            request(&app, "POST", "/login", &register(lookalike), None, false).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{lookalike}");
        assert!(body.contains("too similar"), "{lookalike}: {body}");
    }
    // The existing name is the one that changes when its lookalike characters are replaced: "m"
    // looks like "rn".
    for name in ["Modem", "Com"] {
        let (status, _, _) = request(&app, "POST", "/login", &register(name), None, false).await;
        assert_eq!(status, StatusCode::OK, "{name}");
    }
    for lookalike in ["Modern", "Corn"] {
        let (status, _, body) =
            request(&app, "POST", "/login", &register(lookalike), None, false).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{lookalike}");
        assert!(body.contains("too similar"), "{lookalike}: {body}");
    }
    db.close().await;
}

#[tokio::test]
async fn a_login_ignores_the_case_of_the_username_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    let login = |name: &str, password: &str| {
        url::form_urlencoded::Serializer::new(String::new())
            .append_pair("username", name)
            .append_pair("password", password)
            .append_pair("version", "42")
            .append_pair("createAccount", "true")
            .finish()
    };
    let (status, _, body) = request(
        &app,
        "POST",
        "/login",
        &login("Alice", "secret"),
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let alice: Value = serde_json::from_str(&body).unwrap();
    // The account keeps the capitalization that it was created with.
    for name in ["alice", "ALICE"] {
        let (status, _, body) =
            request(&app, "POST", "/login", &login(name, "secret"), None, false).await;
        assert_eq!(status, StatusCode::OK, "{name}: {body}");
        let user: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(user, alice, "{name}");
    }
    let (status, _, body) = request(
        &app,
        "POST",
        "/login",
        &login("alice", "wrong"),
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(body.contains("not the correct password"), "{body}");
    // A name with other letters, such as an "A" with an umlaut, is still a different account.
    let (status, _, body) = request(
        &app,
        "POST",
        "/login",
        &login("\u{c4}lice", "secret"),
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(body.contains("too similar"), "{body}");
    let count = sqlx::query_scalar!("SELECT COUNT(*) AS \"count!\" FROM users")
        .fetch_one(&db.pool)
        .await
        .unwrap();
    assert_eq!(count, 1);
    db.close().await;
}

#[tokio::test]
async fn an_ended_session_gets_no_identity_token_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let id = db.user("Alice").await;
    let secret = config().secret;
    // The sessions end while the token of a session with version 0 is hashed.
    sqlx::query!("UPDATE users SET session_version=1 WHERE id=$1", id)
        .execute(&db.pool)
        .await
        .unwrap();
    for (version, issued) in [(0, false), (1, true)] {
        let token = crypto::regenerate_session_token(&db.pool, &secret, id, version, "127.0.0.1")
            .await
            .unwrap();
        assert_eq!(token.is_some(), issued, "version {version}");
        let stored = sqlx::query_scalar!(
            "SELECT COUNT(*) AS \"count!\" FROM user_identity_tokens WHERE user_id=$1",
            id
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        assert_eq!(stored, i64::from(issued), "version {version}");
    }
    db.close().await;
}

#[tokio::test]
async fn a_site_can_check_tokens_after_its_address_used_up_its_password_work_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    // The limits live for the whole test run, so this test uses an account ID and an address that
    // no other test uses.
    let id = 77_000_001;
    sqlx::query!(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
         VALUES($1,'Alice','alice','alice','test-password-hash','127.0.0.1')",
        id
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let app = router(db.pool.clone(), config(), hub());
    let token = regenerate_token(&db.pool, &config().secret, id, "127.0.0.1")
        .await
        .unwrap()
        .token;
    // The address of another site's server, which checks the tokens of all of its players.
    let site = "203.0.113.77";
    while rate_limit::charge_password_work(site).is_ok() {}
    let check = || async {
        let request = Request::builder()
            .method("POST")
            .uri("/api/v1/identity")
            .header(header::CONTENT_TYPE, "application/json")
            .extension(ConnectInfo(SocketAddr::new(site.parse().unwrap(), 12345)))
            .body(Body::from(json!({ "token": token }).to_string()))
            .unwrap();
        app.clone().oneshot(request).await.unwrap().status()
    };
    assert_eq!(check().await, StatusCode::OK);
    // One token still has a limit, so that its account cannot cause much work.
    while rate_limit::charge_token_work(id).is_ok() {}
    assert_eq!(check().await, StatusCode::TOO_MANY_REQUESTS);
    db.close().await;
}

#[tokio::test]
async fn seven_concurrent_account_registrations_and_logins_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    for phase in ["registration", "login"] {
        let results = tokio::time::timeout(
            std::time::Duration::from_secs(25),
            futures_util::future::join_all((0..7).map(|index| {
                let app = &app;
                async move {
                    let body = url::form_urlencoded::Serializer::new(String::new())
                        .append_pair("username", &format!("Burst{index}"))
                        .append_pair("password", "synthetic-concurrency-password")
                        .append_pair("version", "42")
                        .append_pair("createAccount", "true")
                        .finish();
                    request(app, "POST", "/login", &body, None, false).await
                }
            })),
        )
        .await
        .expect("A legitimate account burst should finish within the HTTP request deadline");
        let failures: Vec<_> = results
            .iter()
            .enumerate()
            .filter(|(_, response)| response.0 != StatusCode::OK)
            .map(|(index, response)| (index, response.0, response.2.clone()))
            .collect();
        if !failures.is_empty() {
            db.close().await;
            panic!("Concurrent {phase} failed: {failures:?}");
        }
        let ids: std::collections::HashSet<_> = results
            .iter()
            .map(|(_, headers, _)| {
                session(
                    &HeaderMap::from_iter([(
                        header::COOKIE,
                        headers[header::SET_COOKIE]
                            .to_str()
                            .unwrap()
                            .split(';')
                            .next()
                            .unwrap()
                            .parse()
                            .unwrap(),
                    )]),
                    &config().secret,
                    None,
                )
                .unwrap()
                .id
            })
            .collect();
        assert_eq!(ids.len(), 7);
    }
    assert_eq!(
        sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM users")
            .fetch_one(&db.pool)
            .await
            .unwrap(),
        7
    );
    db.close().await;
}

#[tokio::test]
async fn an_unknown_username_creates_an_account_only_when_asked_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    let login = "username=Newcomer&password=secret&version=42";
    let (status, _, body) = request(&app, "POST", "/login", login, None, false).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
    let error: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(error["code"], hanabi_protocol::NoticeCode::NoAccount.name());
    let exists = async || {
        sqlx::query_scalar!("SELECT id FROM users WHERE username=$1", "Newcomer")
            .fetch_optional(&db.pool)
            .await
            .unwrap()
            .is_some()
    };
    assert!(
        !exists().await,
        "a login without confirmation created an account"
    );
    let confirmed = format!("{login}&createAccount=true");
    let (status, _, body) = request(&app, "POST", "/login", &confirmed, None, false).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(
        exists().await,
        "a confirmed login did not create the account"
    );
    // Signing in to the account no longer needs the confirmation.
    let (status, _, body) = request(&app, "POST", "/login", login, None, false).await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

#[tokio::test]
async fn login_rejects_unknown_form_fields() {
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://unused@127.0.0.1/unused")
        .unwrap();
    let app = router(pool, config(), hub());
    let (status, _, body) = request(
        &app,
        "POST",
        "/login",
        "username=Alice&password=secret&version=42&createAccount=true&remember=1",
        None,
        false,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    let error: Notice = serde_json::from_str(&body).unwrap();
    assert!(error.message.contains("only a username"));
}

#[tokio::test]
async fn password_reset_hashes_only_a_password() {
    use argon2::PasswordVerifier;

    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://unused@127.0.0.1/unused")
        .unwrap();
    let app = router(pool, config(), hub());
    let (status, _, body) = request(
        &app,
        "POST",
        "/password-reset",
        r#"{"password":"secret"}"#,
        None,
        true,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let response: PasswordHashResponse = serde_json::from_str(&body).unwrap();
    argon2::Argon2::default()
        .verify_password(
            b"secret",
            &argon2::PasswordHash::new(&response.hash).unwrap(),
        )
        .unwrap();
    for body in [
        "",
        "password=secret",
        "{}",
        r#"{"password":""}"#,
        r#"{"password":null}"#,
        r#"{"password":"secret","username":"Alice"}"#,
    ] {
        let (status, _, response) =
            request(&app, "POST", "/password-reset", body, None, true).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        let error: Notice = serde_json::from_str(&response).unwrap();
        assert_eq!(error.message, "You must specify a password.");
    }
}

#[tokio::test]
async fn too_much_password_work_is_rate_limited() {
    let error = TooMuchPasswordWork(std::time::Duration::from_secs(90));
    let response = account_failure("login", &error.into());
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(response.headers()[header::RETRY_AFTER], "90");
    let body = to_bytes(response.into_body(), 1024).await.unwrap();
    let error: Notice = serde_json::from_slice(&body).unwrap();
    assert!(error.message.contains("try again in 2 minutes"));
}

#[tokio::test]
async fn password_overload_is_retryable_and_diagnostics_are_redacted() {
    for reason in [
        HashOverload::QueueFull,
        HashOverload::WaitExpired,
        HashOverload::Unavailable,
    ] {
        let response = account_failure("test", &reason.into());
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(response.headers()[header::RETRY_AFTER], "1");
        let body = to_bytes(response.into_body(), 1024).await.unwrap();
        let error: Notice = serde_json::from_slice(&body).unwrap();
        assert!(error.message.contains("temporarily busy"));
    }
    let error = anyhow::anyhow!("synthetic-sensitive-password-token-and-query");
    assert!(!failure_diagnostic(&error).contains("synthetic-sensitive"));
    let response = account_failure("test", &error);
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let body =
        String::from_utf8(to_bytes(response.into_body(), 1024).await.unwrap().to_vec()).unwrap();
    assert!(!body.contains("synthetic-sensitive"));
}

#[tokio::test]
async fn test_paths_sign_in_to_the_test_accounts_postgres() {
    let Some(db) = test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), config(), hub());
    for account in [TEST_ACCOUNTS[0], TEST_ACCOUNTS[TEST_ACCOUNTS.len() - 1]] {
        let path = format!("/{account}");
        let (status, headers, _) = request(&app, "GET", &path, "", None, false).await;
        assert_eq!(status, StatusCode::SEE_OTHER);
        assert_eq!(headers[header::LOCATION], "/");
        let cookie = headers
            .get_all(header::SET_COOKIE)
            .iter()
            .map(|value| value.to_str().unwrap().split(';').next().unwrap())
            .collect::<Vec<_>>()
            .join("; ");
        let (status, _, _) = request(
            &app,
            "GET",
            "/api/v1/identity/token",
            "",
            Some(&cookie),
            false,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let body = format!("username={account}&password={account}&version=42&createAccount=true");
        let (status, _, _) = request(&app, "POST", "/login", &body, None, false).await;
        assert_eq!(
            status,
            StatusCode::OK,
            "a test account uses its name as the password"
        );
    }
    db.close().await;
}
