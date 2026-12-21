use super::*;
use crate::accounts::{normalize_username, test_support::TestDb};
use anyhow::Result;
use serde_json::{Value, json};
use std::collections::HashMap;

fn caller(id: i32, name: &str) -> Identity {
    Identity {
        user: UserId::new(id).unwrap(),
        name: name.into(),
        normalized_name: normalize_username(name),
        ip: std::net::Ipv4Addr::LOCALHOST.into(),
        bot: false,
    }
}

/// Changes one setting the way a `settings` command does, after the same check.
async fn set_setting(pool: &PgPool, id: UserId, name: &str, value: &Value) -> Result<()> {
    let change =
        hanabi_protocol::decode::<hanabi_protocol::SettingsChange>(&json!({ name: value }))?;
    set_settings(pool, id, &change, &[]).await
}

fn self_data(effects: &[Effect], command: &str) -> Value {
    effects
        .iter()
        .find_map(|effect| match effect {
            Effect::Publish(Publication::ToSelf(message)) if message.command() == command => {
                Some(message.data().clone())
            }
            Effect::Reply(reply) if reply.request == command => Some(reply.data.clone()),
            _ => None,
        })
        .unwrap_or_else(|| panic!("Missing {command} in {effects:?}"))
}

#[tokio::test]
async fn uptime_is_private_before_history_or_discord_publication_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let user = db.user("Alice").await;
    let who = caller(user, "Alice");
    let before: i64 = sqlx::query_scalar!(
        "SELECT (SELECT COUNT(*) FROM lobby_chat)+(SELECT COUNT(*) FROM table_chat) AS \"v!\""
    )
    .fetch_one(&db.pool)
    .await
    .unwrap();
    for table in [None, Some(hanabi_protocol::TableId::new(42).unwrap())] {
        let message = crate::actors::client_message(
            "chat",
            &table.map_or_else(
                || json!({"text":"/UpTiMe"}),
                |table| json!({"text":"/UpTiMe","tableId":table}),
            ),
        )
        .unwrap();
        let effects = dispatch(&db.pool, "secret", &who, &[], message)
            .await
            .unwrap()
            .unwrap();
        assert!(matches!(
            effects.as_slice(),
            [Effect::RuntimeChat {
                command: RuntimeCommand::Uptime,
                ..
            }]
        ));
    }
    assert_eq!(
        sqlx::query_scalar!(
            "SELECT (SELECT COUNT(*) FROM lobby_chat)+(SELECT COUNT(*) FROM table_chat) AS \"v!\""
        )
        .fetch_one(&db.pool)
        .await
        .unwrap(),
        before
    );
    db.close().await;
}

async fn run(
    pool: &PgPool,
    caller: &Identity,
    online: &[OnlineUser],
    command: &str,
    data: Value,
) -> Vec<Effect> {
    dispatch(
        pool,
        "synthetic-lobby-secret",
        caller,
        online,
        crate::actors::client_message(command, &data).unwrap(),
    )
    .await
    .unwrap()
    .unwrap()
}

/// Runs a lobby command that is refused, and returns the refusal.
async fn refusal(
    pool: &PgPool,
    caller: &Identity,
    online: &[OnlineUser],
    command: &str,
    data: Value,
) -> String {
    let error = dispatch(
        pool,
        "synthetic-lobby-secret",
        caller,
        online,
        crate::actors::client_message(command, &data).unwrap(),
    )
    .await
    .expect_err("The command was not refused");
    match error {
        CommandError::Rejected { message, .. } => message,
        error => panic!("The command failed instead of being refused: {error}"),
    }
}

