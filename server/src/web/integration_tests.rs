use super::socket::{Account, MAX_USER_AGENT_CHARS, bootstrap, load_lobby};
use super::*;
use crate::{
    errors::CommandError,
    lobby::{self, Publication},
    transport::{Outgoing, Session},
};
use axum::http::HeaderValue;
use futures_util::{SinkExt, StreamExt};
use hanabi_protocol::UserId;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::time::Duration;
use tokio::sync::oneshot;
use tokio_tungstenite::{
    connect_async,
    tungstenite::{Message as WireMessage, client::IntoClientRequest},
};
use tower::ServiceExt;

type Socket =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

#[tokio::test]
async fn websocket_errors_explain_invalid_fields_and_database_failures_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "ErrorDetails").await;
    let mut socket = connect(&fixture, &cookie).await;
    receive(&mut socket, "welcome").await;
    for (id, page, expected) in [
        (
            1,
            json!({"limit":"bad"}),
            "Invalid ChatPmHistoryRequest payload at: /limit",
        ),
        (2, json!({"limit":10}), "database connection pool is closed"),
    ] {
        let closed = page["limit"] == 10;
        if closed {
            fixture.app.store.primary.close().await;
        }
        send(&mut socket, id, "chatPmHistory", page).await;
        let reply = reply(&mut socket, id).await;
        let error = reply["error"]["message"].as_str().unwrap();
        assert!(error.contains(expected), "{error}");
        if closed {
            assert!(error.contains("Command chatPmHistory"));
            assert!(error.contains("Reference:"));
        }
    }
    socket.close(None).await.unwrap();
    fixture.close().await;
}

#[tokio::test]
async fn websocket_handshake_database_failure_has_a_diagnostic_response_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "HandshakeError").await;
    fixture.app.store.primary.close().await;
    let mut request = format!("ws://{}/ws?version=42", fixture.address)
        .into_client_request()
        .unwrap();
    request
        .headers_mut()
        .insert(header::COOKIE, HeaderValue::from_str(&cookie).unwrap());
    request
        .headers_mut()
        .insert(header::ORIGIN, HeaderValue::from_str(&fixture.url).unwrap());
    let error = connect_async(request).await.unwrap_err();
    let tokio_tungstenite::tungstenite::Error::Http(response) = error else {
        panic!("Expected HTTP rejection");
    };
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        response
            .headers()
            .contains_key(hanabi_protocol::ERROR_ID_HEADER)
    );
    let body = String::from_utf8(response.into_body().unwrap()).unwrap();
    assert!(body.contains("Checking live-connection access"));
    assert!(body.contains("database connection pool is closed"));
    fixture.close().await;
}

#[tokio::test]
async fn websocket_rejects_an_ended_session_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "EndedSession").await;
    // A password change from another session increases the version.
    sqlx::query!(
        "UPDATE users SET session_version=session_version+1 WHERE username='EndedSession'"
    )
    .execute(&fixture.app.store.primary)
    .await
    .unwrap();
    let mut request = format!("ws://{}/ws?version=42", fixture.address)
        .into_client_request()
        .unwrap();
    request
        .headers_mut()
        .insert(header::COOKIE, HeaderValue::from_str(&cookie).unwrap());
    request
        .headers_mut()
        .insert(header::ORIGIN, HeaderValue::from_str(&fixture.url).unwrap());
    // The website's connection opens, so that it can read why the server refuses it.
    let (mut socket, _) = connect_async(request.clone()).await.unwrap();
    let Some(Ok(WireMessage::Text(text))) = socket.next().await else {
        panic!("Expected the refusal");
    };
    let Some(Received::Event(event, data)) = parse_frame(&text) else {
        panic!("Expected an event: {text}");
    };
    assert_eq!(event, "error");
    assert_eq!(data["code"], "signInRequired");
    assert!(matches!(
        socket.next().await,
        Some(Ok(WireMessage::Close(_))) | None
    ));
    // Other clients get the HTTP error.
    let mut bot = format!("ws://{}/ws?client=bot", fixture.address)
        .into_client_request()
        .unwrap();
    *bot.headers_mut() = request.headers().clone();
    let error = connect_async(bot).await.unwrap_err();
    let tokio_tungstenite::tungstenite::Error::Http(response) = error else {
        panic!("Expected HTTP rejection");
    };
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    fixture.close().await;
}

async fn login(fixture: &test_support::Fixture, name: &str) -> String {
    let response = reqwest::Client::new()
        .post(format!("{}/login", fixture.url))
        .header("Origin", &fixture.url)
        .form(&[
            ("username", name),
            ("password", "synthetic-password"),
            ("version", "42"),
            ("createAccount", "true"),
        ])
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    response.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .into()
}

