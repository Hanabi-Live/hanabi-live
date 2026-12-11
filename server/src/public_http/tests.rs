use super::*;
use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;

fn config() -> PublicConfig {
    PublicConfig {
        root: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(".."),
        session_secret: "public-test-secret".into(),
        domain: "localhost".into(),
        use_tls: false,
        client_version: "test-version".into(),
        is_dev: false,
    }
}
async fn request(app: Router, path: &str) -> (StatusCode, String) {
    response(
        app.oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
            .await
            .unwrap(),
    )
    .await
}
/// The data of a page's table, from the page's HTML.
fn page_table(body: &str) -> Value {
    let start = body.find("data-table=\"").expect("a table") + "data-table=\"".len();
    let end = start + body[start..].find('"').expect("the end of the attribute");
    let json = body[start..end]
        .replace("&quot;", "\"")
        .replace("&#x27;", "'")
        .replace("&#x2f;", "/")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&");
    serde_json::from_str(&json).expect("the table's JSON")
}
async fn response(r: Response) -> (StatusCode, String) {
    let status = r.status();
    let body = String::from_utf8(
        to_bytes(r.into_body(), 4 * 1024 * 1024)
            .await
            .unwrap()
            .to_vec(),
    )
    .unwrap();
    (status, body)
}

#[tokio::test]
async fn rendered_shell_preserves_modal_and_game_container_nesting() {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://unused@127.0.0.1/unused")
        .unwrap();
    let divisions = regex!(r"(?s)<!--.*?-->|<script\b[^>]*>.*?</script\s*>|</?div\b[^>]*>");
    let identifiers = regex!(r#"\sid\s*=\s*"([^"]*)""#);
    for development in [false, true] {
        let mut config = config();
        config.is_dev = development;
        let (status, body) = request(router(pool.clone(), &config), "/").await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let mut stack: Vec<Option<String>> = Vec::new();
        let mut parents = HashMap::new();
        for token in divisions.find_iter(&body) {
            let tag = token.as_str();
            if tag.starts_with("<!--") || tag.starts_with("<script") {
                continue;
            }
            if tag.starts_with("</div") {
                assert!(
                    stack.pop().is_some(),
                    "Unexpected closing div at byte {}",
                    token.start()
                );
            } else {
                let id = identifiers
                    .captures(tag)
                    .map(|captures| captures[1].to_owned());
                if let Some(id) = &id {
                    assert!(
                        parents
                            .insert(id.clone(), stack.last().cloned().flatten())
                            .is_none(),
                        "Duplicate div ID: {id}"
                    );
                }
                stack.push(id);
            }
        }
        assert!(stack.is_empty(), "Unclosed div containers: {stack:?}");
        for id in ["page-wrapper", "game", "game-chat-modal", "domain"] {
            assert_eq!(
                parents.get(id),
                Some(&None),
                "{id} must remain a top-level container"
            );
        }
        assert!(body.contains(if development {
            "http://localhost:5173/src/main.ts"
        } else {
            "/public/js/bundles/main.test-version.min.js"
        }));
    }
}

#[tokio::test]
async fn sends_the_compressed_copy_of_a_bundle() {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://unused@127.0.0.1/unused")
        .unwrap();
    let root = std::env::temp_dir().join(format!("hanabi-public-{}", std::process::id()));
    let bundles = root.join("public/js/bundles");
    std::fs::create_dir_all(&bundles).unwrap();
    std::fs::write(bundles.join("main.test-version.min.js"), "plain").unwrap();
    std::fs::write(bundles.join("main.test-version.min.js.br"), "brotli").unwrap();
    std::fs::write(bundles.join("main.test-version.min.js.gz"), "gzip").unwrap();
    for (is_dev, accepted, encoding, expected) in [
        (false, "gzip, br", Some("br"), "brotli"),
        (false, "gzip", Some("gzip"), "gzip"),
        (false, "identity", None, "plain"),
        // A development server can have rebuilt the bundle after its copies.
        (true, "gzip, br", None, "plain"),
    ] {
        let mut config = config();
        config.root.clone_from(&root);
        config.is_dev = is_dev;
        let response = router(pool.clone(), &config)
            .oneshot(
                Request::builder()
                    .uri("/public/js/bundles/main.test-version.min.js")
                    .header("accept-encoding", accepted)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let sent = response
            .headers()
            .get("content-encoding")
            .map(|value| value.to_str().unwrap().to_owned());
        let (status, body) = self::response(response).await;
        assert_eq!(status, StatusCode::OK, "{accepted}");
        assert_eq!(
            sent.as_deref(),
            encoding,
            "{accepted}, development: {is_dev}"
        );
        assert_eq!(body, expected, "{accepted}, development: {is_dev}");
    }
    std::fs::remove_dir_all(&root).unwrap();
}

#[tokio::test]
async fn content_security_policy_allows_each_inline_script() {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://unused@127.0.0.1/unused")
        .unwrap();
    let inline_scripts = regex!(r"(?s)<script\b[^>]*>(.*?)</script\s*>");
    let handlers = regex!(r#"(?s)\son[a-z]+="([^"]*)""#);
    for path in ["/", "/password-reset", "/public/css/main.css"] {
        let response = security::protect(router(pool.clone(), &config()), false, true)
            .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let headers = response.headers().clone();
        let (status, body) = self::response(response).await;
        assert_eq!(status, StatusCode::OK, "{path}");
        assert_eq!(headers["x-content-type-options"], "nosniff", "{path}");
        assert!(headers.contains_key("strict-transport-security"), "{path}");
        let policy = headers["content-security-policy"].to_str().unwrap();
        assert!(policy.contains("frame-ancestors 'none'"), "{policy}");
        let script_sources = policy
            .split("; ")
            .find_map(|directive| directive.strip_prefix("script-src "))
            .unwrap();
        assert!(!script_sources.contains("'unsafe-inline'"), "{policy}");
        let inline = inline_scripts
            .captures_iter(&body)
            .chain(handlers.captures_iter(&body))
            .map(|captures| captures[1].to_owned())
            .filter(|script| !script.trim().is_empty());
        for script in inline {
            let hash = security::hash(&script);
            assert!(
                script_sources.contains(&hash),
                "{path}: {script:?} needs {hash}"
            );
        }
    }
}

#[tokio::test]
async fn shell_routes_metadata_and_static_files() {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://unused:unused@localhost/unused")
        .unwrap();
    let app = router(pool.clone(), &config());
    for path in [
        "/",
        "/lobby",
        "/game/123/shadow/1",
        "/replay/123/7",
        "/shared-replay/123/8",
        "/replay-json/abc",
        "/shared-replay-json/abc",
        "/create-table",
        // The link that docs/features.md gives.
        "/create-table?variantRecipe=r-y-g-b-p-ra&timed=true",
        // Every table setting that the client reads from a "/create-table" link.
        "/create-table?name=a&password=b&timed=true&timeBaseSeconds=60&timePerTurnSeconds=5&variantRecipe=r-y-g-b-p&seed=abc",
    ] {
        let (status, body) = request(app.clone(), path).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        for hook in [
            "id=\"page-wrapper\"",
            "id=\"domain\"",
            "id=\"lobby\"",
            "/public/js/bundles/main.test-version.min.js",
        ] {
            assert!(body.contains(hook), "{path}: missing {hook}");
        }
    }
    let (status, body) = request(app.clone(), "/api/v1/variants").await;
    assert_eq!(status, StatusCode::OK);
    let variants: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        variants[0],
        json!({"name": "No Variant", "recipe": "r-y-g-b-p"})
    );
    // A client that accepts Brotli or gzip gets the pages and the API's responses compressed.
    for path in ["/lobby", "/api/v1/variants"] {
        for encoding in ["br", "gzip"] {
            let compressed = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(path)
                        .header(axum::http::header::ACCEPT_ENCODING, encoding)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(
                compressed.headers()[axum::http::header::CONTENT_ENCODING],
                encoding,
                "{path}"
            );
        }
    }
    let (status, _) = request(app.clone(), "/api/v1/variants-full").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, body) = request(app.clone(), "/public/css/tokens.css").await;
    assert_eq!(status, StatusCode::OK);
    assert!(body.contains("--surface"));
    let immutable = format!("public, max-age={VERSIONED_ASSET_MAX_AGE_SECONDS}, immutable");
    let mut dev_config = config();
    dev_config.is_dev = true;
    let tokens = std::fs::read(config().root.join("public/css/tokens.css")).unwrap();
    let tokens_hash = &hex::encode(Sha256::digest(tokens))[..hanabi_protocol::ASSET_HASH_LENGTH];
    let hashed = format!("/public/css/tokens.css?{tokens_hash}");
    let other_hash = format!(
        "/public/css/tokens.css?{}",
        "0".repeat(hanabi_protocol::ASSET_HASH_LENGTH)
    );
    for (app, path, expected) in [
        (
            &app,
            "/public/css/tokens.css?test-version",
            Some(immutable.as_str()),
        ),
        (&app, hashed.as_str(), Some(immutable.as_str())),
        (&app, other_hash.as_str(), Some("no-cache")),
        (
            &router(pool.clone(), &dev_config),
            hashed.as_str(),
            Some("no-cache"),
        ),
        (&app, "/public/css/tokens.css", Some("no-cache")),
        (
            &app,
            "/public/css/tokens.css?other-version",
            Some("no-cache"),
        ),
        (
            &app,
            "/public/missing.test-version.min.js",
            Some("no-cache"),
        ),
        (
            &router(pool.clone(), &dev_config),
            "/public/css/tokens.css?test-version",
            Some("no-cache"),
        ),
    ] {
        let response = app
            .clone()
            .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let cache_control = response.headers().get(axum::http::header::CACHE_CONTROL);
        assert_eq!(
            cache_control.map(|value| value.to_str().unwrap()),
            expected,
            "{path}"
        );
    }
    assert_eq!(
        request(app.clone(), "/public/%2e%2e/install/database_schema.sql")
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    let (status, body) = request(app.clone(), "/password-reset").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body.contains("id=\"password-reset\""));
    let mut unsafe_config = config();
    unsafe_config.domain = "</div><script>alert(7)</script>".into();
    unsafe_config.client_version = "\"><script>alert(8)</script>".into();
    let app = router(
        PgPoolOptions::new()
            .connect_lazy("postgres://unused:unused@localhost/unused")
            .unwrap(),
        &unsafe_config,
    );
    let (status, body) = request(app, "/").await;
    assert_eq!(status, StatusCode::OK);
    assert!(!body.contains("<script>alert(7)</script>"));
    assert!(!body.contains("<script>alert(8)</script>"));
    assert!(body.contains("&lt;script&gt;"));
}

#[tokio::test]
async fn seed_database_failure_is_not_an_empty_success() {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://unused@127.0.0.1/unused")
        .unwrap();
    pool.close().await;
    let (status, body) = request(router(pool, &config()), "/seed/same").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(body.contains("GET /seed/{seed} failed"), "{body}");
    assert!(body.contains("database connection pool is closed"));
    assert!(body.contains("Reference:"));
}

#[test]
fn formatted_templates_preserve_conditional_links() {
    let templates = pages::templates();
    let buttons = templates
        .get_template("profile-buttons.html")
        .unwrap()
        .render(minijinja::value::Serde(
            json!({"name":"Alice","title":"Tagged Games"}),
        ))
        .unwrap();
    let anchors = regex!(r"(?s)<a\b([^>]*)>(.*?)</a>");
    // The label follows the tab's icon.
    let tags = regex!(r"<[^>]*>");
    let tagged = anchors
        .captures_iter(&buttons)
        .find(|link| tags.replace_all(&link[2], "").trim() == "Tagged games")
        .expect("Tagged games profile tab");
    assert!(tagged[1].contains(r#"aria-current="page""#));
    assert!(
        !tagged[1].contains("href="),
        "The selected profile button must not link to itself"
    );
}

#[tokio::test]
async fn public_database_routes_filters_privacy_exports_and_html() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let app = router(db.pool.clone(), &config());
    #[expect(clippy::disallowed_methods, reason = "test SQL that sets up database state or failures directly")]
    sqlx::raw_sql(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip) VALUES
        (1,'Alice','alice','alice','test','127.0.0.1'),(2,'Bob','bob','bob','test','127.0.0.1'),
        (3,'<script>alert(1)</script>','<script>alert(1)</script>','<script>alert(1)</script>','test','127.0.0.1');
        INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
          seed,score,num_turns,end_condition,datetime_started,datetime_finished)
        SELECT id,'test',2,CASE WHEN id=3 THEN (SELECT id FROM variants WHERE recipe='r-y-g-b-p-t') ELSE 0 END,
          CASE WHEN id=3 THEN 120 END,CASE WHEN id=3 THEN 20 END,
          CASE WHEN id=3 THEN 'custom-seed' ELSE 'same' END,
          CASE WHEN id=1 THEN 25 WHEN id=2 THEN 15 ELSE 0 END,10,CASE WHEN id=2 THEN 5 ELSE 1 END,
          '2026-01-01T00:00:00Z'::timestamptz,'2026-01-01T01:00:00Z'::timestamptz FROM generate_series(1,3) id;
        INSERT INTO game_participants(game_id,user_id,seat)
          VALUES(1,1,0),(1,2,1),(2,1,0),(2,3,1),(3,1,0),(3,2,1);
        INSERT INTO game_tags(game_id,user_id,tag) VALUES(1,1,'mine'),(1,2,'other'),(3,1,'mine');
        INSERT INTO game_actions(game_id,actions) VALUES(3,'\\x000400');
        INSERT INTO game_participant_notes(game_id,seat,notes)
          SELECT game_id,seat,'{\"0\":\"<note>\"}' FROM game_participants WHERE game_id=3 AND user_id=1;
        INSERT INTO user_stats(user_id,variant_id,num_players,num_games,best_score,best_game_id)
          VALUES(1,0,2,1,25,1);")
        .execute(&db.pool).await.unwrap();
    sqlx::query!("UPDATE games SET datetime_started='2026-01-01T00:00:00.12345Z' WHERE id=3")
        .execute(&db.pool)
        .await
        .unwrap();
    for (path, total, len) in [
        ("/api/v1/history/Alice?limit=1", 3, 1),
        ("/api/v1/history/Alice/Bob?filter[score]=25", 1, 1),
        ("/api/v1/history/Alice?filter[recipe]=r-y-g-b-p-t", 1, 1),
        // The same suits in another order find the same variant.
        ("/api/v1/history/Alice?filter[recipe]=t-r-y-g-b-p", 1, 1),
        // A recipe that no variant has has no games.
        (
            "/api/v1/history/Alice?filter[recipe]=r-y-g-b-bk-wh_3crit_alt",
            0,
            0,
        ),
        (
            "/api/v1/history/Alice?filter[variant]=6&filter[recipe]=r-y-g-b-p",
            0,
            0,
        ),
        ("/api/v1/seed/same?filter[score]=15", 1, 1),
        ("/api/v1/history/Alice?offset=4&limit=2", 3, 0),
    ] {
        let (status, body) = request(app.clone(), path).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        let value: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(value["total"], total, "{path}");
        assert_eq!(value["games"].as_array().unwrap().len(), len, "{path}");
    }
    // Each sort column, direction, and filter assembles different SQL; exercise every one.
    for (path, total, first) in [
        ("/api/v1/history/Alice?sort=gameId&order=asc", 3, Some(1)),
        ("/api/v1/history/Alice?sort=gameId&order=desc", 3, Some(3)),
        (
            "/api/v1/history/Alice?sort=numPlayers&order=asc",
            3,
            Some(3),
        ),
        (
            "/api/v1/history/Alice?sort=numPlayers&order=desc",
            3,
            Some(3),
        ),
        ("/api/v1/history/Alice?sort=score&order=asc", 3, Some(3)),
        ("/api/v1/history/Alice?sort=score&order=desc", 3, Some(1)),
        ("/api/v1/history/Alice?filter[gameId]=2", 1, Some(2)),
        ("/api/v1/history/Alice?filter[numPlayers]=2", 3, Some(3)),
        ("/api/v1/history/Alice?filter[numPlayers]=3", 0, None),
        ("/api/v1/history/Alice?filter[score]=15", 1, Some(2)),
        ("/api/v1/history/Alice?filter[recipe]=r-y-g-b-p", 2, Some(2)),
        ("/api/v1/seed/same?sort=score&order=asc", 2, Some(2)),
        ("/api/v1/seed/same?filter[gameId]=1", 1, Some(1)),
        // The text filters match part of a name, ignoring case. A game must have a player for
        // each name, and a player's history leaves out its own players.
        ("/api/v1/history/Alice?filter[variant]=NO%20VAR", 2, Some(2)),
        ("/api/v1/history/Alice?filter[variant]=%20", 3, Some(3)),
        ("/api/v1/history/Alice?filter[player]=BO", 2, Some(3)),
        (
            "/api/v1/history/Alice?filter[player]=bob,%20script,",
            0,
            None,
        ),
        ("/api/v1/history/Alice?filter[player]=script", 1, Some(2)),
        (
            "/api/v1/history/Alice?filter[variant]=no&filter[player]=bob",
            1,
            Some(1),
        ),
        ("/api/v1/history/Alice?filter[player]=alice", 0, None),
        ("/api/v1/history/Alice?filter[player]=%25", 0, None),
        ("/api/v1/seed/same?filter[player]=alice", 2, Some(1)),
        // Values outside a column's type match nothing instead of failing in PostgreSQL.
        ("/api/v1/history/Alice?filter[score]=70000", 0, None),
        ("/api/v1/history/Alice?filter[gameId]=99999999999", 0, None),
    ] {
        let (status, body) = request(app.clone(), path).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        let value: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(value["total"], total, "{path}");
        assert_eq!(value["games"][0]["gameId"].as_i64(), first, "{path}");
    }
    let too_long = "a".repeat(hanabi_protocol::MAX_GAME_SEARCH_LENGTH + 1);
    let (status, body) = request(
        app.clone(),
        &format!("/api/v1/history/Alice?filter[player]={too_long}"),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert!(body.contains("at most"), "{body}");
    // Responses match their wire contracts, timestamps included.
    let (_, body) = request(app.clone(), "/api/v1/history/Alice").await;
    hanabi_protocol::validate::<hanabi_protocol::GamePage>(&serde_json::from_str(&body).unwrap())
        .unwrap();
    for (path, ids) in [
        ("/api/v1/history/Alice?start=2", vec![3, 2]),
        ("/api/v1/history/Alice?end=1", vec![1]),
        ("/api/v1/history/Alice?start=-99999999999", vec![3, 2, 1]),
        ("/api/v1/history/Alice?start=99999999999", vec![]),
        ("/api/v1/history/Alice?end=99999999999", vec![3, 2, 1]),
        ("/api/v1/history/Alice?end=-99999999999", vec![]),
        ("/api/v1/seed/same?start=2", vec![2]),
    ] {
        let (status, body) = request(app.clone(), path).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        let value: Value = serde_json::from_str(&body).unwrap();
        let actual: Vec<_> = value["games"]
            .as_array()
            .unwrap()
            .iter()
            .map(|game| game["gameId"].as_i64().unwrap())
            .collect();
        assert_eq!(value["total"], actual.len(), "{path}");
        assert_eq!(actual, ids, "{path}");
    }
    let (status, body) = request(
        app.clone(),
        "/api/v1/history/Alice?sort=score&order=asc&limit=1",
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["games"][0]["gameId"],
        3
    );
    let (_, body) = request(app.clone(), "/api/v1/history/Alice?start=3&end=3").await;
    let full = serde_json::from_str::<Value>(&body).unwrap()["games"].take();
    assert_eq!(full.as_array().unwrap().len(), 1);
    assert_eq!(full[0]["startedAt"], "2026-01-01T00:00:00.123Z");
    assert_eq!(full[0]["finishedAt"], "2026-01-01T01:00:00.000Z");
    for (page, expected) in [(0, vec![1]), (1, vec![2]), (2, vec![])] {
        let (status, body) = request(
            app.clone(),
            &format!("/api/v1/seed/same?limit=1&offset={page}"),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        let games: Vec<Value> =
            serde_json::from_value(serde_json::from_str::<Value>(&body).unwrap()["games"].take())
                .unwrap();
        assert_eq!(
            games
                .iter()
                .map(|game| game["gameId"].as_i64().unwrap())
                .collect::<Vec<_>>(),
            expected
        );
        for game in games {
            assert_eq!(game["playerNames"].as_array().unwrap().len(), 2);
            assert!(game["options"]["variantRecipe"].is_string());
        }
    }
    let (status, body) = request(app.clone(), "/api/v1/seed/same").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["total"], 2);
    assert!(full[0]["options"]["timeControl"].is_object());
    assert_eq!(full[0]["options"]["variantRecipe"], "r-y-g-b-p-t");
    let (_, body) = request(app.clone(), "/api/v1/tags/Alice").await;
    let tagged: Value = serde_json::from_str(&body).unwrap();
    hanabi_protocol::validate::<hanabi_protocol::GamePage>(&tagged).unwrap();
    assert_eq!(tagged["total"], 2);
    assert!(
        tagged["games"]
            .as_array()
            .unwrap()
            .iter()
            .all(|g| g["tags"] == json!(["mine"]))
    );
    // The tagged games are paged like the other game lists.
    let (_, body) = request(app.clone(), "/api/v1/tags/Alice?limit=1&offset=1").await;
    let page: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(page["games"].as_array().unwrap().len(), 1);
    assert_eq!(page["total"], 2);
    let (_, body) = request(app.clone(), "/api/v1/tag/%20MINE%20").await;
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["total"], 2);
    // The remaining public pages have JSON routes with the same data.
    let (status, body) = request(app.clone(), "/api/v1/profile/Alice").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let scores = serde_json::from_str::<Value>(&body).unwrap();
    hanabi_protocol::validate::<hanabi_protocol::PlayerProfile>(&scores).unwrap();
    assert_eq!(scores["name"], "Alice");
    // The profile page shows the same data.
    let (_, page) = request(app.clone(), "/profile/Alice").await;
    let mut table = page_table(&page);
    assert_eq!(
        table.as_object_mut().unwrap().remove("type"),
        Some(json!("profile"))
    );
    assert_eq!(table, scores);
    // Game 2 was terminated.
    assert_eq!(scores["statistics"]["numGames"], 3);
    assert_eq!(scores["statistics"]["numGamesNormal"], 2);
    assert_eq!(scores["statistics"]["timePlayedSeconds"], 3 * 60 * 60);
    let (status, body) = request(app.clone(), "/api/v1/seed/same/stats").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let seed = serde_json::from_str::<Value>(&body).unwrap();
    hanabi_protocol::validate::<hanabi_protocol::SeedStatistics>(&seed).unwrap();
    assert_eq!(seed["numGames"], 2);
    assert_eq!(seed["numMaxScores"], 1);
    assert_eq!(seed["maxScoreRate"], 50.0);
    assert_eq!(seed["averageScore"], 20.0);
    assert_eq!(seed["maxScore"], 25);
    assert!(seed.get("difficulty").is_none());
    // A seed named "stats" is a game list, not the statistics route.
    let (status, body) = request(app.clone(), "/api/v1/seed/stats").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let stats_seed = serde_json::from_str::<Value>(&body).unwrap();
    hanabi_protocol::validate::<hanabi_protocol::GamePage>(&stats_seed).unwrap();
    assert_eq!(stats_seed["total"], 0);
    let (status, body) = request(app.clone(), "/export/3").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let export: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(export["seed"], "custom-seed");
    // Game 3 is in 6 Suits.
    let six_suits = hanabi_engine::find_variant_by_recipe("r-y-g-b-p-t")
        .unwrap()
        .unwrap();
    assert_eq!(
        export["deck"],
        serde_json::to_value(
            crate::game::seeded_deck(i32::try_from(six_suits.id).unwrap(), "custom-seed").unwrap()
        )
        .unwrap()
    );
    assert_eq!(export["actions"].as_array().unwrap().len(), 1);
    assert_eq!(export["notes"], json!([["<note>"], []]));
    assert_eq!(export["options"]["variantRecipe"], "r-y-g-b-p-t");
    let (_, body) = request(app.clone(), "/export/1").await;
    assert_eq!(
        serde_json::from_str::<Value>(&body).unwrap()["seed"],
        "same"
    );
    for path in [
        "/profile/Alice",
        "/history/Alice/Bob",
        "/tags/Alice",
        "/seed/same",
        "/tag/mine",
        "/shared-missing-scores/2/Alice/Bob",
    ] {
        let (status, body) = request(app.clone(), path).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        assert!(body.contains("id=\"main\""), "{path}");
    }
    // The tagged games pages load the games from the API.
    let (_, body) = request(app.clone(), "/tags/Alice").await;
    assert_eq!(page_table(&body)["apiPath"], "/api/v1/tags/Alice");
    let (_, body) = request(app.clone(), "/tag/mine").await;
    assert_eq!(page_table(&body)["apiPath"], "/api/v1/tag/mine");
    let (_, body) = request(app.clone(), "/history/Alice").await;
    assert_eq!(page_table(&body)["list"], "history");
    // The "Best scores" tab lists each curated variant by its recipe, with each player count that
    // the player played, and the game that set each score. The count has every game, including the
    // terminated game 2.
    let (status, body) = request(app.clone(), "/best-scores/Alice").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let rows = page_table(&body)["rows"].clone();
    assert_eq!(
        rows[0],
        json!({
            "recipe": "r-y-g-b-p",
            "variantName": "No Variant",
            "maxScore": 25,
            "scores": [{"numPlayers": 2, "score": 25, "gameId": 1, "numGames": 2}],
        }),
        "{rows}"
    );
    let curated: Vec<&String> = curated_variant_groups()
        .iter()
        .flat_map(|group| &group.recipes)
        .collect();
    assert_eq!(rows.as_array().unwrap().len(), curated.len());
    // At startup, the server creates each curated variant that no table has used yet.
    let critical_twos = rows
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["recipe"] == "r-y-g-b-p-t_2crit")
        .unwrap();
    assert_eq!(critical_twos["variantName"], "Critical Twos (6 Suits)");
    assert_eq!(critical_twos["scores"], json!([]));
    // A player's time counts each game once rather than once per player.
    let (_, body) = request(app.clone(), "/profile/Alice").await;
    let statistics = &page_table(&body)["statistics"];
    assert_eq!(
        [
            &statistics["numGames"],
            &statistics["numGamesNormal"],
            &statistics["timePlayedSeconds"],
        ],
        [&json!(3), &json!(2), &json!(3 * 60 * 60)],
        "{statistics}"
    );
    let (status, body) = request(
        app.clone(),
        "/profile/%3Cscript%3Ealert%281%29%3C%2Fscript%3E",
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(!body.contains("<script>alert(1)</script>"));
    assert!(body.contains("&lt;script&gt;"));
    assert!(body.contains("/history/%3Cscript%3Ealert%281%29%3C%2Fscript%3E"));
    let missing_variants = |body: &str| -> Vec<Value> {
        page_table(body)["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| row["variantName"].clone())
            .collect()
    };
    let (_, body) = request(
        app.clone(),
        "/shared-missing-scores/2/Alice/Bob?excludePlayers=Bob",
    )
    .await;
    assert!(!missing_variants(&body).contains(&json!("No Variant")));
    let (_, body) = request(
        app.clone(),
        "/shared-missing-scores/2/Alice/Bob?excludePlayers=Alice",
    )
    .await;
    assert!(missing_variants(&body).contains(&json!("No Variant")));
    // The API routes give the same data as the pages.
    let (status, api) = request(
        app.clone(),
        "/api/v1/shared-missing-scores/2/Alice/Bob?excludePlayers=Alice",
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{api}");
    let mut table = page_table(&body);
    table.as_object_mut().unwrap().remove("type");
    assert_eq!(serde_json::from_str::<Value>(&api).unwrap(), table);
    let (_, page) = request(app.clone(), "/best-scores/Alice").await;
    let (status, api) = request(app.clone(), "/api/v1/best-scores/Alice").await;
    assert_eq!(status, StatusCode::OK, "{api}");
    assert_eq!(
        serde_json::from_str::<Value>(&api).unwrap(),
        page_table(&page)["rows"]
    );
    // The page lists only curated variants, in the order of their groups, with each recipe.
    let rows = page_table(&body)["rows"].as_array().unwrap().clone();
    let curated: Vec<&String> = curated_variant_groups()
        .iter()
        .flat_map(|group| &group.recipes)
        .collect();
    let recipes: Vec<&String> = curated
        .iter()
        .copied()
        .filter(|recipe| rows.iter().any(|row| row["recipe"] == ***recipe))
        .collect();
    assert_eq!(recipes.len(), rows.len(), "{rows:?}");
    assert!(
        rows.iter()
            .zip(&recipes)
            .all(|(row, recipe)| row["recipe"] == **recipe),
        "{rows:?}"
    );
    // A curated recipe that no table has used is missing, with the name that the server gives it.
    assert!(
        rows.iter()
            .any(|row| row["variantName"] == "Critical Twos (6 Suits)"),
        "{rows:?}"
    );
    // With "scope=all", the API routes also show the variants that are not curated, such as the
    // 6 Suits variant of game 3.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO user_stats(user_id,variant_id,num_players,num_games,best_score,best_game_id)
          SELECT 1,id,2,4,10,3 FROM variants WHERE recipe='r-y-g-b-p-t'",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let api_row = async |path: &str, recipe: &str| {
        let (status, body) = request(app.clone(), path).await;
        assert_eq!(status, StatusCode::OK, "{path}: {body}");
        let value: Value = serde_json::from_str(&body).unwrap();
        let rows = value.get("rows").unwrap_or(&value).as_array().unwrap();
        rows.iter().find(|row| row["recipe"] == recipe).cloned()
    };
    for path in [
        "/api/v1/best-scores/Alice",
        "/api/v1/best-scores/Alice?scope=curated",
        "/api/v1/shared-missing-scores/2/Alice/Bob",
    ] {
        assert_eq!(api_row(path, "r-y-g-b-p-t").await, None, "{path}");
    }
    assert_eq!(
        api_row("/api/v1/best-scores/Alice?scope=all", "r-y-g-b-p-t")
            .await
            .unwrap()["scores"],
        json!([{"numPlayers": 2, "score": 10, "gameId": 3, "numGames": 1}])
    );
    assert!(
        api_row("/api/v1/best-scores/Alice?scope=all", "r-y-g-b-p")
            .await
            .is_some()
    );
    assert_eq!(
        api_row(
            "/api/v1/shared-missing-scores/2/Alice/Bob?scope=all",
            "r-y-g-b-p-t"
        )
        .await
        .unwrap()["score"],
        10
    );
    // A variant filter no longer exists.
    let (status, _) = request(
        app.clone(),
        "/shared-missing-scores/2/Alice/Bob?excludeVariants=Pink",
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    for (path, status, text) in [
        ("/profile", 400, "specify a player"),
        ("/history/Missing/Alice/alice", 404, "No player is named"),
        ("/api/v1/history/Alice/alice", 400, "same player twice"),
        (
            "/api/v1/history/Alice?filter[score]=no",
            400,
            "Invalid numeric filter",
        ),
        (
            "/api/v1/history/Alice?offset=9007199254740992&limit=100",
            400,
            "The offset must be",
        ),
        ("/api/v1/seed/same?limit=0", 400, "The limit must be"),
        (
            "/api/v1/best-scores/Alice?scope=some",
            400,
            "must be \\\"curated\\\" or \\\"all\\\"",
        ),
        // Every URL rejects a parameter that it does not take, or one repeated.
        ("/api/v1/history/Alice?limit=0", 400, "The limit must be"),
        ("/api/v1/history/Alice?offset=-1", 400, "The offset must be"),
        (
            "/api/v1/history/Alice?utm_source=x",
            400,
            "This URL takes: offset",
        ),
        (
            "/api/v1/history/Alice?limit=1&limit=2",
            400,
            "more than once",
        ),
        ("/api/v1/history/Alice?order=up", 400, "asc or desc"),
        ("/api/v1/history/Alice?sort=variant", 400, "Sort by one of"),
        (
            "/api/v1/history/Alice?filter[score]=",
            400,
            "Invalid numeric filter",
        ),
        (
            "/api/v1/seed/same?filter[numPlayers]=2",
            400,
            "Unknown query parameter",
        ),
        // The games on a seed share its variant.
        (
            "/api/v1/seed/same?filter[variant]=no",
            400,
            "Unknown query parameter",
        ),
        ("/api/v1/variants?offset=1", 400, "takes no parameters"),
        ("/api/v1/profile/Alice?limit=1", 400, "takes no parameters"),
        (
            "/api/v1/seed/same/stats?limit=1",
            400,
            "takes no parameters",
        ),
        ("/api/v1/history/Alice?start=x", 400, "must be an integer"),
        ("/history/Alice?api", 400, "Unknown query parameter"),
        ("/lobby?utm_source=x", 400, "Unknown query parameter"),
        ("/lobby?login=", 400, "cannot be empty"),
        ("/api/v1/seed/no-games/stats", 404, "has no games"),
        (
            format!("/api/v1/seed/same?limit={}", MAX_API_PAGE_LIMIT + 1).as_str(),
            400,
            "The limit must be",
        ),
        ("/api/v1/seed/same?offset=-1", 400, "The offset must be"),
        (
            "/api/v1/seed/same?limit=100&offset=9223372036854775807",
            400,
            "offset",
        ),
        ("/api/v1/history-full/Alice", 404, ""),
        // A profile was at "/scores" before.
        ("/scores/Alice", 404, ""),
        ("/export", 400, "specify a database"),
        ("/export/no", 400, "not a valid database"),
        ("/export/99999", 404, "does not exist"),
        ("/shared-missing-scores/2/Alice", 400, "specify at least"),
        (
            "/shared-missing-scores/2/Alice/Bob?excludePlayers=Alice,Bob",
            400,
            "exclude every",
        ),
        ("/api/v1/tag/%20", 400, "cannot be blank"),
        // PostgreSQL text cannot hold a NUL character.
        ("/seed/%00", 400, "NUL character"),
        ("/api/v1/seed/a%00b/stats", 400, "NUL character"),
        (
            "/api/v1/history/Alice?filter[player]=%00",
            400,
            "NUL character",
        ),
    ] {
        let (actual, body) = request(app.clone(), path).await;
        assert_eq!(actual.as_u16(), status, "{path}: {body}");
        assert!(body.contains(text), "{path}: {body}");
    }
    // A long filter is refused, so that it cannot cost much time to check.
    let too_many_terms = vec!["x"; pages::MAX_FILTER_TERMS + 1].join(",");
    let too_long = "x".repeat(pages::MAX_FILTER_LENGTH + 1);
    for (path, status, text) in [
        (
            format!("/shared-missing-scores/2/Alice/Bob?excludePlayers={too_many_terms}"),
            400,
            "at most",
        ),
        (
            format!("/shared-missing-scores/2/Alice/Bob?excludePlayers={too_long}"),
            400,
            "at most",
        ),
        (
            format!(
                "/shared-missing-scores/2/Alice/Bob?excludePlayers={}",
                vec!["x"; pages::MAX_FILTER_TERMS].join(",")
            ),
            200,
            "",
        ),
    ] {
        let (actual, body) = request(app.clone(), &path).await;
        assert_eq!(actual.as_u16(), status, "{path}: {body}");
        assert!(body.contains(text), "{path}: {body}");
    }
    sqlx::query!("INSERT INTO ip_restrictions(ip,restriction) SELECT '127.0.0.5',id FROM ip_restriction_types WHERE name='ban'")
        .execute(&db.pool)
        .await
        .unwrap();
    let mut req = Request::builder()
        .uri("/api/v1/variants")
        .body(Body::empty())
        .unwrap();
    req.extensions_mut()
        .insert(ConnectInfo("127.0.0.5:9999".parse::<SocketAddr>().unwrap()));
    let (status, body) = response(app.clone().oneshot(req).await.unwrap()).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let error: hanabi_protocol::Notice = serde_json::from_str(&body).unwrap();
    assert!(error.message.contains("banned"));
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
        SELECT id,'Player'||id,'player'||id,'player'||id,'test','127.0.0.1' FROM generate_series(4,7) id;
        INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
        seed,score,num_turns,end_condition,datetime_started,datetime_finished)
        SELECT 4,name,5,variant_id,time_base,time_per_turn,
        'five-player',score,num_turns,end_condition,datetime_started,datetime_finished
        FROM games WHERE id=1;
        INSERT INTO game_participants(game_id,user_id,seat)
        SELECT 4,id,id-3 FROM generate_series(4,7) id;
        INSERT INTO game_participants(game_id,user_id,seat) VALUES(4,1,0);",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let (status, body) = request(
        app.clone(),
        "/api/v1/history/Alice/Player4/Player5/Player6/Player7",
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let value: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(value["total"], 1);
    assert_eq!(value["games"][0]["gameId"], 4);
    let (status, body) = request(
        app.clone(),
        "/shared-missing-scores/5/Alice/Player4/Player5/Player6/Player7",
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(
        page_table(&body)["rows"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["numPlayers"] == 5)
    );
    sqlx::query!("UPDATE game_participants SET seat=3 WHERE game_id=1 AND user_id=2")
        .execute(&db.pool)
        .await
        .unwrap();
    let (status, body) = request(app, "/export/1").await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{body}");
    assert!(body.contains("players do not match its seats: 1"), "{body}");
    db.close().await;
}

#[tokio::test]
async fn seed_page_ranks_the_seed_among_seeds_with_its_prefix() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    // The seeds' averages are 25, 20, 20, and 10. The "e" seed has another hand size, so it is not
    // compared.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
          seed,score,num_turns,end_condition,datetime_started,datetime_finished)
        SELECT id,'test',2,0,NULL,NULL,seed,score,10,1,
          '2026-01-01T00:00:00Z','2026-01-01T01:00:00Z'
        FROM (VALUES(1,'p2v0s1',25),(2,'p2v0s2',15),(3,'p2v0s2',25),(4,'p2v0s3',20),(5,'p2v0s4',10),
          (6,'p2v0e1',0)) AS g(id,seed,score);",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let app = router(db.pool.clone(), &config());
    let (status, body) = request(app, "/api/v1/seed/p2v0s2/stats").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let statistics = serde_json::from_str::<Value>(&body).unwrap();
    assert_eq!(statistics["numGames"], 2);
    assert_eq!(statistics["numMaxScores"], 1);
    assert_eq!(statistics["averageScore"], 20.0);
    assert_eq!(statistics["variantRecipe"], "r-y-g-b-p");
    assert_eq!(statistics["numPlayers"], 2);
    // Harder than the seed that averages 25, and tied with the other seed that averages 20.
    assert_eq!(statistics["difficulty"]["percentile"], 50.0);
    assert_eq!(statistics["difficulty"]["numSeeds"], 3);
}

#[tokio::test]
async fn seed_page_shows_only_the_variant_of_its_seed() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    // The extra options became variants, but their games kept their seeds.
    crate::store::variant_for_recipe(&db.pool, "r-y-g-b-p_deckplays")
        .await
        .unwrap();
    db.user("Alice").await;
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO games(id,name,num_players,variant_id,seed,score,num_turns,end_condition,
          datetime_started,datetime_finished)
        SELECT id,'test',2,
          CASE WHEN id=3 THEN (SELECT id FROM variants WHERE recipe='r-y-g-b-p_deckplays') ELSE 0 END,
          'p2v0s5',score,10,1,'2026-01-01T00:00:00Z','2026-01-01T01:00:00Z'
        FROM (VALUES(1,25),(2,15),(3,0)) AS g(id,score);
        INSERT INTO game_participants(game_id,user_id,seat)
          SELECT g.id,u.id,0 FROM games g, users u WHERE u.username='Alice';",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let app = router(db.pool.clone(), &config());
    let (status, body) = request(app.clone(), "/api/v1/seed/p2v0s5?sort=gameId&order=asc").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let page = serde_json::from_str::<Value>(&body).unwrap();
    let ids: Vec<_> = page["games"]
        .as_array()
        .unwrap()
        .iter()
        .map(|game| game["gameId"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, [1, 2]);
    let (status, body) = request(app.clone(), "/api/v1/seed/p2v0s5/stats").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let statistics = serde_json::from_str::<Value>(&body).unwrap();
    assert_eq!(statistics["numGames"], 2);
    assert_eq!(statistics["averageScore"], 20.0);
    assert_eq!(statistics["variantRecipe"], "r-y-g-b-p");
    // A game counts the games on its seed's page. A game of another variant is not on it.
    let (status, body) = request(app.clone(), "/api/v1/history/Alice").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let page = serde_json::from_str::<Value>(&body).unwrap();
    let counts: std::collections::BTreeMap<_, _> = page["games"]
        .as_array()
        .unwrap()
        .iter()
        .map(|game| {
            (
                game["gameId"].as_i64().unwrap(),
                game["numGamesOnSeed"].as_i64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        counts,
        std::collections::BTreeMap::from([(1, 2), (2, 2), (3, 1)])
    );
}

#[tokio::test]
async fn profile_counts_wins_toward_achievements() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    // Games 1 to 9 are wins in No Variant. Game 10 is of "One Extra Card", game 11 is of "All
    // or Nothing", and game 12 does not reach the max score. Game 13 is a win in Rainbow. Games 14
    // and 16 are wins in Rainbow (6 Suits) and Rainbow (4 Suits), which do not count toward
    // Rainbow. Game 16 has 4 players, and Rainbow (4 Suits) is not a curated variant, so it does
    // not count toward the 4-player achievement. Game 19 is a win in Pink with 4 players. Game 20
    // is a win in No Variant with 2 players, which does not count. Games 21 and 22 are wins in
    // Rainbow-Fives and Rainbow-Ones (6 Suits). Only game 21 counts toward Rainbow-Fives.
    // Game 23 is a win in Ambiguous (6 Suits). Games 24 and 25 are wins in Up or Down and
    // Up or Down (6 Suits). Only game 25 counts toward Up or Down. Games 26, 27, and 28 are wins
    // in Black (6 Suits), Critical Fours (6 Suits), and Totally Blind. Totally Blind does not
    // count toward Color Blind or Number Blind. "Lights Out" leaves out Black. Game 29 is a
    // win in Critical Fours & Rainbow (6 Suits), which does not count toward Critical Fours. The
    // wins with 3 players in curated variants are games 1 to 9, 13, 21, 23, and 25 to 28.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
          VALUES(1,'Alice','alice','alice','test','127.0.0.1');
        INSERT INTO variants(id,recipe) VALUES(9000,'r-y-g-b-p_extracard'),(9001,'r-y-g-b-p_allornothing');
        INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,seed,
          score,num_turns,end_condition,datetime_started,datetime_finished)
        SELECT id,'test',CASE id WHEN 20 THEN 2 WHEN 19 THEN 4 WHEN 16 THEN 4 ELSE 3 END,variant,NULL,NULL,
          's'||id,score,10,1,
          '2026-01-01T00:00:00Z'::timestamptz+make_interval(days=>id),
          '2026-01-01T01:00:00Z'::timestamptz+make_interval(days=>id)
        FROM (SELECT id,CASE id WHEN 10 THEN 9000 WHEN 11 THEN 9001 ELSE 0 END AS variant,
            CASE WHEN id=12 THEN 20 ELSE 25 END AS score
          FROM generate_series(1,12) id
          UNION ALL SELECT g.id,variants.id,g.score FROM (VALUES(13,'r-y-g-b-ra',25),
            (14,'r-y-g-b-p-ra',30),(16,'r-y-g-ra',20),(19,'r-y-g-b-pi',25),(20,'r-y-g-b-p',25),
            (21,'r-y-g-b-p_5ra',25),(22,'r-y-g-b-p-t_1ra',30),
            (23,'tomato-mahogany-emerald-olive-berry-navy',30),(24,'r-y-g-b-p_updown',25),
            (25,'r-y-g-b-p-t_updown',30),(26,'r-y-g-b-p-bk',30),(27,'r-y-g-b-p-t_4crit',30),
            (28,'r-y-g-b-p_cb_nb',25),(29,'r-y-g-b-p-ra_4crit',30)) AS g(id,recipe,score)
            JOIN variants USING (recipe)) AS g(id,variant,score);
        INSERT INTO game_participants(game_id,user_id,seat) SELECT id,1,0 FROM generate_series(1,16) id WHERE id<>15;
        INSERT INTO game_participants(game_id,user_id,seat) VALUES(19,1,0),(20,1,0),(21,1,0),(22,1,0),(23,1,0),
          (24,1,0),(25,1,0),(26,1,0),(27,1,0),(28,1,0),(29,1,0);",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let app = router(db.pool.clone(), &config());
    let (status, body) = request(app.clone(), "/profile/Alice").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let table = page_table(&body);
    let shown = table["achievements"].as_array().unwrap();
    assert_eq!(shown.len(), crate::achievements::ACHIEVEMENTS.len());
    // The 9 No Variant wins with 3 players in a row. Games 10 and 11, of One Extra Card and All or
    // Nothing, are other variants, so they do not break it.
    assert_eq!(
        table["statistics"]["bestStreak"],
        json!({"length":9,"variantRecipe":"r-y-g-b-p","variantName":"No Variant","numPlayers":3})
    );
    // The achievements with wins. The others have none.
    let progress = HashMap::from([
        ("noVariant10Wins", 9),
        ("noVariant100Wins", 9),
        ("rainbow10Wins", 1),
        ("pink10Wins", 1),
        ("threePlayers10Wins", 10),
        ("fourPlayers10Wins", 1),
        ("noVariant5Streak", 5),
        ("rainbowFives10Wins", 1),
        ("ambiguous10Wins", 1),
        ("upOrDown10Wins", 1),
        ("black10Wins", 1),
        ("criticalFours10Wins", 1),
        ("totallyBlind10Wins", 1),
    ]);
    for achievement in shown {
        let id = achievement["id"].as_str().unwrap();
        let expected = progress.get(id).copied().unwrap_or(0);
        assert_eq!(achievement["progress"], expected, "{achievement}");
        // The tenth win with 3 players is game 13, and the fifth win in a row is game 5.
        if id == "threePlayers10Wins" {
            assert_eq!(achievement["dateUnlocked"], "2026-01-14T01:00:00.000Z");
        } else if id == "noVariant5Streak" {
            assert_eq!(achievement["dateUnlocked"], "2026-01-06T01:00:00.000Z");
        } else {
            assert!(achievement.get("dateUnlocked").is_none(), "{achievement}");
        }
    }
    // The tenth win unlocks the first achievement, and later wins do not move the date.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
          seed,
          score,num_turns,end_condition,datetime_started,datetime_finished)
        SELECT id,'test',3,0,NULL,NULL,'s'||id,25,10,
          1,'2026-02-01T00:00:00Z'::timestamptz+make_interval(days=>id),
          '2026-02-01T01:00:00Z'::timestamptz+make_interval(days=>id)
        FROM generate_series(17,18) id;
        INSERT INTO game_participants(game_id,user_id,seat) SELECT id,1,0 FROM generate_series(17,18) id;",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let (status, body) = request(app.clone(), "/api/v1/profile/Alice").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let scores = serde_json::from_str::<Value>(&body).unwrap();
    hanabi_protocol::validate::<hanabi_protocol::PlayerProfile>(&scores).unwrap();
    let of = |scores: &Value, id: &str| {
        scores["achievements"]
            .as_array()
            .unwrap()
            .iter()
            .find(|achievement| achievement["id"] == id)
            .unwrap()
            .clone()
    };
    let achievement = of(&scores, "noVariant10Wins");
    assert_eq!(achievement["progress"], 10);
    assert_eq!(achievement["dateUnlocked"], "2026-02-18T01:00:00.000Z");
    // The 11 wins count toward the next achievement, which they do not unlock.
    let achievement = of(&scores, "noVariant100Wins");
    assert_eq!(achievement["progress"], 11);
    assert!(achievement.get("dateUnlocked").is_none());
    // A game with another number of players does not break a streak, even in the same variant.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
          seed,
          score,num_turns,end_condition,datetime_started,datetime_finished)
        VALUES(99,'test',4,0,NULL,NULL,'s99',0,10,
          2,'2026-01-05T12:00:00Z','2026-01-05T13:00:00Z');
        INSERT INTO game_participants(game_id,user_id,seat) VALUES(99,1,0);",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let (_, body) = request(app, "/api/v1/profile/Alice").await;
    let scores = serde_json::from_str::<Value>(&body).unwrap();
    assert_eq!(scores["statistics"]["bestStreak"]["length"], 9);
    let mut connection = db.pool.acquire().await.unwrap();
    crate::achievements::assert_both_ways_agree(&mut connection).await;
    drop(connection);
    db.close().await;
}

