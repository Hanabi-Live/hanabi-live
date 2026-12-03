use super::*;
use super::{
    Status,
    chat::{MAX_KEPT_CHAT_BYTES, MAX_KEPT_CHAT_MESSAGES, authored_chat, server_chat},
    replay::undo_hypothetical_turn,
    setup::{next_requested_seed, option_changes, requested_seed, table_name},
    wire::{game_event_message, game_events},
};
use crate::errors::CommandError;
use crate::transport::test_frame;
use crate::{accounts::test_support::TestDb, state::LiveState};
use crate::{
    game::{Game, Options},
    model::{
        ExtraOptions, FORMAT, IDLE_TIMEOUT_MS, IDLE_WARNING_MS, Phase, Player, ReplayState,
        TableChat, TableSnapshot,
    },
    store::Store,
    transport::Session,
};
use anyhow::{Context, Result, bail, ensure};
use hanabi_engine::PlayerAction;
use hanabi_engine::{CompletionTiming, EndCondition, Recipient};
use hanabi_protocol::MAX_SEED_LENGTH;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::Arc,
    time::{Duration, Instant},
};
use time::{Duration as TimeDuration, OffsetDateTime};
use tokio::sync::{Notify, Semaphore, mpsc, oneshot};
use tokio_util::task::TaskTracker;

#[test]
fn table_names_allow_owner_defaults_but_reject_markup_and_blanks() {
    for name in ["Alice's table", "Ren\u{e9}'s table", "Rene\u{301}'s table"] {
        assert!(table_name(name).is_ok(), "{name}");
    }
    for name in ["<script>", "unsafe\nname", "\"attribute\"", " "] {
        assert!(table_name(name).is_err(), "{name}");
    }
    let marks = |count| format!("Z{}", "\u{301}".repeat(count));
    assert!(table_name(&marks(crate::accounts::MAX_CONSECUTIVE_MARKS)).is_ok());
    assert!(table_name(&marks(crate::accounts::MAX_CONSECUTIVE_MARKS + 1)).is_err());
}

#[test]
fn requested_seeds_are_validated_and_restarts_count_them_up() {
    assert_eq!(requested_seed(None).unwrap(), None);
    assert_eq!(requested_seed(Some("  ")).unwrap(), None);
    assert_eq!(
        requested_seed(Some(" match-1 ")).unwrap().as_deref(),
        Some("match-1")
    );
    let longest = "a".repeat(MAX_SEED_LENGTH);
    assert!(requested_seed(Some(&longest)).is_ok());
    for seed in ["has space", "p2v0s1!", &format!("{longest}a")] {
        assert!(requested_seed(Some(seed)).is_err(), "{seed}");
    }
    assert_eq!(next_requested_seed(None), None);
    // A seed at the longest length makes room for its next number, and a number can be too large
    // for an integer.
    let text = "a".repeat(MAX_SEED_LENGTH);
    let nines = "9".repeat(MAX_SEED_LENGTH);
    for (seed, next) in [
        ("game", "game1"),
        ("game-9", "game-10"),
        ("007", "008"),
        (&*text, &*format!("{}1", &text[1..])),
        (&*format!("{}9", &text[1..]), &*format!("{}10", &text[2..])),
        (
            &*format!("a{}", &nines[1..]),
            &*format!("1{}", "0".repeat(MAX_SEED_LENGTH - 1)),
        ),
        (&*nines, &*"0".repeat(MAX_SEED_LENGTH)),
    ] {
        let counted = next_requested_seed(Some(seed));
        assert_eq!(counted.as_deref(), Some(next));
        assert!(requested_seed(counted.as_deref()).is_ok(), "{seed}");
    }
}

#[test]
fn typed_game_frames_preserve_wire_schema_and_projected_identities() -> Result<()> {
    let mut game = Game::new(crate::game::standard_deck("p2v0s1")?)?;
    let rank = game.deck[game.players[1].hand[0]].rank;
    game.apply(
        0,
        PlayerAction::Clue(hanabi_protocol::ClueTurn {
            receiver_index: PlayerIndex::new(1_usize).unwrap(),
            clue: hanabi_protocol::Clue::Rank {
                rank: hanabi_protocol::ClueRank::new(rank).unwrap(),
            },
        }),
    )?;
    game.terminate(
        0,
        EndCondition::TerminatedByPlayer,
        Some(0),
        None,
        Some(CompletionTiming {
            player_times: vec![1234, -5678],
            duration: 6912,
        }),
    )?;
    for (recipient, hidden) in [
        (Recipient::Player { player_index: 0 }, Some(0)),
        (Recipient::Player { player_index: 1 }, Some(1)),
        (
            Recipient::Spectator {
                shadowing_player_index: Some(0),
            },
            Some(0),
        ),
        (
            Recipient::Spectator {
                shadowing_player_index: None,
            },
            None,
        ),
    ] {
        let list = hanabi_engine::events_for_recipient(game.state(), recipient, None)?;
        let body = serde_json::to_value(game_events(&list))?;
        // The engine names some fields differently, and marks a missing value with null, which the
        // wire omits. The wire also omits a clue's turn, names a clue's value by its type, and
        // holds a card's suit and rank in its identity.
        let mut expected = serde_json::to_value(&list)?;
        for event in expected.as_array_mut().unwrap() {
            let event = event.as_object_mut().unwrap();
            if event["type"] == "clue" {
                event.remove("turn");
                // The engine names a clue's color or rank `value`; the wire names it by its type.
                if let Some(clue) = event.get_mut("clue").and_then(Value::as_object_mut)
                    && let Some(kind) = clue["type"].as_str().map(str::to_owned)
                    && let Some(value) = clue.remove("value")
                {
                    clue.insert(kind, value);
                }
            }
            if event["type"] == "turn"
                && let Some(turn) = event.remove("num")
            {
                event.insert("turn".into(), turn);
            }
            if let (Some(suit_index), Some(rank)) =
                (event.remove("suitIndex"), event.remove("rank"))
                && !suit_index.is_null()
            {
                event.insert(
                    "identity".into(),
                    json!({"suitIndex":suit_index,"rank":rank}),
                );
            }
            event.retain(|_, value| !value.is_null());
            // The wire always lists a game over's voters.
            if event["type"] == "gameOver" {
                event.entry("voters").or_insert(json!([]));
            }
            if event.remove("failed") == Some(json!(true)) {
                event.insert("type".into(), json!("misplay"));
            }
            for (engine, wire) in [
                ("list", "orders"),
                ("giver", "playerIndex"),
                ("target", "receiverIndex"),
                ("playerTimes", "playerTimesMs"),
                ("duration", "durationMs"),
            ] {
                if let Some(value) = event.remove(engine) {
                    event.insert(wire.into(), value);
                }
            }
        }
        assert_eq!(body, expected);
        let encoded = test_frame(
            "gameEvent",
            game_event_message(TableId::new(42).unwrap(), game_events(&list)),
        );
        let (command, framed) = crate::transport::event(&encoded).context("Missing game event")?;
        assert_eq!(command, "gameEvent");
        assert_eq!(framed, json!({"tableId":42,"events":body}));
        for expected in body.as_array().unwrap() {
            if expected["type"] == "draw" {
                let player = usize::try_from(expected["playerIndex"].as_u64().unwrap()).unwrap();
                let order = usize::try_from(expected["order"].as_u64().unwrap()).unwrap();
                let identity = if hidden == Some(player) {
                    Value::Null
                } else {
                    json!({
                        "suitIndex": hanabi_engine::int(game.deck[order].suit_index),
                        "rank": game.deck[order].rank,
                    })
                };
                assert_eq!(expected["identity"], identity);
            }
        }
        let events = body.as_array().unwrap();
        let ended = events.iter().find(|e| e["type"] == "gameOver").unwrap();
        assert_eq!(ended["endCondition"], "terminatedByPlayer");
        assert_eq!(ended["voters"], json!([]));
        let timing = events.iter().find(|e| e["type"] == "playerTimes").unwrap();
        assert_eq!(timing["playerTimesMs"], json!([1234, -5678]));
        assert_eq!(timing["durationMs"], 6912);
    }
    Ok(())
}