async fn connect(fixture: &test_support::Fixture, cookie: &str) -> Socket {
    connect_query(fixture, cookie, "version=42").await
}

async fn connect_query(fixture: &test_support::Fixture, cookie: &str, query: &str) -> Socket {
    let mut request = format!("ws://{}/ws?{query}", fixture.address)
        .into_client_request()
        .unwrap();
    request
        .headers_mut()
        .insert(header::COOKIE, HeaderValue::from_str(cookie).unwrap());
    request
        .headers_mut()
        .insert(header::ORIGIN, HeaderValue::from_str(&fixture.url).unwrap());
    connect_async(request).await.unwrap().0
}

#[tokio::test]
async fn websocket_records_the_user_agent_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "UserAgent").await;
    let user_agent = format!("Mozilla/5.0 {}", "x".repeat(MAX_USER_AGENT_CHARS));
    let mut request = format!("ws://{}/ws?version=42", fixture.address)
        .into_client_request()
        .unwrap();
    let headers = request.headers_mut();
    headers.insert(header::COOKIE, HeaderValue::from_str(&cookie).unwrap());
    headers.insert(header::ORIGIN, HeaderValue::from_str(&fixture.url).unwrap());
    headers.insert(
        header::USER_AGENT,
        HeaderValue::from_str(&user_agent).unwrap(),
    );
    let (mut socket, _) = connect_async(request).await.unwrap();
    receive(&mut socket, "welcome").await;
    let stored =
        sqlx::query_scalar!("SELECT last_user_agent FROM users WHERE username='UserAgent'")
            .fetch_one(&fixture.app.store.primary)
            .await
            .unwrap();
    let expected: String = user_agent.chars().take(MAX_USER_AGENT_CHARS).collect();
    assert_eq!(stored.as_deref(), Some(expected.as_str()));
    socket.close(None).await.unwrap();
    fixture.close().await;
}

#[tokio::test]
async fn http_routes_reject_parameters_and_bodies_they_do_not_take_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "StrictHttp").await;
    let client = reqwest::Client::new();
    let requests = [
        client
            .get(format!("{}/api/v1/identity/token", fixture.url))
            .body("x"),
        client.get(format!(
            "{}/api/v1/identity/token?utm_source=x",
            fixture.url
        )),
        client.get(format!("{}/api/v1/identity/token?account=0", fixture.url)),
        client.post(format!("{}/logout?dev=1", fixture.url)),
        client.post(format!("{}/logout?return=%2F", fixture.url)),
        client
            .post(format!("{}/api/v1/identity/token", fixture.url))
            .body("token=x"),
    ];
    for request in requests {
        let response = request
            .header("Origin", &fixture.url)
            .header(header::COOKIE, &cookie)
            .send()
            .await
            .unwrap();
        let url = response.url().clone();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{url}");
        let error: hanabi_protocol::Notice = response.json().await.unwrap();
        assert!(!error.message.is_empty(), "{url}");
    }
    // Errors that the router itself produces take the same form as the URL's other errors.
    let oversized = "a".repeat(9000);
    for (request, status, json) in [
        (
            client.get(format!("{}/api/v1/nope", fixture.url)),
            404,
            true,
        ),
        (client.get(format!("{}/nope", fixture.url)), 404, false),
        (client.get(format!("{}/login", fixture.url)), 405, true),
        (
            client.post(format!("{}/api/v1/variants", fixture.url)),
            405,
            true,
        ),
        (
            client
                .post(format!("{}/api/v1/identity/token", fixture.url))
                .body(oversized.clone()),
            413,
            true,
        ),
    ] {
        let response = request.header("Origin", &fixture.url).send().await.unwrap();
        let url = response.url().clone();
        assert_eq!(response.status().as_u16(), status, "{url}");
        let body = response.text().await.unwrap();
        assert_eq!(
            serde_json::from_str::<hanabi_protocol::Notice>(&body).is_ok(),
            json,
            "{url}: {body}"
        );
    }
}

#[tokio::test]
async fn websocket_rejects_parameters_it_does_not_take_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "StrictQuery").await;
    for query in [
        "fastResume=1",
        "reconnect=1",
        "account=x",
        "version=42&version=42",
    ] {
        let mut request = format!("ws://{}/ws?{query}", fixture.address)
            .into_client_request()
            .unwrap();
        request
            .headers_mut()
            .insert(header::COOKIE, HeaderValue::from_str(&cookie).unwrap());
        request
            .headers_mut()
            .insert(header::ORIGIN, HeaderValue::from_str(&fixture.url).unwrap());
        match connect_async(request).await {
            Err(tokio_tungstenite::tungstenite::Error::Http(response)) => {
                assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{query}");
            }
            Err(error) => panic!("{query}: {error}"),
            Ok(_) => panic!("{query}: the connection was accepted"),
        }
    }
}