#[tokio::test]
async fn lobby_relationships_atomic_settings_and_parameterization_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let a = db.user("Alice").await;
    let b = db.user("Bob").await;
    let who = caller(a, "Alice");
    let data = json!({"username":"bób"});
    let result = run(&db.pool, &who, &[], "friendAdd", data.clone()).await;
    assert_eq!(self_data(&result, "friends"), json!({"friends":["Bob"]}));
    let repeated = refusal(&db.pool, &who, &[], "friendAdd", data.clone()).await;
    assert!(repeated.contains("already"));
    let _ = run(&db.pool, &who, &[], "friendRemove", data.clone()).await;
    assert_eq!(
        friends(&db.pool, UserId::new(a).unwrap()).await.unwrap(),
        Vec::<hanabi_protocol::Username>::new()
    );
    let (one, two) = tokio::join!(
        relationships::change(
            &db.pool,
            relationships::Relation::Friend,
            UserId::new(a).unwrap(),
            UserId::new(b).unwrap(),
            true
        ),
        relationships::change(
            &db.pool,
            relationships::Relation::Friend,
            UserId::new(a).unwrap(),
            UserId::new(b).unwrap(),
            true
        )
    );
    assert_ne!(one.unwrap(), two.unwrap());
    let result = run(
        &db.pool,
        &who,
        &[],
        "settings",
        json!({"settings":{"hGroupConventions":true}}),
    )
    .await;
    assert!(matches!(
        result.as_slice(),
        [Effect::Publish(Publication::HGroup(true))]
    ));
    assert_eq!(
        serde_json::to_value(
            get_settings(&db.pool, UserId::new(a).unwrap())
                .await
                .unwrap()
        )
        .unwrap()["hGroupConventions"],
        true
    );
    let result = run(
        &db.pool,
        &who,
        &[],
        "settings",
        json!({"settings":{"hGroupLevel":5}}),
    )
    .await;
    assert!(matches!(
        result.as_slice(),
        [Effect::Publish(Publication::HGroupLevel(Some(level)))] if level.get() == 5
    ));
    let result = run(
        &db.pool,
        &who,
        &[],
        "settings",
        json!({"settings":{},"cleared":["hGroupLevel"]}),
    )
    .await;
    assert!(matches!(
        result.as_slice(),
        [Effect::Publish(Publication::HGroupLevel(None))]
    ));
    assert!(
        serde_json::to_value(
            get_settings(&db.pool, UserId::new(a).unwrap())
                .await
                .unwrap()
        )
        .unwrap()
        .get("hGroupLevel")
        .is_none()
    );
    assert!(
        set_setting(&db.pool, UserId::new(a).unwrap(), "hGroupLevel", &json!(0))
            .await
            .is_err()
    );
    let too_high = json!(hanabi_protocol::MAX_H_GROUP_LEVEL + 1);
    assert!(
        set_setting(&db.pool, UserId::new(a).unwrap(), "hGroupLevel", &too_high)
            .await
            .is_err()
    );
    assert!(
        set_setting(&db.pool, UserId::new(a).unwrap(), "volume", &json!(101))
            .await
            .is_err()
    );
    assert!(
        set_setting(&db.pool, UserId::new(a).unwrap(), "volume", &json!(2.1))
            .await
            .is_err()
    );
    assert!(
        set_setting(
            &db.pool,
            UserId::new(a).unwrap(),
            "soundTimer",
            &json!("TRUE")
        )
        .await
        .is_err()
    );
    assert!(
        set_setting(
            &db.pool,
            UserId::new(a).unwrap(),
            "createTable",
            &json!({"maxPlayers": 7})
        )
        .await
        .is_err()
    );
    assert!(
        set_setting(
            &db.pool,
            UserId::new(a).unwrap(),
            "volume=0; DROP TABLE users;--",
            &json!(0)
        )
        .await
        .is_err()
    );
    let (sound_timer, volume) = (json!(false), json!(25));
    let (one, two) = tokio::join!(
        set_setting(
            &db.pool,
            UserId::new(b).unwrap(),
            "soundTimer",
            &sound_timer
        ),
        set_setting(&db.pool, UserId::new(b).unwrap(), "volume", &volume)
    );
    one.unwrap();
    two.unwrap();
    // Concurrent changes to different settings are both kept.
    let settings = serde_json::to_value(
        get_settings(&db.pool, UserId::new(b).unwrap())
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(settings["soundTimer"], false);
    assert_eq!(settings["volume"], 25);
    let result = run(
        &db.pool,
        &who,
        &[],
        "userInactive",
        json!({"inactive":true}),
    )
    .await;
    assert!(matches!(
        result.first(),
        Some(Effect::Publish(Publication::Inactive(true)))
    ));
    db.close().await;
}