#[tokio::test]
async fn profile_unlocks_the_dark_suits_achievement_with_a_win_in_each() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let dark_variants: Vec<i32> = [
        "Dark Rainbow",
        "Dark Pink",
        "Gray",
        "Dark Brown",
        "Dark Omni",
        "Dark Null",
        "Cocoa Rainbow",
        "Gray Pink",
        "Dark Prism",
        "Dark Orange",
    ]
    .iter()
    .map(|suit| {
        let name = format!("{suit} (6 Suits)");
        let variant = hanabi_engine::get_variant(&name).unwrap();
        i32::try_from(variant.id).unwrap()
    })
    .collect();
    // Game N is a win in the Nth dark variant, on day N. The first dark variant has a second win
    // (game 11), on day 11, which does not count again. The last dark variant has no win yet.
    let games = |rows: &[(usize, i32)]| {
        let values = rows
            .iter()
            .map(|(id, variant)| format!("({id},{variant})"))
            .collect::<Vec<_>>()
            .join(",");
        format!(
            "INSERT INTO games(id,name,num_players,variant_id,time_base,time_per_turn,
              seed,
              score,num_turns,end_condition,datetime_started,datetime_finished)
            SELECT id,'test',3,variant,NULL,NULL,'s'||id,30,10,1,'2026-01-01T00:00:00Z'::timestamptz+make_interval(days=>id),
              '2026-01-01T01:00:00Z'::timestamptz+make_interval(days=>id)
            FROM (VALUES{values}) AS g(id,variant);
            INSERT INTO game_participants(game_id,user_id,seat)
            SELECT id,1,0 FROM (VALUES{values}) AS g(id,variant);"
        )
    };
    let mut first: Vec<(usize, i32)> = dark_variants[..dark_variants.len() - 1]
        .iter()
        .enumerate()
        .map(|(index, &variant)| (index + 1, variant))
        .collect();
    first.push((11, dark_variants[0]));
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
          VALUES(1,'Alice','alice','alice','test','127.0.0.1');
        {}",
        games(&first)
    )))
    .execute(&db.pool)
    .await
    .unwrap();
    let app = router(db.pool.clone(), &config());
    let dark = |scores: &Value| {
        scores["achievements"]
            .as_array()
            .unwrap()
            .iter()
            .find(|achievement| achievement["id"] == "darkSuitsWins")
            .unwrap()
            .clone()
    };
    let (_, body) = request(app.clone(), "/api/v1/profile/Alice").await;
    let achievement = dark(&serde_json::from_str(&body).unwrap());
    assert_eq!(achievement["progress"], dark_variants.len() - 1);
    assert_eq!(achievement["goal"], dark_variants.len());
    assert!(achievement.get("dateUnlocked").is_none());
    // A win in the last dark variant, on day 12, unlocks it.
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state directly"
    )]
    sqlx::raw_sql(sqlx::AssertSqlSafe(games(&[(
        12,
        *dark_variants.last().unwrap(),
    )])))
    .execute(&db.pool)
    .await
    .unwrap();
    let (_, body) = request(app, "/api/v1/profile/Alice").await;
    let achievement = dark(&serde_json::from_str(&body).unwrap());
    assert_eq!(achievement["progress"], dark_variants.len());
    assert_eq!(achievement["dateUnlocked"], "2026-01-13T01:00:00.000Z");
    db.close().await;
}