#[tokio::test]
async fn websocket_checks_client_version_with_existing_cookie_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "ClientVersion").await;
    for query in ["", "version=", "version=41"] {
        let mut socket = connect_query(&fixture, &cookie, query).await;
        tokio::time::timeout(Duration::from_secs(5), async {
            let WireMessage::Text(text) = socket.next().await.unwrap().unwrap() else {
                panic!("Expected a version error before any bootstrap messages");
            };
            let Some(Received::Event(name, payload)) = parse_frame(&text) else {
                panic!("Expected an error before any bootstrap messages: {text}");
            };
            assert_eq!(name, "error");
            assert_eq!(
                payload["code"],
                hanabi_protocol::NoticeCode::OutdatedClient.name()
            );
            assert!(
                payload["message"]
                    .as_str()
                    .unwrap()
                    .contains("perform a refresh")
            );
            assert!(matches!(
                socket.next().await.unwrap().unwrap(),
                WireMessage::Close(_)
            ));
        })
        .await
        .unwrap();
    }
    let mut socket = connect_query(&fixture, &cookie, "client=app").await;
    receive(&mut socket, "welcome").await;
    socket.close(None).await.unwrap();
    let flagged: Vec<bool> = sqlx::query_scalar!("SELECT is_bot FROM users")
        .fetch_all(&fixture.db.pool)
        .await
        .unwrap();
    assert_eq!(
        flagged,
        [false],
        "an app connection does not flag its account"
    );
    for query in ["version=42", "client=bot"] {
        let mut socket = connect_query(&fixture, &cookie, query).await;
        receive(&mut socket, "welcome").await;
        socket.close(None).await.unwrap();
    }
    let flagged: Vec<bool> = sqlx::query_scalar!("SELECT is_bot FROM users")
        .fetch_all(&fixture.db.pool)
        .await
        .unwrap();
    assert_eq!(flagged, [true], "a bot connection flags its account");
    let mut socket = connect_query(&fixture, &cookie, "version=42").await;
    let Some(Ok(WireMessage::Text(text))) = socket.next().await else {
        panic!("Expected the refusal");
    };
    let Some(Received::Event(event, data)) = parse_frame(&text) else {
        panic!("Expected an event: {text}");
    };
    assert_eq!(event, "error");
    assert_eq!(data["code"], "signInRequired");
    assert_eq!(data["message"], accounts::BOT_ACCOUNT);
    // Other clients get the HTTP error.
    let mut app_request = format!("ws://{}/ws?client=app", fixture.address)
        .into_client_request()
        .unwrap();
    app_request
        .headers_mut()
        .insert(header::COOKIE, HeaderValue::from_str(&cookie).unwrap());
    let tokio_tungstenite::tungstenite::Error::Http(response) =
        connect_async(app_request).await.unwrap_err()
    else {
        panic!("Expected an HTTP refusal of an app on a bot account");
    };
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    let mut socket = connect_query(&fixture, &cookie, "client=bot").await;
    receive(&mut socket, "welcome").await;
    assert_eq!(receive(&mut socket, "user").await["bot"], true);
    socket.close(None).await.unwrap();
    fixture.close().await;
}

/// A frame from the server: a message with its name and data, or the reply to a request.
enum Received {
    Event(String, Value),
    Reply(u64, Value),
}

fn parse_frame(text: &str) -> Option<Received> {
    let frame: Value = serde_json::from_str(text).ok()?;
    if let Some(id) = frame["reply"].as_u64() {
        return Some(Received::Reply(id, frame));
    }
    Some(Received::Event(
        frame["event"].as_str()?.to_owned(),
        frame["data"].clone(),
    ))
}

/// Sends a request with this ID.
async fn send(socket: &mut Socket, id: u64, command: &str, data: Value) {
    socket
        .send(WireMessage::Text(
            json!({"id": id, "request": command, "data": data})
                .to_string()
                .into(),
        ))
        .await
        .unwrap();
}

/// Waits for the reply to the request with this ID, and returns it. Fails on another message
/// that only a server failure sends.
async fn reply(socket: &mut Socket, id: u64) -> Value {
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let WireMessage::Text(text) = socket.next().await.unwrap().unwrap() else {
                continue;
            };
            match parse_frame(&text) {
                Some(Received::Reply(reply, frame)) if reply == id => return frame,
                Some(Received::Event(name, _)) if name == "error" => {
                    panic!("Unexpected error while waiting for reply {id}: {text}");
                }
                _ => {}
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("Timed out waiting for reply {id}"))
}