#[tokio::test]
async fn blocked_players_cannot_message_each_other_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let a = db.user("Alice").await;
    let b = db.user("Bob").await;
    let alice = caller(a, "Alice");
    let bob = caller(b, "Bob");
    let online_user = |id, name: &str| OnlineUser {
        identity: Arc::new(caller(id, name)),
    };
    let online = vec![online_user(a, "Alice"), online_user(b, "Bob")];
    let notice_of = |effects: &[Effect]| {
        self_data(effects, "chat")["text"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let bob_name = json!({"username":"bob"});

    let blocked = run(&db.pool, &alice, &[], "blockAdd", bob_name.clone()).await;
    assert!(notice_of(&blocked).contains("Successfully blocked"));
    assert_eq!(self_data(&blocked, "blocked"), json!({"blocked":["Bob"]}));
    let repeated = refusal(&db.pool, &alice, &[], "blockAdd", bob_name.clone()).await;
    assert!(repeated.contains("already blocked"));
    let own = refusal(
        &db.pool,
        &alice,
        &[],
        "blockAdd",
        json!({"username":"Alice"}),
    )
    .await;
    assert!(own.contains("cannot block yourself"));

    // Messages are refused in both directions, and nothing is stored.
    for (from, to) in [(&alice, "Bob"), (&bob, "Alice")] {
        let result = refusal(
            &db.pool,
            from,
            &online,
            "chatPm",
            json!({"text":"hello","recipient":to}),
        )
        .await;
        assert!(result.contains("cannot send a private message"));
    }
    let stored: i64 = sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM chat_log_pm")
        .fetch_one(&db.pool)
        .await
        .unwrap();
    assert_eq!(stored, 0);

    let unblocked = run(&db.pool, &alice, &[], "blockRemove", bob_name.clone()).await;
    assert!(notice_of(&unblocked).contains("Successfully unblocked"));
    assert_eq!(self_data(&unblocked, "blocked"), json!({"blocked":[]}));
    let missing = refusal(&db.pool, &alice, &[], "blockRemove", bob_name).await;
    assert!(missing.contains("not blocked"));
    let result = run(
        &db.pool,
        &bob,
        &online,
        "chatPm",
        json!({"text":"hello again","recipient":"Alice"}),
    )
    .await;
    assert_eq!(self_data(&result, "chat")["text"], "hello again");
    db.close().await;
}

#[tokio::test]
async fn lobby_private_messages_and_command_privacy_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let a = db.user("Alice").await;
    let b = db.user("Bob").await;
    let c = db.user("Carol").await;
    let who = caller(a, "Alice");
    let target = OnlineUser {
        identity: Arc::new(caller(b, "Bob")),
    };
    let online = vec![target];
    let effects = run(
        &db.pool,
        &who,
        &online,
        "chatPm",
        json!({"text":" <secret> ","recipient":"bób"}),
    )
    .await;
    let message = self_data(&effects, "chat");
    assert_eq!(message["text"], "<secret>");
    assert_eq!(message["kind"]["recipient"], "Bob");
    assert!(message.get("chatId").is_none());
    assert_eq!(effects.len(), 2);
    assert!(effects.iter().all(|effect| match effect {
        Effect::Publish(Publication::ToSelf(_)) => true,
        Effect::Publish(Publication::ToUser { id, .. }) => *id == UserId::new(b).unwrap(),
        _ => false,
    }));
    assert!(effects.iter().any(
        |e| matches!(e,Effect::Publish(Publication::ToUser {id,..}) if *id==UserId::new(b).unwrap())
    ));
    let stored = sqlx::query!("SELECT datetime_sent FROM chat_log_pm")
        .fetch_one(&db.pool)
        .await
        .unwrap();
    assert_eq!(
        message["sentAt"],
        hanabi_protocol::Timestamp::from(stored.datetime_sent).as_str()
    );
    sqlx::query!(
        "INSERT INTO chat_log_pm(user_id,recipient_id,message) VALUES($1,$2,'not Alice')",
        b,
        c
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let result = run(
        &db.pool,
        &who,
        &[],
        "chatPmHistory",
        json!({"limit":1,"recipient":"BOB"}),
    )
    .await;
    let history = self_data(&result, "chatPmHistory");
    assert_eq!(history["messages"].as_array().unwrap().len(), 1);
    assert_eq!(history["messages"][0]["text"], "<secret>");
    let carol = caller(c, "Carol");
    let result = run(
        &db.pool,
        &carol,
        &[],
        "chatPmHistory",
        json!({"limit":10,"recipient":"Alice"}),
    )
    .await;
    assert_eq!(self_data(&result, "chatPmHistory")["messages"], json!([]));
    for text in [
        "/not-a-command private",
        "/token extra",
        "/commands",
        "/seed",
        "/id",
        // The website did not see this command, because of the zero-width space before it.
        "\u{200B}/pm Bob secret",
    ] {
        let result = run(&db.pool, &who, &[], "chat", json!({"text":text})).await;
        assert!(
            result
                .iter()
                .all(|effect| matches!(effect, Effect::Publish(Publication::ToSelf(_))))
        );
    }
    let result = run(
        &db.pool,
        &who,
        &[],
        "chat",
        json!({"text":"\u{200B}/pm Bob secret","tableId":42}),
    )
    .await;
    assert_eq!(
        self_data(&result, "chat")["text"],
        "The /pm command did not run, because the message has a hidden character. Type the command again."
    );
    let result = run(
        &db.pool,
        &who,
        &[],
        "chat",
        json!({"text":"/ToKeN","tableId":42}),
    )
    .await;
    assert!(
        self_data(&result, "chat")["text"]
            .as_str()
            .unwrap()
            .starts_with("Identity token")
    );
    assert!(
        dispatch(
            &db.pool,
            "synthetic-lobby-secret",
            &who,
            &[],
            crate::actors::client_message("chat", &json!({"text":"not lobby","tableId":42}))
                .unwrap()
        )
        .await
        .unwrap()
        .is_none()
    );
    assert!(
        dispatch(
            &db.pool,
            "synthetic-lobby-secret",
            &who,
            &[],
            crate::actors::client_message("chat", &json!({"text":"/findvariant","tableId":42}))
                .unwrap()
        )
        .await
        .unwrap()
        .is_none()
    );
    assert_eq!(
        sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM lobby_chat WHERE source=(SELECT id FROM chat_sources WHERE name='user')")
            .fetch_one(&db.pool)
            .await
            .unwrap(),
        0
    );
    let result = run(&db.pool, &who, &[], "chat", json!({"text":"/rules"})).await;
    assert_eq!(
        result
            .iter()
            .filter(|e| matches!(e, Effect::Publish(Publication::Broadcast(_))))
            .count(),
        2
    );
    let result = run(&db.pool, &who, &[], "chat", json!({"text":"<plain>"})).await;
    assert!(
        result.iter().any(
            |e| matches!(e,Effect::Publish(Publication::Broadcast(message)) if message.data()["text"]=="<plain>")
        )
    );
    let before: i64 = sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM lobby_chat")
        .fetch_one(&db.pool)
        .await
        .unwrap();
    sqlx::query!("INSERT INTO ip_restrictions(ip,restriction) SELECT '127.0.0.1',id FROM ip_restriction_types WHERE name='mute'")
        .execute(&db.pool)
        .await
        .unwrap();
    let result = refusal(
        &db.pool,
        &who,
        &online,
        "chatPm",
        json!({"text":"muted","recipient":"Bob"}),
    )
    .await;
    assert!(result.contains("muted"));
    let result = refusal(&db.pool, &who, &[], "chat", json!({"text":"muted"})).await;
    assert!(result.contains("muted"));
    assert_eq!(
        sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM lobby_chat")
            .fetch_one(&db.pool)
            .await
            .unwrap(),
        before
    );
    db.close().await;
}

async fn game(db: &TestDb, user: i32, seed: &str, score: i16) -> i32 {
    let id = sqlx::query_scalar!(
        "INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
            seed,score,num_turns,end_condition,datetime_started,datetime_finished)
         VALUES('test',2,0,NULL,NULL,$1,$2,30,1,NOW(),NOW())
         RETURNING id",
        seed,
        score
    )
    .fetch_one(&db.pool)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO game_participants(game_id,user_id,seat)
         VALUES($1,$2,0)",
        id,
        user
    )
    .execute(&db.pool)
    .await
    .unwrap();
    id
}