#[tokio::test]
async fn profile_shows_the_h_group_level_only_with_the_h_group_features() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    let set_settings = |settings: &str| {
        format!(
            "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip,
              settings)
            VALUES(1,'Alice','alice','alice','test','127.0.0.1','{settings}')
            ON CONFLICT (id) DO UPDATE SET settings=EXCLUDED.settings;"
        )
    };
    let app = router(db.pool.clone(), &config());
    for (settings, expected) in [
        (r#"{"hGroupConventions":true,"hGroupLevel":5}"#, json!(5)),
        (r#"{"hGroupLevel":5}"#, Value::Null),
        (r#"{"hGroupConventions":true}"#, Value::Null),
    ] {
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state directly"
        )]
        sqlx::raw_sql(sqlx::AssertSqlSafe(set_settings(settings)))
            .execute(&db.pool)
            .await
            .unwrap();
        let (_, body) = request(app.clone(), "/api/v1/profile/Alice").await;
        let profile = serde_json::from_str::<Value>(&body).unwrap();
        assert_eq!(profile["statistics"]["hGroupLevel"], expected, "{settings}");
    }
    db.close().await;
}

#[test]
fn each_curated_recipe_is_the_most_canonical_recipe_of_its_game() {
    for recipe in curated_variant_groups()
        .iter()
        .flat_map(|group| &group.recipes)
    {
        let name = hanabi_engine::recipe_name(recipe).unwrap();
        let variant = hanabi_engine::variant_from_recipe(recipe, 0, &name).unwrap();
        // A table that asks for a recipe gets the variant of the most canonical one.
        assert_eq!(
            hanabi_engine::most_canonical_recipe(&variant, || false)
                .unwrap()
                .as_ref(),
            Some(recipe),
            "curatedVariants.json"
        );
    }
}