async fn receive(socket: &mut Socket, command: &str) -> Value {
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let next = socket.next().await.unwrap().unwrap();
            let WireMessage::Text(text) = next else {
                continue;
            };
            match parse_frame(&text) {
                Some(Received::Event(name, data)) => {
                    if matches!(name.as_str(), "warning" | "error") {
                        panic!("Unexpected {name} while waiting for {command}: {data}");
                    }
                    if name == command {
                        return data;
                    }
                }
                Some(Received::Reply(_, frame)) if frame.get("error").is_some() => {
                    panic!("Unexpected failed request while waiting for {command}: {frame}");
                }
                _ => {}
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("Timed out waiting for {command}"))
}

#[tokio::test]
async fn uptime_replies_only_to_requester_in_lobby_and_table_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let alice_cookie = login(&fixture, "Alice").await;
    let bob_cookie = login(&fixture, "Bob").await;
    let mut alice = connect(&fixture, &alice_cookie).await;
    let mut bob = connect(&fixture, &bob_cookie).await;
    receive(&mut alice, "welcome").await;
    receive(&mut bob, "welcome").await;
    for socket in [&mut alice, &mut bob] {
        receive(socket, "chatList").await;
        assert_eq!(receive(socket, "lobbyStatus").await["type"], "ready");
    }
    send(
        &mut alice,
        1,
        "tableCreate",
        json!({"settings":{"name":"Private uptime","maxPlayers":5,"options":{}}}),
    )
    .await;
    let table = receive(&mut alice, "tableJoined").await["tableId"]
        .as_u64()
        .unwrap();
    reply(&mut alice, 1).await;
    send(&mut bob, 1, "tableJoin", json!({"tableId": table})).await;
    receive(&mut bob, "tableJoined").await;
    reply(&mut bob, 1).await;
    // Alice's reply comes after the chat that says that Bob joined.
    send(&mut alice, 10, "chatPmHistory", json!({"limit":1})).await;
    reply(&mut alice, 10).await;
    let before: i64 = sqlx::query_scalar!(
        "SELECT (SELECT COUNT(*) FROM lobby_chat)+(SELECT COUNT(*) FROM table_chat) AS \"v!\""
    )
    .fetch_one(&fixture.db.pool)
    .await
    .unwrap();
    let tables_before = fixture.app.store.load().await.unwrap();
    for (id, table) in [(2, None), (3, Some(table))] {
        let payload = table.map_or_else(
            || json!({"text":"/UpTiMe"}),
            |table| json!({"text":"/UpTiMe","tableId":table}),
        );
        send(&mut alice, id, "chat", payload).await;
        for prefix in ["The server came online at:", "Uptime:"] {
            let reply = receive(&mut alice, "chat").await;
            assert_eq!(
                reply["kind"],
                json!({"type":"private","author":{"type":"server"},"recipient":"Alice"})
            );
            // The reply names no table, so the client shows it in the chat that is open.
            assert!(reply.get("tableId").is_none());
            assert!(reply["text"].as_str().unwrap().starts_with(prefix));
            assert!(reply.get("chatId").is_none());
        }
        reply(&mut alice, id).await;
        // Bob's own request is answered after everything that the server sent him before it.
        send(&mut bob, id, "chatPmHistory", json!({"limit":1})).await;
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let WireMessage::Text(text) = bob.next().await.unwrap().unwrap() else {
                    continue;
                };
                match parse_frame(&text) {
                    Some(Received::Event(name, _)) => assert_ne!(
                        name, "chat",
                        "Private uptime leaked to another player: {text}"
                    ),
                    Some(Received::Reply(reply, _)) if reply == id => break,
                    _ => {}
                }
            }
        })
        .await
        .unwrap();
    }
    assert_eq!(
        sqlx::query_scalar!(
            "SELECT (SELECT COUNT(*) FROM lobby_chat)+(SELECT COUNT(*) FROM table_chat) AS \"v!\""
        )
        .fetch_one(&fixture.db.pool)
        .await
        .unwrap(),
        before
    );
    let tables_after = fixture.app.store.load().await.unwrap();
    assert_eq!(
        tables_before
            .iter()
            .map(|(table, _)| (table.id, table.chat.len()))
            .collect::<Vec<_>>(),
        tables_after
            .iter()
            .map(|(table, _)| (table.id, table.chat.len()))
            .collect::<Vec<_>>()
    );
    alice.close(None).await.unwrap();
    bob.close(None).await.unwrap();
    fixture.close().await;
}