#[tokio::test]
async fn recent_variants_are_newest_first_without_repeats_or_basic_ones_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let alice = db.user("Alice").await;
    let bob = db.user("Bob").await;
    let recipes = ["a", "b", "c", "d", "e", "f", "g", "r-y-g-b-p-bk"];
    let mut variants = HashMap::new();
    for recipe in recipes {
        let id = sqlx::query_scalar!(
            "INSERT INTO variants(id,recipe) SELECT MAX(id)+1,$1 FROM variants
             ON CONFLICT (recipe) DO UPDATE SET recipe=EXCLUDED.recipe RETURNING id",
            recipe
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        variants.insert(recipe, id);
    }
    variants.insert(hanabi_protocol::DEFAULT_VARIANT_RECIPE, 0);
    let play = async |user: i32, recipe: &str| {
        let id = game(&db, user, "p2v0s1", 20).await;
        sqlx::query!(
            "UPDATE games SET variant_id=$2 WHERE id=$1",
            id,
            variants[recipe]
        )
        .execute(&db.pool)
        .await
        .unwrap();
    };
    // "b" is the sixth newest, and Bob played "g".
    for recipe in [
        "a",
        "b",
        "r-y-g-b-p-bk",
        "a",
        "c",
        "d",
        "e",
        "f",
        "r-y-g-b-p",
    ] {
        play(alice, recipe).await;
    }
    play(bob, "g").await;
    assert_eq!(
        recent_variants(&db.pool, UserId::new(alice).unwrap())
            .await
            .unwrap(),
        ["f", "e", "d", "c", "a"]
    );
    db.close().await;
}