#[test]
fn option_summaries_include_only_changes_and_escape_values() {
    let mut table = pregame(TableId::new(1).unwrap());
    let time = |base_seconds, per_turn_seconds| {
        Some(hanabi_protocol::TimeControl {
            base_seconds: hanabi_protocol::BaseSeconds::new(base_seconds).unwrap(),
            per_turn_seconds: hanabi_protocol::PerTurnSeconds::new(per_turn_seconds).unwrap(),
        })
    };
    table.options.time_control = time(120, 20);
    let mut options = table.options.clone();
    assert_eq!(
        option_changes(
            &table,
            &options,
            &table.name,
            table.max_players,
            &ExtraOptions::default()
        ),
        ""
    );
    options.time_control = time(150, 20);
    assert_eq!(
        option_changes(
            &table,
            &options,
            &table.name,
            table.max_players,
            &ExtraOptions::default()
        ),
        "\nTimed: 150 / 20"
    );
    options.time_control = time(120, 30);
    assert!(
        option_changes(
            &table,
            &options,
            &table.name,
            table.max_players,
            &ExtraOptions::default()
        )
        .contains("120 / 30")
    );
    options.time_control = None;
    assert_eq!(
        option_changes(
            &table,
            &options,
            &table.name,
            table.max_players,
            &ExtraOptions::default()
        ),
        "\nTimed: No"
    );
    table.options.time_control = None;
    options.time_control = time(120, 30);
    assert!(
        option_changes(
            &table,
            &options,
            &table.name,
            table.max_players,
            &ExtraOptions::default()
        )
        .contains("120 / 30")
    );
    options.time_control = None;
    options.deck_plays = true;
    options.empty_clues = true;
    options.one_extra_card = true;
    options.one_less_card = true;
    options.all_or_nothing = true;
    let extra = ExtraOptions {
        set_seed_suffix: Some("match-1".into()),
        ..ExtraOptions::default()
    };
    let summary = option_changes(&table, &options, "<new>", 2, &extra);
    assert!(summary.contains("\nTable Name: <new>"));
    assert!(summary.contains("\nSeed: match-1"));
    assert!(summary.contains("\nMax Players: 2"));
    assert!(!summary.contains("Timed:"));
    for label in [
        "Bottom-Deck",
        "Empty Clues",
        "One Extra Card",
        "One Less Card",
        "All or Nothing",
    ] {
        assert!(summary.contains(&format!("\n{label}: Yes")));
    }
    table.options = options.clone();
    options.deck_plays = false;
    assert_eq!(
        option_changes(
            &table,
            &options,
            &table.name,
            table.max_players,
            &ExtraOptions::default()
        ),
        "\nBottom-Deck: No"
    );
}

async fn fixture_store() -> Result<Option<(TestDb, Store, LiveState)>> {
    let Some(db) = TestDb::create().await else {
        return Ok(None);
    };
    let state = LiveState::for_test(&db.pool).await?;
    let store = Store::fixture(db.pool.clone(), state.clone());
    Ok(Some((db, store, state)))
}
pub(super) fn pregame(id: TableId) -> TableSnapshot {
    TableSnapshot {
        format: FORMAT.into(),
        id,
        name: "reservation".into(),
        owner: hanabi_protocol::UserRef {
            user_id: UserId::new(1).unwrap(),
            username: "Alice".into(),
        },
        visible: true,
        options: Options::default(),
        max_players: 5,
        password_hash: None,
        extra: ExtraOptions::default(),
        created: OffsetDateTime::now_utc(),
        phase: Phase::Pregame {
            players: vec![Player {
                id: Some(UserId::new(1).unwrap()),
                name: "Alice".into(),
                bot: false,
                stats: crate::stats::zero_stats(),
            }],
            kicked: vec![],
            runtime: crate::model::PregameRuntime::default(),
        },
        chat: vec![],
        shadows: BTreeMap::new(),
    }
}

fn attendance(session: Arc<Session>, spectator: bool) -> Attendance {
    Attendance {
        session,
        spectator,
        loaded: false,
        synced: false,
        shadow: None,
        typing_until: None,
        reviewing_since: None,
    }
}