#[tokio::test]
async fn http2_login_accepts_uri_authority_without_host_header_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let response = router(fixture.app.clone())
        .oneshot(
            Request::builder()
                .method("POST")
                .version(axum::http::Version::HTTP_2)
                .uri(format!("{}/login", fixture.url))
                .header(header::ORIGIN, &fixture.url)
                .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
                .extension(ConnectInfo(fixture.address))
                .body(axum::body::Body::from(
                    "username=Http2User&password=synthetic-password&version=42&createAccount=true",
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(response.headers().contains_key(header::SET_COOKIE));
    // Routes outside the public pages also get the security headers.
    assert!(
        response
            .headers()
            .contains_key(header::CONTENT_SECURITY_POLICY)
    );
    fixture.close().await;
}

#[tokio::test]
async fn native_browser_login_ws_bootstrap_and_command_routing_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    // Intentionally use Unicode to verify the username survives login, storage, and WebSocket
    // messages.
    let alice_cookie = login(&fixture, "Alicè").await;
    let bob_cookie = login(&fixture, "Bob").await;
    let alice_id: i32 = sqlx::query_scalar!("SELECT id FROM users WHERE username='Alicè'")
        .fetch_one(&fixture.db.pool)
        .await
        .unwrap();
    let historical:i32=sqlx::query_scalar!("INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
         seed,score,num_turns,end_condition,datetime_started,datetime_finished)
         VALUES('Authored history',3,(SELECT id FROM variants WHERE recipe='r-y-g-b-p-t'),180,30,'p3v1s42',30,40,1,NOW(),NOW()) RETURNING id").fetch_one(&fixture.db.pool).await.unwrap();
    sqlx::query!(
        "INSERT INTO game_participants(game_id,user_id,seat) VALUES($1,$2,0)",
        historical,
        alice_id
    )
    .execute(&fixture.db.pool)
    .await
    .unwrap();
    sqlx::query!("INSERT INTO game_participant_notes(game_id,seat,notes) VALUES($1,0,'{\"0\":\"authored note\"}')", historical).execute(&fixture.db.pool).await.unwrap();
    sqlx::query!(
        "INSERT INTO game_tags(game_id,user_id,tag) VALUES($1,$2,'authored')",
        historical,
        alice_id
    )
    .execute(&fixture.db.pool)
    .await
    .unwrap();
    let mut alice = connect(&fixture, &alice_cookie).await;
    let welcome = receive(&mut alice, "welcome").await;
    assert_eq!(welcome["username"], "Alicè");
    assert!(receive(&mut alice, "chatList").await["messages"].is_array());
    assert_eq!(receive(&mut alice, "lobbyStatus").await["type"], "ready");
    let mut bob = connect(&fixture, &bob_cookie).await;
    let bob_welcome = receive(&mut bob, "welcome").await;
    let _ = receive(&mut bob, "user").await;
    receive(&mut bob, "chatList").await;
    assert_eq!(receive(&mut bob, "lobbyStatus").await["type"], "ready");
    send(
        &mut alice,
        2,
        "settings",
        json!({"settings":{"hGroupConventions":true}}),
    )
    .await;
    loop {
        let user = receive(&mut alice, "user").await;
        if user["userId"] == welcome["userId"] && user["hGroupConventions"] == true {
            break;
        }
    }
    send(
        &mut alice,
        3,
        "chatPm",
        json!({"text":"private <content>","recipient":"Bob"}),
    )
    .await;
    let pm = receive(&mut bob, "chat").await;
    assert_eq!(
        pm["kind"],
        json!({"type":"private","author":{"type":"user","username":"Alicè"},"recipient":"Bob"})
    );
    assert_eq!(pm["text"], "private <content>");
    assert!(pm.get("chatId").is_none());
    assert!(pm.get("tableId").is_none());
    let echo = receive(&mut alice, "chat").await;
    assert_eq!(echo, pm);
    send(&mut alice, 4, "chat", json!({"text":"/token"})).await;
    let token = receive(&mut alice, "chat").await;
    assert_eq!(token["kind"]["recipient"], "Alicè");
    assert!(
        token["text"]
            .as_str()
            .unwrap()
            .starts_with("Identity token")
    );
    assert_eq!(
        sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM lobby_chat WHERE source=(SELECT id FROM chat_sources WHERE name='user')")
            .fetch_one(&fixture.db.pool)
            .await
            .unwrap(),
        0
    );
    send(&mut alice, 5, "chat", json!({"text":"/findvariant"})).await;
    let reply = receive(&mut alice, "chat").await;
    assert_eq!(reply["kind"]["recipient"], "Alicè");
    assert_eq!(
        reply["text"],
        "You can only perform this command while in a game."
    );
    send(
        &mut alice,
        6,
        "tableCreate",
        json!({"settings":{"name":"Browser game","maxPlayers":5}}),
    )
    .await;
    let table = receive(&mut alice, "table").await;
    assert!(
        table["tableId"]
            .as_u64()
            .unwrap_or_else(|| table["tableId"].as_u64().unwrap())
            > 0
    );
    let mut replacement = connect(&fixture, &bob_cookie).await;
    receive(&mut replacement, "welcome").await;
    // Wait for the lobby to load, so that its greeting does not come in place of the message.
    receive(&mut replacement, "chatList").await;
    assert_eq!(
        receive(&mut replacement, "lobbyStatus").await["type"],
        "ready"
    );
    let alice_generation = Session::new(
        UserId::new(welcome["userId"].as_i64().unwrap()).unwrap(),
        "Alicè",
        1,
    )
    .0;
    // A private message that the command addressed to the old connection reaches the new one.
    let (reply, received) = oneshot::channel();
    fixture
        .app
        .hub
        .send(HubCommand::LobbyEffects {
            session: alice_generation,
            effects: vec![Publication::ToUser {
                id: UserId::new(bob_welcome["userId"].as_i64().unwrap()).unwrap(),
                message: Outgoing::new(
                    hanabi_protocol::event::CHAT,
                    hanabi_protocol::Chat::from(hanabi_protocol::ChatMessage::server(
                        "reaches the replacement",
                        time::OffsetDateTime::from_unix_timestamp(1_794_009_600).unwrap(),
                    )),
                ),
            }],
            reply,
        })
        .await
        .unwrap();
    received.await.unwrap().unwrap();
    assert_eq!(
        receive(&mut replacement, "chat").await["text"],
        "reaches the replacement"
    );
    let (reply, received) = oneshot::channel();
    fixture
        .app
        .hub
        .send(HubCommand::Directory {
            session: Session::new(UserId::new(999).unwrap(), "stale", 999).0,
            reply,
        })
        .await
        .unwrap();
    assert!(received.await.unwrap().is_err());
    assert_eq!(bob_welcome["username"], "Bob");
    let cross = reqwest::Client::new()
        .post(format!("{}/login", fixture.url))
        .header("Origin", "https://evil.invalid")
        .form(&[("username", "Nope"), ("password", "x"), ("version", "42")])
        .send()
        .await
        .unwrap();
    assert_eq!(cross.status(), StatusCode::FORBIDDEN);
    // Other sites cannot sign a player out.
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();
    let logout = format!("{}/logout", fixture.url);
    let cross = client
        .post(&logout)
        .header("Origin", "https://evil.invalid")
        .send()
        .await
        .unwrap();
    assert_eq!(cross.status(), StatusCode::FORBIDDEN);
    let navigation = client.get(&logout).send().await.unwrap();
    assert_eq!(navigation.status(), StatusCode::METHOD_NOT_ALLOWED);
    assert!(navigation.headers().get(header::SET_COOKIE).is_none());
    let _ = alice.close(None).await;
    let _ = bob.close(None).await;
    let _ = replacement.close(None).await;
    fixture.close().await;
}

#[tokio::test]
async fn native_admission_waits_for_inflight_http_and_fences_lost_ownership_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let permit = fixture.app.lifecycle.admit().await.unwrap();
    assert!(
        tokio::time::timeout(Duration::from_millis(20), fixture.app.lifecycle.drain())
            .await
            .is_err()
    );
    drop(permit);
    tokio::time::timeout(Duration::from_secs(1), fixture.app.lifecycle.drain())
        .await
        .unwrap();
    let response = reqwest::Client::new()
        .get(format!("{}/api/v1/identity/token", fixture.url))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    fixture.close().await;
}