#[tokio::test]
async fn lobby_directed_linked_seeds_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let a = db.user("Alice").await;
    let b = db.user("Bob").await;
    let c = db.user("Carol").await;
    let who = caller(a, "Alice");
    let ga = game(&db, a, "p2v0s1", 20).await;
    let _gb = game(&db, b, "p2v0s1", 25).await;
    let _gc = game(&db, c, "p2v0s2", 15).await;
    let _ = run(&db.pool, &who, &[], "linkAdd", json!({"username":"Bob"})).await;
    let _ = run(
        &db.pool,
        &caller(b, "Bob"),
        &[],
        "linkAdd",
        json!({"username":"Carol"}),
    )
    .await;
    assert_eq!(
        blocked_seeds(&db.pool, &[UserId::new(a).unwrap()], "p2v0s")
            .await
            .unwrap(),
        vec!["p2v0s1"]
    );
    assert_eq!(
        blocked_seeds(&db.pool, &[UserId::new(c).unwrap()], "p2v0s")
            .await
            .unwrap(),
        vec!["p2v0s2"]
    );
    assert_eq!(
        blocked_seeds(&db.pool, &[UserId::new(a).unwrap()], "p3v0s")
            .await
            .unwrap(),
        Vec::<String>::new()
    );
    assert!(
        self_data(
            &run(&db.pool, &who, &[], "linkList", json!({})).await,
            "chat"
        )["text"]
            .as_str()
            .unwrap()
            .ends_with("Bob")
    );
    sqlx::query!(
        "INSERT INTO game_tags(game_id,user_id,tag) VALUES($1,$2,$3)",
        ga,
        a,
        "x'; delete from users; --"
    )
    .execute(&db.pool)
    .await
    .unwrap();
    let result = run(
        &db.pool,
        &who,
        &[],
        "tagSearch",
        json!({"tag":"x'; delete from users; --"}),
    )
    .await;
    assert!(
        self_data(&result, "chat")["text"]
            .as_str()
            .unwrap()
            .ends_with(&ga.to_string())
    );
    let unused = run(&db.pool, &who, &[], "tagSearch", json!({"tag":"unused"})).await;
    assert_eq!(
        self_data(&unused, "chat")["text"],
        "No games are tagged \"unused\"."
    );
    for blank in ["", "   "] {
        assert_eq!(
            refusal(&db.pool, &who, &[], "tagSearch", json!({"tag": blank})).await,
            "Tags cannot be blank."
        );
    }
    assert_eq!(
        sqlx::query_scalar!("SELECT COUNT(*) AS \"v!\" FROM users")
            .fetch_one(&db.pool)
            .await
            .unwrap(),
        3
    );
    let _ = run(&db.pool, &who, &[], "linkRemove", json!({"username":"Bob"})).await;
    assert!(
        self_data(
            &run(&db.pool, &who, &[], "linkList", json!({})).await,
            "chat"
        )["text"]
            .as_str()
            .unwrap()
            .contains("do not have")
    );
    db.close().await;
}