/// Large pages of the API read slowly. When many come at once, they must not take every connection
/// of the lobby pool, which also serves the public pages and the lobby's statistics.
#[tokio::test]
async fn large_api_pages_leave_lobby_connections_free() {
    let Some(db) = crate::accounts::test_support::TestDb::create().await else {
        return;
    };
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::raw_sql(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
          VALUES(1,'Alice','alice','alice','test','127.0.0.1');
        INSERT INTO games(id,name,num_players,variant_id,seed,score,num_turns,end_condition,
          datetime_started,datetime_finished)
          VALUES(1,'test',2,0,'same',25,10,1,now(),now());
        INSERT INTO game_participants(game_id,user_id,seat) VALUES(1,1,0);",
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let lobby = PgPoolOptions::new()
        .max_connections(crate::store::LOBBY_READ_CONNECTIONS)
        .acquire_timeout(crate::store::LOBBY_READ_TIMEOUT)
        .connect_with(db.pool.connect_options().as_ref().clone())
        .await
        .unwrap();
    let app = router(lobby.clone(), &config());
    // The lock makes each large page wait until the test releases it.
    let mut lock = db.pool.begin().await.unwrap();
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up database state or failures directly"
    )]
    sqlx::raw_sql("LOCK TABLE game_tags IN ACCESS EXCLUSIVE MODE")
        .execute(&mut *lock)
        .await
        .unwrap();
    let path = format!(
        "/api/v1/history/Alice?limit={}",
        hanabi_protocol::MAX_PAGE_LIMIT + 1
    );
    let pages: Vec<_> = (0..crate::store::LOBBY_READ_CONNECTIONS)
        .map(|_| {
            let (app, path) = (app.clone(), path.clone());
            tokio::spawn(async move { request(app, &path).await })
        })
        .collect();
    loop {
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state or failures directly"
        )]
        let waiting: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_stat_activity
             WHERE datname=current_database() AND wait_event_type='Lock'",
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        if waiting > 0 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    // Let the other pages ask for their connections.
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    let reader = lobby.acquire().await;
    assert!(reader.is_ok(), "{reader:?}");
    drop(reader);
    lock.commit().await.unwrap();
    for page in pages {
        let (status, body) = page.await.unwrap();
        assert_eq!(status, StatusCode::OK, "{body}");
    }
}