#[tokio::test]
async fn websocket_defers_lobby_reads_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "DeferredLobby").await;
    let mut lock = fixture.db.pool.begin().await.unwrap();
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::query("LOCK TABLE games IN ACCESS EXCLUSIVE MODE")
        .execute(&mut *lock)
        .await
        .unwrap();
    let mut socket = connect(&fixture, &cookie).await;
    let welcome = tokio::time::timeout(Duration::from_secs(1), receive(&mut socket, "welcome"))
        .await
        .expect("Archive reads blocked the welcome");
    assert!(welcome.get("numGames").is_none());
    let loading = receive(&mut socket, "lobbyStatus").await;
    assert_eq!(loading["type"], "loading");
    lock.rollback().await.unwrap();
    // The variants of the user's games come with the rest of the lobby.
    let recent = receive(&mut socket, "recentVariants").await;
    assert_eq!(recent, json!({"recipes": []}));
    let ready = receive(&mut socket, "lobbyStatus").await;
    assert_eq!(ready["type"], "ready");
    socket.close(None).await.unwrap();
    fixture.close().await;
}

#[tokio::test]
async fn failed_account_initialization_sends_the_diagnostic_id_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "BrokenStart").await;
    // The welcome reads the friends, so that a missing table fails account initialization.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::query("ALTER TABLE user_friends RENAME TO user_friends_hidden")
        .execute(&fixture.db.pool)
        .await
        .unwrap();
    let mut socket = connect(&fixture, &cookie).await;
    let error = tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let WireMessage::Text(text) = socket.next().await.unwrap().unwrap() else {
                continue;
            };
            if let Some(Received::Event(name, data)) = parse_frame(&text)
                && name == "error"
            {
                return data;
            }
        }
    })
    .await
    .expect("No error before the socket closed");
    let message = error["message"].as_str().unwrap();
    assert!(message.contains("[Reference: "), "{error}");
    assert!(error.get("code").is_some(), "{error}");
    fixture.close().await;
}