#[tokio::test]
async fn every_setting_round_trips_and_only_changes_are_stored_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let id = db.user("Alice").await;
    let defaults = serde_json::to_value(
        get_settings(&db.pool, UserId::new(id).unwrap())
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(defaults, json!(settings::defaults()));
    let stored = || async {
        sqlx::query_scalar!("SELECT settings FROM users WHERE id=$1", id)
            .fetch_one(&db.pool)
            .await
            .unwrap()
    };
    assert_eq!(stored().await, json!({}), "Defaults are not stored");
    for (name, default) in settings::defaults() {
        let expected = match &default {
            Value::Bool(flag) => json!(!flag),
            Value::Number(number) if number.is_f64() => json!(7.5),
            Value::Number(_) => json!(2),
            _ if name == "soundMove" => json!("none"),
            _ if name == "createTable" => {
                let mut changed = default.clone();
                changed["options"]["variantRecipe"] = json!("r-y-g-b-p-t");
                changed["options"]["timeControl"] = json!({"baseSeconds": 60, "perTurnSeconds": 5});
                changed
            }
            _ => json!("Rainbow (6 Suits)"),
        };
        assert_ne!(default, expected, "{name} must change");
        set_setting(&db.pool, UserId::new(id).unwrap(), &name, &expected)
            .await
            .unwrap();
        assert_eq!(
            serde_json::to_value(
                get_settings(&db.pool, UserId::new(id).unwrap())
                    .await
                    .unwrap()
            )
            .unwrap()[&name],
            expected,
            "{name}"
        );
        assert_eq!(stored().await[&name], expected, "{name} was not stored");
    }
    // Choosing the default again removes the stored value.
    set_setting(&db.pool, UserId::new(id).unwrap(), "volume", &json!(50))
        .await
        .unwrap();
    assert!(stored().await.get("volume").is_none());
    assert_eq!(
        serde_json::to_value(
            get_settings(&db.pool, UserId::new(id).unwrap())
                .await
                .unwrap()
        )
        .unwrap()["volume"],
        50
    );
    db.close().await;
}

#[tokio::test]
async fn settings_outside_the_wire_contract_are_refused_postgres() {
    let Some(db) = TestDb::create().await else {
        return;
    };
    let id = db.user("Alice").await;
    sqlx::query!(
        "UPDATE users SET settings=$2 WHERE id=$1",
        id,
        json!({"createTable":{"maxPlayers":7},"volume":70,"removedSetting":true})
    )
    .execute(&db.pool)
    .await
    .unwrap();
    assert!(
        get_settings(&db.pool, UserId::new(id).unwrap())
            .await
            .is_err()
    );
    for (name, value) in [
        ("createTable", json!({"maxPlayers": 7})),
        ("soundMove", json!(2)),
        (
            "createTable",
            json!({"options": {"variantId": "No Variant"}}),
        ),
    ] {
        assert!(
            set_setting(&db.pool, UserId::new(id).unwrap(), name, &value)
                .await
                .is_err(),
            "{name}={value} was accepted"
        );
    }
    db.close().await;
}

#[test]
fn discord_reply_has_the_invite_link() {
    let command = ChatCommand::parse("/discord").unwrap();
    let Some(GeneralResponse::Public(response)) = command.general_response() else {
        panic!("/discord has a public reply");
    };
    assert!(response.ends_with(hanabi_protocol::DISCORD_INVITE_URL));
}

#[test]
fn a_wait_of_one_second_is_singular() {
    assert_eq!(
        too_quickly(std::time::Duration::from_millis(1_500)),
        "You are sending messages too quickly. Please wait 1 second."
    );
}