#[tokio::test]
async fn joining_or_reattending_a_review_does_not_restart_its_idle_timer() -> Result<()> {
    let Some((db, store, _)) = fixture_store().await? else {
        return Ok(());
    };
    for shared in [true, false] {
        let id = store.allocate_table().await?;
        let mut table = review(id, EndCondition::TerminatedByPlayer)?;
        table.visible = shared;
        let idle_remaining = IDLE_TIMEOUT_MS / 2;
        table.game_mut().unwrap().idle_remaining = idle_remaining;
        let finished = table.game().unwrap().finished;
        let duration = table.game().unwrap().duration;
        let clocks = table.game().unwrap().clocks.clone();
        let revision = store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(16);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        actor.anchor = Instant::now()
            .checked_sub(Duration::from_millis(900))
            .unwrap();
        let (viewer, _frames) = Session::new(
            if shared {
                UserId::new(3).unwrap()
            } else {
                UserId::new(1).unwrap()
            },
            "Viewer".into(),
            1,
        );
        actor
            .reattend(viewer, &BTreeSet::new(), shared, None)
            .await?;
        actor.anchor -= Duration::from_secs(2);
        actor.tick().await?;
        ensure!(!actor.retired, "Joining a review closed it");
        // Only activity in the replay, such as the leader moving to another turn, restarts the
        // idle timer.
        ensure!(
            actor.table.game().unwrap().idle_remaining < idle_remaining,
            "Joining a review restarted its idle timer"
        );
        let (restored, _) = store.get(id).await?.context("Review was deleted")?;
        let snapshot = restored.game().context("Missing review")?;
        ensure!(
            snapshot.finished == finished
                && snapshot.duration == duration
                && snapshot.clocks == clocks,
            "Joining rewrote the completed game's timing"
        );
        actor.retire().await?;
    }
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn restarting_without_the_original_players_names_who_is_missing() -> Result<()> {
    let Some((db, store, _)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let mut table = review(id, EndCondition::TerminatedByPlayer)?;
    table.visible = true;
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(16);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let (leader, _frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    actor
        .attendees
        .insert(UserId::new(1).unwrap(), attendance(leader.clone(), false));
    let Some(Err(error)) = actor.start_restart(&leader, false) else {
        bail!("Restarted without Bob");
    };
    ensure!(
        error.to_string() == "The original players must attend to restart. Missing: Bob",
        "Unexpected rejection: {error}"
    );
    actor.retire().await?;
    store.close().await?;
    db.close().await;
    Ok(())
}

/// Waits for the background work to count a user's review time.
async fn seconds_reviewing(pool: &sqlx::PgPool, user: UserId, expected: i64) -> Result<i64> {
    let mut seconds = 0;
    for _ in 0..100 {
        seconds = sqlx::query_scalar!(
            "SELECT seconds_reviewing FROM users WHERE id=$1",
            user.get()
        )
        .fetch_one(pool)
        .await?;
        if seconds >= expected {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    Ok(seconds)
}

#[tokio::test]
async fn replay_viewers_get_review_time_without_the_idle_time() -> Result<()> {
    let Some((db, store, _)) = fixture_store().await? else {
        return Ok(());
    };
    sqlx::query!(
        "INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip)
         VALUES(1,'Alice','alice','alice','test','127.0.0.1'),(3,'Cathy','cathy','cathy','test','127.0.0.1')"
    )
    .execute(&db.pool)
    .await?;
    let id = store.allocate_table().await?;
    let table = review(id, EndCondition::TerminatedByPlayer)?;
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(16);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let ago = |seconds| Instant::now().checked_sub(Duration::from_secs(seconds));
    let (alice, _alice_frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    let (cathy, _cathy_frames) = Session::new(UserId::new(3).unwrap(), "Cathy".into(), 1);
    for viewer in [&alice, &cathy] {
        actor
            .reattend(viewer.clone(), &BTreeSet::new(), true, None)
            .await?;
    }
    actor
        .attendees
        .get_mut(&UserId::new(1).unwrap())
        .unwrap()
        .reviewing_since = ago(40 * 60);
    actor
        .attendees
        .get_mut(&UserId::new(3).unwrap())
        .unwrap()
        .reviewing_since = ago(90);
    actor.leave(cathy, false).await?;
    let cathy_seconds = seconds_reviewing(&db.pool, UserId::new(3).unwrap(), 90).await?;
    ensure!(
        (90..=92).contains(&cathy_seconds),
        "A viewer who left got {cathy_seconds} seconds of review time"
    );
    // The replay closes after its idle timeout, which is not review time.
    actor.anchor = ago(31 * 60).unwrap();
    actor.tick().await?;
    ensure!(actor.retired, "The idle replay did not close");
    let alice_seconds = seconds_reviewing(&db.pool, UserId::new(1).unwrap(), 10 * 60).await?;
    ensure!(
        (10 * 60..=10 * 60 + 2).contains(&alice_seconds),
        "A viewer of an idle replay got {alice_seconds} seconds of review time"
    );
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn idle_reviews_expire_without_someone_joining() -> Result<()> {
    let Some((db, store, state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let mut table = review(id, EndCondition::TerminatedByPlayer)?;
    table.game_mut().unwrap().idle_remaining = 1000;
    let revision = store.save_at(&table, 0).await?;
    let (hub, mut notifications) = mpsc::channel(16);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    actor.anchor = Instant::now().checked_sub(Duration::from_secs(2)).unwrap();
    actor.tick().await?;
    ensure!(
        actor.retired && state.get(id).await?.is_none(),
        "Idle review required a visitor before expiring"
    );
    let mut removed = false;
    while let Ok(notification) = notifications.try_recv() {
        if let HubCommand::Retire(table) = notification {
            removed |= table == id;
        }
    }
    ensure!(removed, "Idle review remained in the lobby");
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn completion_starts_a_fresh_review_without_reviving_idle_ended_games() -> Result<()> {
    let Some((db, store, state)) = fixture_store().await? else {
        return Ok(());
    };
    for condition in [EndCondition::TerminatedByPlayer, EndCondition::IdleTimeout] {
        let id = store.allocate_table().await?;
        let mut table = review(id, condition)?;
        let Phase::Replay { snapshot, .. } = table.phase else {
            unreachable!()
        };
        table.phase = Phase::Live {
            snapshot,
            runtime: crate::model::LiveRuntime::default(),
        };
        table.extra.no_write_to_database = true;
        table.game_mut().unwrap().idle_remaining = 0;
        // The game ended in memory; its table still stores the state before.
        let revision = store.save_at(&pregame(id), 0).await?;
        let (hub, _notifications) = mpsc::channel(16);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        actor.persist(actor.candidate()).await?;
        let idle_ended = condition == EndCondition::IdleTimeout;
        let expected = if idle_ended { 0 } else { IDLE_TIMEOUT_MS };
        ensure!(
            matches!(actor.table.phase, Phase::Replay { .. }),
            "Completion did not become a review"
        );
        ensure!(
            actor.table.game().unwrap().idle_remaining == expected,
            "Review inherited the wrong idle budget"
        );
        actor.tick().await?;
        ensure!(
            actor.retired == idle_ended,
            "Completion changed idle-end cleanup semantics"
        );
        if !actor.retired {
            actor.retire().await?;
        }
        ensure!(
            state.load().await?.is_empty(),
            "Test review remained indexed"
        );
    }
    store.close().await?;
    db.close().await;
    Ok(())
}

/// Counts the published messages of one command, emptying the notifications.
fn published(notifications: &mut mpsc::Receiver<HubCommand>, command: &str) -> usize {
    let mut count = 0;
    while let Ok(notification) = notifications.try_recv() {
        if let HubCommand::Effects(effects) = notification {
            count += effects
                .messages
                .iter()
                .filter(|(_, message)| crate::transport::is_event(message, command))
                .count();
        }
    }
    count
}

/// The idle time left that each published `gameState` carries.
fn game_state_idle_remaining(notifications: &mut mpsc::Receiver<HubCommand>) -> Vec<Option<i64>> {
    let mut remaining = Vec::new();
    while let Ok(notification) = notifications.try_recv() {
        if let HubCommand::Effects(effects) = notification {
            for (_, message) in &effects.messages {
                if let Some((name, data)) = crate::transport::event(message)
                    && name == "gameState"
                {
                    remaining.push(data["phase"]["idleRemainingMs"].as_i64());
                }
            }
        }
    }
    remaining
}

#[tokio::test]
async fn live_tables_wake_at_their_next_deadline() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let imported = replay_helpers::parse(&hanabi_protocol::decode(
        &json!({"playerNames":["Alice","Bob"],"seed":"p2v0s1"}),
    )?)?;
    let mut snapshot = seated_snapshot(imported, id);
    let lead = 1000;
    snapshot.idle_remaining = IDLE_WARNING_MS + lead;
    let mut table = pregame(id);
    table.options = snapshot.game.options.clone();
    table.phase = Phase::Live {
        snapshot: Box::new(snapshot),
        runtime: crate::model::LiveRuntime::default(),
    };
    let (hub, _notifications) = mpsc::channel(64);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, 0).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    // The idle warning comes first, and a restarted idle timer lets it be sent again.
    *actor.idle_warned().unwrap() = true;
    actor.apply_without_checkpoint(actor.candidate())?;
    ensure!(!*actor.idle_warned().unwrap());
    let anchor = actor.anchor;
    let at = |ms: i64| anchor + Duration::from_millis(u64::try_from(ms).unwrap());
    let lead = actor.table.game().unwrap().idle_remaining - IDLE_WARNING_MS;
    let warning = at(lead);
    ensure!(actor.next_timer() == Some(warning));

    // Once warned, the table wakes when the game would end for inactivity.
    actor.table.game_mut().unwrap().idle_remaining = IDLE_WARNING_MS - lead;
    *actor.idle_warned().unwrap() = true;
    let ending = at(IDLE_WARNING_MS - lead);
    ensure!(actor.next_timer() == Some(ending));

    // Timed work that failed waits before it is retried.
    let retry = ending + Duration::from_secs(1);
    actor.timer_retry = Some(retry);
    ensure!(actor.next_timer() == Some(retry));
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn idle_live_games_warn_once_and_players_can_keep_them_going() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let imported = replay_helpers::parse(&hanabi_protocol::decode(
        &json!({"playerNames":["Alice","Bob"],"seed":"p2v0s1"}),
    )?)?;
    let mut snapshot = seated_snapshot(imported, id);
    snapshot.idle_remaining = IDLE_WARNING_MS;
    let mut table = pregame(id);
    table.options = snapshot.game.options.clone();
    table.phase = Phase::Live {
        snapshot: Box::new(snapshot),
        runtime: crate::model::LiveRuntime::default(),
    };
    let revision = store.save_at(&table, 0).await?;
    let (hub, mut notifications) = mpsc::channel(64);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let player = actor.table.players()[0].user()?;
    let (alice, _alice_frames) = Session::new(player, "Alice".into(), 1);
    let (viewer, _viewer_frames) = Session::new(UserId::new(99).unwrap(), "Viewer".into(), 1);
    actor
        .reattend(alice.clone(), &BTreeSet::new(), false, None)
        .await?;
    actor
        .reattend(viewer.clone(), &BTreeSet::new(), true, None)
        .await?;
    published(&mut notifications, "idleWarning");

    // Both attendees are warned once, not on every tick.
    actor.tick().await?;
    actor.tick().await?;
    ensure!(
        published(&mut notifications, "idleWarning") == 2,
        "The table was not warned exactly once"
    );

    // A player who loads the game again, such as after a reload, still sees the warning.
    actor.info(alice.clone(), GameInfo::State).await?;
    ensure!(
        matches!(
            game_state_idle_remaining(&mut notifications).as_slice(),
            [Some(remaining)] if (1..=IDLE_WARNING_MS).contains(remaining)
        ),
        "The game state did not carry the idle warning"
    );

    // Only players can keep the game going.
    let idle_reset = crate::routing::PhaseRequest::IdleReset;
    ensure!(
        actor
            .live_command(viewer.clone(), idle_reset)
            .await
            .is_err(),
        "A spectator kept an idle game going"
    );
    actor.live_command(alice.clone(), idle_reset).await?;
    ensure!(
        actor.table.game().unwrap().idle_remaining == IDLE_TIMEOUT_MS,
        "Keeping the game going did not restart the idle timer"
    );
    ensure!(
        published(&mut notifications, "idleReset") == 2,
        "The table was not told that the game was kept going"
    );
    actor.info(alice.clone(), GameInfo::State).await?;
    ensure!(
        game_state_idle_remaining(&mut notifications) == [None],
        "The game state kept an idle warning after the game was kept going"
    );

    // The warning is sent again the next time the game is about to end.
    actor.table.game_mut().unwrap().idle_remaining = IDLE_WARNING_MS;
    actor.anchor = Instant::now();
    actor.tick().await?;
    ensure!(
        published(&mut notifications, "idleWarning") == 2,
        "The table was not warned again"
    );
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn spectating_a_live_game_does_not_refresh_its_idle_deadline() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let imported = replay_helpers::parse(&hanabi_protocol::decode(
        &json!({"playerNames":["Alice","Bob"],"seed":"p2v0s1"}),
    )?)?;
    let mut snapshot = seated_snapshot(imported, id);
    snapshot.idle_remaining = 1000;
    let mut table = pregame(id);
    table.options = snapshot.game.options.clone();
    table.phase = Phase::Live {
        snapshot: Box::new(snapshot),
        runtime: crate::model::LiveRuntime::default(),
    };
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(16);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    actor.anchor = Instant::now()
        .checked_sub(Duration::from_millis(900))
        .unwrap();
    let (viewer, _frames) = Session::new(UserId::new(3).unwrap(), "Viewer".into(), 1);
    actor.reattend(viewer, &BTreeSet::new(), true, None).await?;
    ensure!(
        actor.table.game().unwrap().idle_remaining <= 1000,
        "A spectator kept an idle live game alive"
    );
    store.close().await?;
    db.close().await;
    Ok(())
}

#[test]
fn untimed_clocks_count_up_and_timed_clocks_count_down() -> Result<()> {
    for (options, expected) in [
        (json!({}), 1500),
        (
            json!({"timeControl": {"baseSeconds": 60, "perTurnSeconds": 10}}),
            500,
        ),
    ] {
        let imported = replay_helpers::parse(&hanabi_protocol::decode(&json!({
            "playerNames": ["Alice", "Bob"],
            "seed": "p2v0s1",
            "options": options,
        }))?)?;
        let mut snapshot = seated_snapshot(imported, TableId::new(1).unwrap());
        snapshot.clocks = vec![1000, 0];
        snapshot.timer_started = true;
        let timers = table::Timers::of(&snapshot, true, 500);
        ensure!(
            timers.active_clock == expected,
            "The clock of a game with options {options} is {}",
            timers.active_clock
        );
    }
    Ok(())
}

#[test]
fn an_import_refuses_two_players_of_one_name() -> Result<()> {
    let result = replay_helpers::parse(&hanabi_protocol::decode(
        &json!({"playerNames": ["Alice", "Alice"], "seed": "p2v0s1"}),
    )?);
    let Err(error) = result else {
        bail!("An import with two players named Alice was accepted");
    };
    ensure!(
        format!("{error:?}").contains("Two players have the same name."),
        "Unexpected error: {error:?}"
    );
    Ok(())
}

/// The game of an imported replay, played by Alice (user 1) and Bob (user 2).
fn seated_snapshot(imported: replay_helpers::Imported, id: TableId) -> crate::model::Snapshot {
    let mut snapshot = replay_helpers::snapshot(imported, id, UserId::new(1).unwrap());
    for (player, user) in snapshot
        .players
        .iter_mut()
        .zip([UserId::new(1).unwrap(), UserId::new(2).unwrap()])
    {
        player.id = Some(user);
    }
    snapshot
}

pub(super) fn review(id: TableId, condition: EndCondition) -> Result<TableSnapshot> {
    let mut imported = replay_helpers::parse(&hanabi_protocol::decode(
        &json!({"playerNames":["Alice","Bob"],"seed":"p2v0s1"}),
    )?)?;
    imported.game.terminate(0, condition, None, None, None)?;
    let snapshot = seated_snapshot(imported, id);
    let mut table = pregame(id);
    table.options = snapshot.game.options.clone();
    table.phase = Phase::Replay {
        replay: ReplayState {
            leader: UserId::new(1).unwrap(),
            segment: hanabi_protocol::Turn::new(snapshot.game.turn).unwrap(),
            efficiency_modifier: hanabi_protocol::EfficiencyModifier::default(),
            hypothetical: false,
            hypothetical_actions: vec![],
            show_drawn_cards: false,
            hypothetical_position: None,
            spoiler_free: false,
            restart_declined: vec![],
        },
        snapshot: Box::new(snapshot),
        runtime: crate::model::ReplayRuntime::default(),
    };
    Ok(table)
}

#[tokio::test]
async fn abandoned_pregames_expire_durably_even_with_a_password_or_spectator() -> Result<()> {
    let Some((db, store, state)) = fixture_store().await? else {
        return Ok(());
    };
    for protected in [false, true] {
        let id = store.allocate_table().await?;
        let mut table = pregame(id);
        table.password_hash = protected.then(|| "unused-test-password-hash".into());
        let revision = store.save_at(&table, 0).await?;
        let capacity = Arc::new(Semaphore::new(1));
        let (hub, mut notifications) = mpsc::channel(32);
        let saved = store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            store.clone(),
            hub,
            capacity.clone().try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        let (owner, _owner_frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
        let (observer, _observer_frames) =
            Session::new(UserId::new(2).unwrap(), "Observer".into(), 1);
        actor
            .attendees
            .insert(UserId::new(1).unwrap(), attendance(owner.clone(), false));
        actor
            .attendees
            .insert(UserId::new(2).unwrap(), attendance(observer, true));
        let now = Instant::now();
        actor.cleanup(now).await?;
        owner.cancel.cancel();
        actor.cleanup(now).await?;
        actor
            .cleanup(
                (now + PREGAME_RECONNECT_GRACE)
                    .checked_sub(Duration::from_millis(1))
                    .unwrap(),
            )
            .await?;
        ensure!(
            !actor.retired && state.get(id).await?.is_some(),
            "Disconnected player lost the reconnect grace period"
        );
        actor.cleanup(now + PREGAME_RECONNECT_GRACE).await?;
        ensure!(actor.retired, "Abandoned pregame did not retire");
        ensure!(
            state.load().await?.is_empty(),
            "Abandoned pregame remained in durable storage"
        );
        let mut removed = false;
        let mut observer_booted = false;
        while let Ok(notification) = notifications.try_recv() {
            match notification {
                HubCommand::Retire(table) => removed |= table == id,
                HubCommand::Effects(effects) => {
                    observer_booted |= effects.messages.iter().any(|(session, message)| {
                        session.user == UserId::new(2).unwrap()
                            && crate::transport::is_event(message, "tableLeft")
                    });
                }
                _ => {}
            }
        }
        ensure!(
            removed && observer_booted,
            "Retirement did not notify the directory and remaining spectator"
        );
        drop(actor);
        ensure!(
            capacity.available_permits() == 1,
            "Abandoned table retained capacity"
        );
    }
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn restored_pregames_allow_reconnects_and_keep_connected_afk_players() -> Result<()> {
    let Some((db, store, state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let mut table = pregame(id);
    table.created = OffsetDateTime::now_utc() - TimeDuration::days(1);
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(32);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let now = Instant::now();
    actor.cleanup(now).await?;
    ensure!(
        !actor.retired,
        "Recovery immediately deleted an old pregame"
    );
    let (owner, _frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 2);
    actor
        .reattend(owner.clone(), &BTreeSet::new(), false, None)
        .await?;
    let later = now + PREGAME_RECONNECT_GRACE;
    actor.cleanup(later).await?;
    ensure!(
        !actor.retired && state.get(id).await?.is_some(),
        "Connected AFK player lost the table"
    );
    owner.cancel.cancel();
    actor.cleanup(later).await?;
    actor
        .cleanup(
            (later + PREGAME_RECONNECT_GRACE)
                .checked_sub(Duration::from_millis(1))
                .unwrap(),
        )
        .await?;
    ensure!(
        !actor.retired,
        "Reconnecting did not reset the disconnect grace period"
    );
    actor.cleanup(later + PREGAME_RECONNECT_GRACE).await?;
    ensure!(
        actor.retired && state.load().await?.is_empty(),
        "Recovered table survived permanent abandonment"
    );
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn a_join_whose_session_was_replaced_during_the_save_wakes_the_cleanup() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let table = pregame(id);
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(32);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    // The player connected again while the table saved the join. The hub did not tell the table,
    // because the table did not list the player yet.
    let (replaced, _frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    replaced.cancel.cancel();
    actor.initialize(replaced, vec![]).await?;
    ensure!(
        tokio::time::timeout(Duration::from_secs(1), actor.cleanup.notified())
            .await
            .is_ok(),
        "The table kept an attendance with a replaced session and did not wake its cleanup"
    );
    let now = Instant::now();
    actor.cleanup(now).await?;
    ensure!(!actor.retired, "The player lost the reconnect grace period");
    actor.cleanup(now + PREGAME_RECONNECT_GRACE).await?;
    ensure!(actor.retired, "The player kept the seat with no timer");
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn abandoned_pregame_cleanup_does_not_override_newer_state() -> Result<()> {
    let Some((db, store, state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let table = pregame(id);
    let revision = store.save_at(&table, 0).await?;
    let (hub, mut notifications) = mpsc::channel(32);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table.clone(),
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let now = Instant::now();
    actor.cleanup(now).await?;
    let newer = store.save_at(&table, revision).await?;
    ensure!(
        actor.cleanup(now + PREGAME_RECONNECT_GRACE).await.is_err(),
        "Cleanup overwrote a newer checkpoint"
    );
    ensure!(!actor.retired, "Failed cleanup did not preserve the table");
    ensure!(
        state.get(id).await?.context("Checkpoint deleted")?.revision == newer,
        "Cleanup removed newer authoritative state"
    );
    ensure!(
        notifications.try_recv().is_err(),
        "Failed cleanup announced retirement"
    );
    store.close().await?;
    db.close().await;
    Ok(())
}
#[tokio::test]
async fn a_failed_cleanup_save_still_replaces_a_departed_leader_on_retry() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let mut table = review(id, EndCondition::TerminatedByPlayer)?;
    table.visible = true;
    let revision = store.save_at(&table, 0).await?;
    let (hub, mut notifications) = mpsc::channel(32);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table.clone(),
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let (leader, _leader_frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    let (viewer, _viewer_frames) = Session::new(UserId::new(3).unwrap(), "Carol".into(), 1);
    for session in [&leader, &viewer] {
        actor
            .reattend(session.clone(), &BTreeSet::new(), true, None)
            .await?;
    }
    published(&mut notifications, "");
    leader.cancel.cancel();
    let now = Instant::now();
    actor.cleanup(now).await?;
    // Another save makes the save of the new leader fail.
    let newer = store.save_at(&actor.table, actor.saved.revision).await?;
    let due = now + LEADER_RECONNECT_GRACE;
    ensure!(
        actor.cleanup(due).await.is_err(),
        "The cleanup saved over a newer table"
    );
    actor.saved = store.saved_at(id, newer).await?;
    actor.cleanup(due).await?;
    ensure!(
        actor.table.owner.user_id == viewer.user,
        "The departed leader still leads the replay"
    );
    ensure!(
        published(
            &mut notifications,
            hanabi_protocol::event::TABLE_OWNER.name()
        ) == 1,
        "The viewer was not told of the new leader"
    );
    actor.retire().await?;
    store.close().await?;
    db.close().await;
    Ok(())
}
#[tokio::test]
async fn a_failed_save_does_not_use_up_the_full_table_notice() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let table = pregame(id);
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(32);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let (bob, _frames) = Session::new(UserId::new(2).unwrap(), "Bob".into(), 1);
    // Another save makes the first notice's save fail.
    let newer = store.save_at(&actor.table, actor.saved.revision).await?;
    let error = actor
        .join_full(&bob)
        .await
        .err()
        .context("The join succeeded")?;
    ensure!(
        matches!(error, CommandError::Internal(_)),
        "The save did not fail"
    );
    actor.saved = store.saved_at(id, newer).await?;
    let told = "This table is full. The players were told that you want to join.";
    for expected in [told, "This table is full."] {
        let error = actor
            .join_full(&bob)
            .await
            .err()
            .context("The join succeeded")?;
        ensure!(error.to_string() == expected, "{error}");
    }
    store.close().await?;
    db.close().await;
    Ok(())
}
#[tokio::test]
async fn canceled_reservations_and_uninstalled_tables_release_capacity_after_durable_cleanup()
-> Result<()> {
    let Some((db, store, state)) = fixture_store().await? else {
        return Ok(());
    };
    let capacity = Arc::new(Semaphore::new(1));
    for persist in [false, true] {
        let tasks = TaskTracker::new();
        let id = store.allocate_table().await?;
        let mut allocation = Allocation::new(
            id,
            capacity.clone().try_acquire_owned()?,
            store.clone(),
            tasks.clone(),
            0,
        );
        if persist {
            allocation.revision = store.save_at(&pregame(id), 0).await?;
        }
        ensure!(
            capacity.available_permits() == 0,
            "Allocation did not retain capacity"
        );
        drop(allocation);
        tasks.close();
        tokio::time::timeout(Duration::from_secs(3), tasks.wait()).await?;
        ensure!(
            state.get(id).await?.is_none(),
            "Canceled creation leaked same-owner state"
        );
        ensure!(
            capacity.available_permits() == 1,
            "Cleanup did not release capacity"
        );
    }
    store.close().await?;
    db.close().await;
    Ok(())
}
#[tokio::test]
async fn startup_restores_more_saved_tables_than_the_limit() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let result = async {
        for _ in 0..=hub::MAX_TABLES {
            store
                .save_at(&pregame(store.allocate_table().await?), 0)
                .await?;
        }
        let tasks = TaskTracker::new();
        let (sender, _) = Hub::recover(
            store.clone(),
            tasks.clone(),
            crate::server_info::test_info(),
            crate::integrations::IntegrationSlot::default(),
        )
        .await?;
        let (reply, replied) = oneshot::channel();
        sender.send(HubCommand::Stop(reply)).await?;
        replied.await?;
        tasks.close();
        tasks.wait().await;
        ensure!(
            store.recover().await?.tables.len() == hub::MAX_TABLES + 1,
            "A saved table was lost"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    store.close().await?;
    db.close().await;
    result
}
#[tokio::test]
async fn full_table_mailboxes_do_not_block_hub_and_replacements_fence_private_effects() -> Result<()>
{
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let (sender, receiver) = mpsc::channel(16);
    let (old, mut old_frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    let (table_sender, _table_receiver) = mpsc::channel(1);
    let (drain, _drained) = oneshot::channel();
    table_sender
        .try_send(TableCommand::Drain(drain))
        .map_err(|_| anyhow::anyhow!("fixture mailbox"))?;
    let view = TableView {
        players: vec![UserId::new(1).unwrap()],
        owner: UserId::new(1).unwrap(),
        replay: false,
        replay_game: None,
        listing: None,
        reconnects: BTreeMap::new(),
    };
    let mut hub = Hub {
        receiver,
        sender: sender.clone(),
        sessions: HashMap::new(),
        tables: HashMap::new(),
        closing: false,
        store: store.clone(),
        tasks: TaskTracker::new(),
        capacity: Arc::new(Semaphore::new(1)),
        reservations: HashMap::new(),
        next_reservation: 0,
        info: crate::server_info::test_info(),
        integrations: crate::integrations::IntegrationSlot::default(),
    };
    hub.sessions.insert(
        UserId::new(1).unwrap(),
        Presence {
            status: Status::Playing,
            table: Some(TableId::new(42).unwrap()),
            ..Presence::new(
                old.clone(),
                &hanabi_protocol::Settings::default(),
                Blocks::default(),
            )
        },
    );
    hub.tables.insert(
        TableId::new(42).unwrap(),
        Entry {
            handle: TableHandle {
                sender: table_sender,
                cleanup: Arc::new(Notify::new()),
                retired: Arc::default(),
            },
            view: view.clone(),
            attendees: BTreeSet::new(),
            published: true,
        },
    );
    let task = tokio::spawn(hub.run());
    let (reply, replied) = oneshot::channel();
    sender
        .send(HubCommand::Client {
            session: old.clone(),
            message: client_message("gameInitLoad", &json!({"tableId":42}))?,
            reply,
        })
        .await?;
    ensure!(
        matches!(
            tokio::time::timeout(Duration::from_secs(1), replied).await??,
            Err(CommandError::Rejected { message, .. }) if message.contains("busy")
        ),
        "A saturated table queue did not refuse the command as busy"
    );
    let (reply, replied) = oneshot::channel();
    sender
        .send(HubCommand::Reply {
            session: old.clone(),
            frame: "reply".into(),
            reply,
        })
        .await?;
    tokio::time::timeout(Duration::from_secs(1), replied).await???;
    ensure!(old_frames.try_recv().is_ok(), "Hub blocked on table");
    let (new, mut new_frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 2);
    let (reply, replied) = oneshot::channel();
    sender
        .send(HubCommand::Register {
            session: new.clone(),
            blocks: BTreeSet::new(),
            welcome: test_welcome(),
            initial: vec![],
            reply,
        })
        .await?;
    replied.await??;
    ensure!(!old.active(), "Replacement did not cancel old session");
    sender
        .send(HubCommand::Effects(Effects {
            table: TableId::new(42).unwrap(),
            view,
            attendees: BTreeSet::new(),
            statuses: vec![(
                old.clone(),
                Status::Playing,
                Some(TableId::new(42).unwrap()),
            )],
            messages: vec![(old.clone(), "secret private frame".into())],
        }))
        .await?;
    let (reply, replied) = oneshot::channel();
    sender
        .send(HubCommand::Reply {
            session: new.clone(),
            frame: "reply".into(),
            reply,
        })
        .await?;
    replied.await??;
    while let Ok(frame) = new_frames.try_recv() {
        ensure!(
            !frame.message.to_text()?.contains("secret"),
            "Old-generation secret reached new socket"
        );
    }
    ensure!(
        old_frames.try_recv().is_err(),
        "Old generation received private output"
    );
    let (reply, replied) = oneshot::channel();
    sender.send(HubCommand::Stop(reply)).await?;
    replied.await?;
    task.await?;
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn a_table_that_panics_is_removed_and_frees_its_players() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let (sender, receiver) = mpsc::channel(16);
    let (alice, mut frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    let (table_sender, _table_receiver) = mpsc::channel(1);
    let mut hub = Hub {
        receiver,
        sender: sender.clone(),
        sessions: HashMap::new(),
        tables: HashMap::new(),
        closing: false,
        store: store.clone(),
        tasks: TaskTracker::new(),
        capacity: Arc::new(Semaphore::new(1)),
        reservations: HashMap::new(),
        next_reservation: 0,
        info: crate::server_info::test_info(),
        integrations: crate::integrations::IntegrationSlot::default(),
    };
    hub.sessions.insert(
        UserId::new(1).unwrap(),
        Presence {
            status: Status::Playing,
            table: Some(TableId::new(42).unwrap()),
            ..Presence::new(
                alice.clone(),
                &hanabi_protocol::Settings::default(),
                Blocks::default(),
            )
        },
    );
    hub.tables.insert(
        TableId::new(42).unwrap(),
        Entry {
            handle: TableHandle {
                sender: table_sender,
                cleanup: Arc::new(Notify::new()),
                retired: Arc::default(),
            },
            view: TableView {
                players: vec![UserId::new(1).unwrap()],
                owner: UserId::new(1).unwrap(),
                replay: false,
                replay_game: None,
                listing: Some(test_table()),
                reconnects: BTreeMap::new(),
            },
            attendees: BTreeSet::new(),
            published: true,
        },
    );
    hub.supervise(TableId::new(42).unwrap(), async { panic!("A table bug") });
    let task = tokio::spawn(hub.run());
    let result = async {
        let mut seen = Vec::new();
        tokio::time::timeout(Duration::from_secs(3), async {
            while !(seen
                .iter()
                .any(|f: &String| crate::transport::is_event(f, "tableRemoved"))
                && seen
                    .iter()
                    .any(|f| crate::transport::is_event(f, "tableLeft"))
                && seen
                    .iter()
                    .any(|f| crate::transport::is_event(f, "warning"))
                && seen.iter().any(|f| crate::transport::is_event(f, "user")))
            {
                let frame = frames.recv().await.context("Socket closed")?;
                seen.push(frame.message.to_text()?.to_owned());
            }
            Ok::<(), anyhow::Error>(())
        })
        .await??;
        let user = seen
            .iter()
            .rfind(|f| crate::transport::is_event(f, "user"))
            .context("Missing user update")?;
        ensure!(
            user.contains(r#""activity":{"type":"lobby"}"#),
            "The player did not return to the lobby: {user}"
        );
        let (reply, replied) = oneshot::channel();
        sender
            .send(HubCommand::ReserveSeats {
                users: vec![UserId::new(1).unwrap()],
                from: TableId::new(7).unwrap(),
                reply,
            })
            .await?;
        ensure!(
            replied.await?.is_ok(),
            "The failed table still holds its player's seat"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let (reply, replied) = oneshot::channel();
    sender.send(HubCommand::Stop(reply)).await?;
    replied.await?;
    task.await?;
    store.close().await?;
    db.close().await;
    result
}

#[test]
fn a_table_that_players_and_spectators_filled_still_fits_in_a_checkpoint() -> Result<()> {
    const CHAT_BATCH: usize = 64;
    let mut table = review(TableId::new(1).unwrap(), EndCondition::TerminatedByPlayer)?;
    let name = "x".repeat(crate::accounts::MAX_USERNAME_LENGTH);
    // Quotes are the characters that grow the most when escaped as HTML.
    let text = crate::accounts::normalize_chat(&"\"".repeat(hanabi_protocol::MAX_CHAT_LENGTH))
        .map_err(anyhow::Error::msg)?;
    // Checking after each batch instead of each message overshoots the budget, which only makes
    // the table larger.
    let mut bytes = 0;
    while table.chat.len() < MAX_KEPT_CHAT_MESSAGES && bytes < MAX_KEPT_CHAT_BYTES {
        for _ in 0..CHAT_BATCH {
            let chat = TableChat {
                id: None,
                user: Some(UserId::new(1).unwrap()),
                message: authored_chat(
                    TableId::new(hanabi_protocol::MAX_SAFE_INTEGER.unsigned_abs()).unwrap(),
                    &name,
                    &text,
                ),
            };
            bytes += serde_json::to_vec(&chat)?.len();
            table.chat.push(chat);
        }
    }
    let notice = format!("{name} left the game.");
    while table.chat.len() < crate::model::MAX_TABLE_CHAT {
        table.chat.push(TableChat {
            id: None,
            user: None,
            message: server_chat(
                TableId::new(hanabi_protocol::MAX_SAFE_INTEGER.unsigned_abs()).unwrap(),
                &notice,
            ),
        });
    }
    // Every seat and the spectators fill each card's note.
    let note = "\"".repeat(hanabi_protocol::MAX_NOTE_LENGTH);
    let cards = hanabi_protocol::MAX_DECK_SIZE + hanabi_protocol::MAX_SUITS;
    let s = table.game_mut().context("Not a game")?;
    s.notes = vec![vec![note.clone(); cards]; hanabi_protocol::MAX_PLAYERS];
    for user in 1.. {
        if play::spectator_note_bytes(s.spectator_notes.values()) > play::MAX_SPECTATOR_NOTE_BYTES {
            break;
        }
        s.spectator_notes.insert(
            UserId::new(user).unwrap(),
            crate::model::NoteOwner {
                name: name.clone(),
                notes: vec![note.clone(); cards],
            },
        );
    }
    let size = serde_json::to_vec(&table)?.len();
    ensure!(
        size <= crate::state::MAX_CHECKPOINT_BYTES,
        "A full table takes {size} bytes, more than a checkpoint's {} bytes",
        crate::state::MAX_CHECKPOINT_BYTES
    );
    Ok(())
}

#[test]
fn hypothetical_back_keeps_morphs() {
    let action = |kind: &str, n: i64| -> hanabi_protocol::HypotheticalEvent {
        let identity = json!({"suitIndex":0,"rank":1});
        let card = json!({"playerIndex":0,"order":n,"identity":identity});
        let mut value = match kind {
            "turn" => json!({"turn":n,"currentPlayerIndex":0}),
            "morph" => json!({"order":n,"identity":identity}),
            "unmorph" => json!({"order":n}),
            _ => card,
        };
        value["type"] = json!(kind);
        serde_json::from_value(value).unwrap()
    };
    let text = |actions: &[hanabi_protocol::HypotheticalEvent]| {
        actions
            .iter()
            .map(|action| serde_json::to_string(action).unwrap())
            .collect::<Vec<_>>()
    };
    let mut actions = vec![
        action("play", 0),
        action("turn", 1),
        action("morph", 2),
        action("discard", 3),
        action("draw", 4),
        action("turn", 5),
        action("unmorph", 6),
    ];
    undo_hypothetical_turn(&mut actions);
    assert_eq!(
        text(&actions),
        text(&[
            action("play", 0),
            action("turn", 1),
            action("morph", 2),
            action("unmorph", 6),
        ])
    );
    undo_hypothetical_turn(&mut actions);
    assert_eq!(
        text(&actions),
        text(&[action("morph", 2), action("unmorph", 6)])
    );
    undo_hypothetical_turn(&mut actions);
    assert_eq!(
        text(&actions),
        text(&[action("morph", 2), action("unmorph", 6)])
    );
}

#[tokio::test]
async fn unlocked_achievements_reach_the_table_chat_and_the_player() -> Result<()> {
    let Some((db, store, _)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let table = review(id, EndCondition::TerminatedByPlayer)?;
    let revision = store.save_at(&table, 0).await?;
    let (hub, mut notifications) = mpsc::channel(16);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    let (alice, _frames) = Session::new(UserId::new(1).unwrap(), "Alice".into(), 1);
    actor.reattend(alice, &BTreeSet::new(), false, None).await?;
    while notifications.try_recv().is_ok() {}
    // Alice and Bob unlock the first achievement. Only Alice is still at the table.
    let achievement = &crate::achievements::ACHIEVEMENTS[0];
    actor
        .announce_achievements(
            &[
                crate::achievements::Unlocked {
                    user: 1,
                    achievement,
                },
                crate::achievements::Unlocked {
                    user: 2,
                    achievement,
                },
            ],
            &HashMap::from([(1, "Alice".to_owned()), (2, "Bob".to_owned())]),
        )
        .await?;
    let (mut chat, mut toasts) = (Vec::new(), Vec::new());
    while let Ok(notification) = notifications.try_recv() {
        if let HubCommand::Effects(effects) = notification {
            for (session, message) in &effects.messages {
                match crate::transport::event(message) {
                    Some((name, data)) if name == "chat" => {
                        chat.push(data["text"].as_str().unwrap_or("").to_owned());
                    }
                    Some((name, data)) if name == "achievementUnlocked" => {
                        toasts.push((session.user, data["name"].clone()));
                    }
                    _ => {}
                }
            }
        }
    }
    ensure!(
        chat.contains(&format!(
            "Alice unlocked an achievement: {}",
            achievement.name
        )) && chat.contains(&format!(
            "Bob unlocked an achievement: {}",
            achievement.name
        )),
        "The table chat did not announce both unlocks: {chat:?}"
    );
    ensure!(
        toasts == [(UserId::new(1).unwrap(), json!(achievement.name))],
        "Only Alice should get the achievement event: {toasts:?}"
    );
    actor.retire().await?;
    store.close().await?;
    db.close().await;
    Ok(())
}

#[tokio::test]
async fn a_table_that_adds_a_replaced_connection_is_woken_to_remove_it() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let (sender, receiver) = mpsc::channel(16);
    let alice = UserId::new(1).unwrap();
    let table = TableId::new(42).unwrap();
    let (old, _old_frames) = Session::new(alice, "Alice".into(), 1);
    let (table_sender, _table_receiver) = mpsc::channel(1);
    let cleanup = Arc::new(Notify::new());
    let view = TableView {
        players: vec![UserId::new(2).unwrap()],
        owner: UserId::new(2).unwrap(),
        replay: false,
        replay_game: None,
        listing: None,
        reconnects: BTreeMap::new(),
    };
    let mut hub = Hub {
        receiver,
        sender: sender.clone(),
        sessions: HashMap::new(),
        tables: HashMap::new(),
        closing: false,
        store: store.clone(),
        tasks: TaskTracker::new(),
        capacity: Arc::new(Semaphore::new(1)),
        reservations: HashMap::new(),
        next_reservation: 0,
        info: crate::server_info::test_info(),
        integrations: crate::integrations::IntegrationSlot::default(),
    };
    hub.sessions.insert(
        alice,
        Presence::new(
            old.clone(),
            &hanabi_protocol::Settings::default(),
            Blocks::default(),
        ),
    );
    hub.tables.insert(
        table,
        Entry {
            handle: TableHandle {
                sender: table_sender,
                cleanup: cleanup.clone(),
                retired: Arc::default(),
            },
            view: view.clone(),
            attendees: BTreeSet::new(),
            published: true,
        },
    );
    let task = tokio::spawn(hub.run());
    // Alice asked to spectate the table. Her connection is replaced before the hub hears that
    // the table added her, so the hub does not wake the table for the new connection.
    let (new, _new_frames) = Session::new(alice, "Alice".into(), 2);
    let (reply, replied) = oneshot::channel();
    sender
        .send(HubCommand::Register {
            session: new.clone(),
            blocks: BTreeSet::new(),
            welcome: test_welcome(),
            initial: vec![],
            reply,
        })
        .await?;
    replied.await??;
    ensure!(!old.active(), "The replacement did not end the old session");
    // The table checked the old connection while it was still open, and added it.
    sender
        .send(HubCommand::Effects(Effects {
            table,
            view,
            attendees: BTreeSet::from([alice]),
            statuses: vec![(old.clone(), Status::Spectating, Some(table))],
            messages: vec![],
        }))
        .await?;
    let (reply, replied) = oneshot::channel();
    sender
        .send(HubCommand::Reply {
            session: new.clone(),
            frame: "reply".into(),
            reply,
        })
        .await?;
    replied.await??;
    let woken = tokio::time::timeout(Duration::from_millis(100), cleanup.notified())
        .await
        .is_ok();
    let (reply, replied) = oneshot::channel();
    sender.send(HubCommand::Stop(reply)).await?;
    replied.await?;
    task.await?;
    store.close().await?;
    db.close().await;
    ensure!(
        woken,
        "The table keeps a connection that was replaced, and nothing wakes its cleanup"
    );
    Ok(())
}

#[tokio::test]
async fn a_failed_leave_keeps_the_seat_of_a_player_in_the_lobby() -> Result<()> {
    let Some((db, store, _state)) = fixture_store().await? else {
        return Ok(());
    };
    let id = store.allocate_table().await?;
    let mut table = pregame(id);
    let bob_id = UserId::new(2).unwrap();
    if let Phase::Pregame { players, .. } = &mut table.phase {
        players.push(Player {
            id: Some(bob_id),
            name: "Bob".into(),
            bot: false,
            stats: crate::stats::zero_stats(),
        });
    }
    let revision = store.save_at(&table, 0).await?;
    let (hub, _notifications) = mpsc::channel(32);
    let capacity = Arc::new(Semaphore::new(1));
    let saved = store.saved_at(table.id, revision).await?;
    let mut actor = TableActor::new(
        table,
        saved,
        store.clone(),
        hub,
        capacity.try_acquire_owned()?,
        crate::server_info::test_info(),
    );
    // Bob returned to the lobby and kept his seat.
    let (bob, _frames) = Session::new(bob_id, "Bob".into(), 1);
    actor.keep_lobby_seat(bob.clone());
    // Another save makes the save of his leave fail.
    store.save_at(&actor.table, actor.saved.revision).await?;
    let error = actor
        .leave(bob, true)
        .await
        .err()
        .context("The leave succeeded")?;
    ensure!(
        matches!(error, CommandError::Internal(_)),
        "The save did not fail"
    );
    ensure!(
        actor.table.players().iter().any(|p| p.is(bob_id)),
        "Bob is not a player any more"
    );
    let kept = actor.seated_in_lobby.contains_key(&bob_id);
    store.close().await?;
    db.close().await;
    ensure!(
        kept,
        "Bob is still a player, but the failed leave took the seat that he kept in the lobby"
    );
    Ok(())
}