async fn test_account(fixture: &test_support::Fixture, id: i32) -> Account {
    Account::read(&fixture.app.store.primary, UserId::new(id).unwrap())
        .await
        .unwrap()
        .expect("test account")
}

#[tokio::test]
async fn game_archive_locks_do_not_block_authentication_and_deferred_errors_are_explicit() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let user = fixture.db.user("FastResume").await;
    let mut lock = fixture.db.pool.begin().await.unwrap();
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::query("LOCK TABLE games IN ACCESS EXCLUSIVE MODE")
        .execute(&mut *lock)
        .await
        .unwrap();
    tokio::time::timeout(
        Duration::from_secs(1),
        bootstrap(
            &fixture.app,
            &test_account(&fixture, user).await,
            std::net::Ipv4Addr::LOCALHOST.into(),
            None,
        ),
    )
    .await
    .expect("Archive reads blocked the welcome")
    .unwrap();
    let slots = fixture
        .app
        .lobby_slots
        .clone()
        .acquire_many_owned(u32::try_from(LOBBY_SLOTS).unwrap())
        .await
        .unwrap();
    let (session, mut outgoing) = Session::new(UserId::new(user).unwrap(), "FastResume", 1);
    load_lobby(fixture.app.clone(), session);
    let message = tokio::time::timeout(Duration::from_secs(1), outgoing.recv())
        .await
        .unwrap()
        .unwrap();
    let (name, status) = crate::transport::event(message.message.to_text().unwrap()).unwrap();
    assert_eq!(name, "lobbyStatus");
    assert_eq!(status["type"], "error");
    assert!(status.get("numGames").is_none());
    assert!(
        status["message"]
            .as_str()
            .unwrap()
            .contains("lobby read queue is full")
    );
    assert!(status["message"].as_str().unwrap().contains("Reference:"));
    drop(slots);
    lock.rollback().await.unwrap();
    fixture.close().await;
}

#[tokio::test]
async fn a_lobby_command_from_a_replaced_connection_writes_nothing_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    login(&fixture, "Replaced").await;
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that reads the fixture account"
    )]
    let id: i32 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'Replaced'")
        .fetch_one(&fixture.app.store.primary)
        .await
        .unwrap();
    let before = lobby::get_settings(&fixture.app.store.primary, UserId::new(id).unwrap())
        .await
        .unwrap()
        .volume;
    // A newer connection registered, but the older one has not noticed yet and is still active.
    let task = fixture
        .app
        .users
        .task(&fixture.app, UserId::new(id).unwrap());
    task.send(user::UserCommand::Current(2)).await.unwrap();
    let (older, _frames) = Session::new(UserId::new(id).unwrap(), "Replaced", 1);
    let volume = hanabi_protocol::Volume::new(before.get() / 2).unwrap();
    let (reply, replied) = oneshot::channel();
    task.send(user::UserCommand::Lobby {
        session: older,
        message: Box::new(
            crate::actors::client_message("settings", &json!({ "settings": { "volume": volume } }))
                .unwrap(),
        ),
        reply,
    })
    .await
    .unwrap();
    assert!(matches!(
        replied.await.unwrap(),
        Err(CommandError::Rejected { .. })
    ));
    let after = lobby::get_settings(&fixture.app.store.primary, UserId::new(id).unwrap())
        .await
        .unwrap()
        .volume;
    assert_eq!(after, before, "A replaced connection changed a setting");
    drop(task);
    fixture.close().await;
}

#[tokio::test]
async fn lobby_chat_and_private_messages_share_a_rate_limit_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    login(&fixture, "Chatty").await;
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that reads the fixture account"
    )]
    let id: i32 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'Chatty'")
        .fetch_one(&fixture.app.store.primary)
        .await
        .unwrap();
    let (session, _frames) = Session::new(UserId::new(id).unwrap(), "Chatty", 1);
    let command = |name: &str, data: Value| crate::actors::client_message(name, &data).unwrap();
    let too_quickly = |result: &crate::errors::CommandResult<dispatch::LobbyOutcome>| matches!(result, Err(CommandError::Rejected { message, .. }) if message.contains("too quickly"));
    // The hub does not know this session, so the messages are charged but not published.
    for _ in 0..lobby::LOBBY_CHAT_LIMIT {
        let sent = dispatch::lobby_command(
            &fixture.app,
            session.clone(),
            command("chat", json!({"text":"Hello"})),
        )
        .await;
        assert!(!too_quickly(&sent), "A message under the limit was refused");
    }
    let refused = dispatch::lobby_command(
        &fixture.app,
        session,
        command("chatPm", json!({"text":"Hello","recipient":"Someone"})),
    )
    .await;
    assert!(
        too_quickly(&refused),
        "A private message passed the lobby chat limit"
    );
    fixture.close().await;
}

#[tokio::test]
async fn client_errors_are_answered_without_a_warning_even_over_the_limit_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "Reporter").await;
    let mut socket = connect(&fixture, &cookie).await;
    receive(&mut socket, "welcome").await;
    let report = json!({
        "message": "Uncaught TypeError: x is undefined",
        "stack": "TypeError: x is undefined\n    at https://hanab.live/public/js/bundles/main.abc.min.js:1:2",
        "translated": false,
    });
    let extension = json!({
        "message": "Uncaught Error",
        "stack": "Error\n    at chrome-extension://abc/inject.js:1:2",
        "translated": false,
    });
    let reports = std::iter::repeat_n(&report, client_errors::REPORT_LIMIT + 1).chain([&extension]);
    for (id, data) in (1..).zip(reports) {
        send(&mut socket, id, "clientError", data.clone()).await;
        let frame = reply(&mut socket, id).await;
        assert!(frame.get("error").is_none(), "{frame}");
    }
    // The reports used up the user's limit.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that reads the fixture account"
    )]
    let user: i32 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'Reporter'")
        .fetch_one(&fixture.app.store.primary)
        .await
        .unwrap();
    assert!(fixture.app.client_error_limit.charge(user).is_err());
    fixture.close().await;
}

#[tokio::test]
async fn a_newer_variant_search_cancels_the_older_one_postgres() {
    let Some(fixture) = test_support::Fixture::start().await else {
        return;
    };
    let cookie = login(&fixture, "Builder").await;
    let mut socket = connect(&fixture, &cookie).await;
    receive(&mut socket, "welcome").await;
    let count = || async {
        sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM variants")
            .fetch_one(&fixture.app.store.primary)
            .await
            .unwrap()
    };
    let before = count().await;
    // This deck plays the same game as about 68,000 others, so its search takes seconds.
    let slow = json!({"recipe":"b-t-carrot-berry.rev.inv-navy.rev-peach"});
    send(&mut socket, 1, "tableVariant", slow).await;
    // Three suits of one color play the same game whatever the color.
    send(
        &mut socket,
        2,
        "tableVariant",
        json!({"recipe":"berry-navy-sky"}),
    )
    .await;
    let mut replies = HashMap::new();
    tokio::time::timeout(Duration::from_secs(10), async {
        while replies.len() < 2 {
            let WireMessage::Text(text) = socket.next().await.unwrap().unwrap() else {
                continue;
            };
            if let Some(Received::Reply(id, frame)) = parse_frame(&text) {
                replies.insert(id, frame);
            }
        }
    })
    .await
    .expect("Both searches were answered");
    assert_eq!(
        replies[&1]["error"]["code"], "commandIgnored",
        "{}",
        replies[&1]
    );
    assert_eq!(
        replies[&2]["data"],
        json!({
            "name": "Tomato & Mahogany & Carrot (3 Suits)",
            "recipe": "tomato-mahogany-carrot",
        })
    );
    // The search names the variant without creating it.
    assert_eq!(count().await, before);
    send(&mut socket, 3, "tableVariant", json!({"recipe":"r-r"})).await;
    assert!(reply(&mut socket, 3).await.get("error").is_some());
    fixture.close().await;
}
