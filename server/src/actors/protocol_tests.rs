use super::chat::TABLE_CHAT_LIMIT;
use super::*;
use crate::errors::{CommandError, CommandResult};
use crate::{accounts::test_support::TestDb, state::LiveState, transport::Outbound};
use crate::{
    model::{IDLE_TIMEOUT_MS, Phase, Player, TableSnapshot},
    operations::Operation,
    store::Store,
    transport::Session,
};
use anyhow::{Context, Result, bail, ensure};
use hanabi_engine::EndCondition;
use hanabi_protocol::PlayerIndex;
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::{Semaphore, mpsc, oneshot};
use tokio_util::task::TaskTracker;

/// Each harness runs a hub and several sessions against one database.
const MAX_CONNECTIONS: u32 = 8;

struct Harness {
    db: TestDb,
    store: Store,
    state: LiveState,
    hub: mpsc::Sender<HubCommand>,
    tasks: TaskTracker,
    users: Vec<Arc<Session>>,
    outgoing: Vec<mpsc::Receiver<Outbound>>,
}
/// Whether a harness user is a bot account, which the tests mark by name.
fn is_test_bot(name: &str) -> bool {
    name.starts_with("Bot-")
}
fn test_session(
    user: i32,
    name: &str,
    generation: u64,
) -> (Arc<Session>, mpsc::Receiver<Outbound>) {
    Session::with_token(
        crate::transport::Identity {
            user: UserId::new(user).unwrap(),
            name: name.into(),
            normalized_name: crate::accounts::normalize_username(name),
            ip: "127.0.0.1".into(),
            bot: is_test_bot(name),
        },
        generation,
        tokio_util::sync::CancellationToken::new(),
        Arc::new(Semaphore::new(crate::transport::GLOBAL_OUTPUT_BYTES)),
    )
}
impl Harness {
    async fn new(names: &[&str]) -> Result<Option<Self>> {
        let Some(db) = TestDb::with_max_connections(MAX_CONNECTIONS).await else {
            return Ok(None);
        };
        let pool = db.pool.clone();
        for (index, name) in names.iter().enumerate() {
            sqlx::query!("INSERT INTO users(id,username,normalized_username,lookalike_key,password_hash,last_ip,is_bot) VALUES($1,$2,$3,$3,'fixture','127.0.0.1',$4)", hanabi_engine::int(index)+1, name, crate::accounts::normalize_username(name), is_test_bot(name)).execute(&pool).await?;
        }
        let state = LiveState::for_test(&pool).await?;
        let store = Store::fixture(pool, state.clone());
        let tasks = TaskTracker::new();
        let hub = Hub::start(
            store.clone(),
            tasks.clone(),
            crate::server_info::test_info(),
            crate::integrations::IntegrationSlot::default(),
        )
        .await?;
        let mut h = Self {
            db,
            store,
            state,
            hub,
            tasks,
            users: vec![],
            outgoing: vec![],
        };
        for (index, name) in names.iter().enumerate() {
            let (session, outgoing) = test_session(hanabi_engine::int(index) + 1, name, 1);
            h.register(session.clone()).await?;
            h.users.push(session);
            h.outgoing.push(outgoing);
        }
        Ok(Some(h))
    }
    async fn register(&self, session: Arc<Session>) -> Result<()> {
        let (reply, replied) = oneshot::channel();
        self.hub
            .send(HubCommand::Register {
                session,
                blocks: BTreeSet::new(),
                welcome: test_welcome(),
                initial: vec![],
                reply,
            })
            .await?;
        Ok(replied.await??)
    }
    async fn replace(&mut self, index: usize) -> Result<(Arc<Session>, mpsc::Receiver<Outbound>)> {
        let old = self.users[index].clone();
        let (session, outgoing) = test_session(old.user.get(), &old.name, old.generation + 1);
        self.register(session.clone()).await?;
        self.users[index] = session;
        Ok((old, std::mem::replace(&mut self.outgoing[index], outgoing)))
    }
    async fn begin(
        &self,
        index: usize,
        command: &str,
        data: Value,
    ) -> Result<oneshot::Receiver<CommandResult<Option<ReplyData>>>> {
        let (reply, replied) = oneshot::channel();
        self.hub
            .send(HubCommand::Client {
                session: self.users[index].clone(),
                message: client_message(command, &data)?,
                reply,
            })
            .await?;
        Ok(replied)
    }
    async fn send(&self, index: usize, command: &str, data: Value) -> Result<()> {
        self.answer(index, command, data).await?;
        Ok(())
    }
    /// Sends a request and returns its reply's data, if it has any.
    async fn answer(&self, index: usize, command: &str, data: Value) -> Result<Option<ReplyData>> {
        Ok(tokio::time::timeout(
            Duration::from_secs(10),
            self.begin(index, command, data).await?,
        )
        .await???)
    }
    /// Sends a request whose reply carries data, and returns the data.
    async fn request(&self, index: usize, command: &str, data: Value) -> Result<Value> {
        let reply = self
            .answer(index, command, data)
            .await?
            .with_context(|| format!("The reply to {command} has no data"))?;
        Ok(reply.data)
    }
    async fn barrier(&self, index: usize) -> Result<()> {
        let (reply, replied) = oneshot::channel();
        self.hub
            .send(HubCommand::Directory {
                session: self.users[index].clone(),
                reply,
            })
            .await?;
        replied.await??;
        Ok(())
    }
    fn frames(&mut self, index: usize) -> Vec<(String, Value)> {
        let mut values = vec![];
        while let Ok(frame) = self.outgoing[index].try_recv() {
            if let Ok(text) = frame.message.to_text()
                && let Some(event) = crate::transport::event(text)
            {
                values.push(event);
            }
        }
        values
    }
    async fn receive(&mut self, index: usize, command: &str) -> Result<Value> {
        Ok(self.receive_after(index, command).await?.1)
    }
    /// Waits for the recipient to enter a game or a replay: a `tableJoined` that is not for a
    /// pregame.
    async fn receive_game(&mut self, index: usize) -> Result<Value> {
        loop {
            let joined = self.receive(index, "tableJoined").await?;
            if joined["stage"] != "pregame" {
                return Ok(joined);
            }
        }
    }
    /// Waits for a message, and also returns the names of the messages before it.
    async fn receive_after(&mut self, index: usize, command: &str) -> Result<(Vec<String>, Value)> {
        tokio::time::timeout(Duration::from_secs(15), async {
            let mut before = vec![];
            while let Some(frame) = self.outgoing[index].recv().await {
                if let Ok(text) = frame.message.to_text()
                    && let Some((name, body)) = crate::transport::event(text)
                {
                    if name == command {
                        return Ok((before, body));
                    }
                    before.push(name);
                }
            }
            bail!("Socket ended while waiting for {command}")
        })
        .await?
    }
    /// Runs a lobby command that adds or removes a block and hands its effects to the hub, as the
    /// web layer does.
    async fn change_block(&self, index: usize, command: &str, name: &str) -> Result<()> {
        let session = self.users[index].clone();
        let caller = session.identity.clone();
        let effects = crate::lobby::dispatch(
            &self.store.primary,
            "secret",
            &caller,
            &[],
            client_message(command, &json!({"username":name}))?,
        )
        .await?
        .context("Missing lobby effects")?
        .into_iter()
        .map(|effect| match effect {
            crate::lobby::Effect::Publish(publication) => Ok(publication),
            other => Err(anyhow::anyhow!("Unexpected lobby effect: {other:?}")),
        })
        .collect::<Result<Vec<_>>>()?;
        let (reply, replied) = oneshot::channel();
        self.hub
            .send(HubCommand::LobbyEffects {
                session,
                effects,
                reply,
            })
            .await?;
        Ok(replied.await??)
    }
    /// Creates a table named `name`, with the other `settings` that are given.
    async fn create(&mut self, index: usize, name: &str, mut settings: Value) -> Result<TableId> {
        settings["name"] = json!(name);
        self.send(index, "tableCreate", json!({ "settings": settings }))
            .await?;
        self.receive(index, "tableJoined").await?["tableId"]
            .as_u64()
            .and_then(TableId::new)
            .context("Missing table identity")
    }
    async fn replay(&mut self, index: usize) -> Result<TableId> {
        self.send(index,"replayCreate",json!({"source":{"type":"imported","game":{"playerNames":["Alice","Bob"],"seed":"p2v0s1"}},"visibility":{"type":"shared","joinExisting":false,"spoilerFree":false}})).await?;
        self.receive_game(index).await?["tableId"]
            .as_u64()
            .and_then(TableId::new)
            .context("Missing replay identity")
    }
    /// Starts a table as its owner sees it, with the players seated at it.
    async fn start(&self, index: usize, id: TableId) -> Result<()> {
        let request = self.store.start_request(id).await?;
        self.send(index, "tableStart", request).await
    }
    async fn snapshot(&self, id: TableId) -> Result<(TableSnapshot, i32)> {
        self.store.get(id).await?.context("Missing durable table")
    }
    async fn wait_locks(&self, count: i64) -> Result<()> {
        tokio::time::timeout(Duration::from_secs(3),async{
            loop{
                let waiting:i64=sqlx::query_scalar!("SELECT count(*) AS \"v!\" FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND (query LIKE '%user_stats%' OR query LIKE '%user_best_scores%')").fetch_one(&self.store.primary).await?;
                if waiting>=count{return Ok::<(),anyhow::Error>(());}
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await?
    }
    async fn stop_hub(&self) -> Result<()> {
        let (reply, replied) = oneshot::channel();
        self.hub.send(HubCommand::Quiesce(reply)).await?;
        for handle in replied.await? {
            let (reply, replied) = oneshot::channel();
            if handle.sender.send(TableCommand::Drain(reply)).await.is_ok() {
                tokio::time::timeout(Duration::from_secs(10), replied).await???;
            }
        }
        let (reply, replied) = oneshot::channel();
        self.hub.send(HubCommand::Stop(reply)).await?;
        replied.await?;
        self.tasks.close();
        self.tasks.wait().await;
        Ok(())
    }
    async fn restart(&mut self) -> Result<()> {
        self.stop_hub().await?;
        self.start_hub().await
    }
    /// Starts a hub after `stop_hub`, which recovers the saved tables, and reconnects every user.
    async fn start_hub(&mut self) -> Result<()> {
        self.tasks = TaskTracker::new();
        self.hub = Hub::start(
            self.store.clone(),
            self.tasks.clone(),
            crate::server_info::test_info(),
            crate::integrations::IntegrationSlot::default(),
        )
        .await?;
        for index in 0..self.users.len() {
            let old = &self.users[index];
            let (session, outgoing) = Session::new(old.user, old.name.clone(), old.generation + 1);
            self.register(session.clone()).await?;
            self.users[index] = session;
            self.outgoing[index] = outgoing;
        }
        Ok(())
    }
    async fn close(self) -> Result<()> {
        self.stop_hub().await?;
        self.store.close().await?;
        self.db.close().await;
        Ok(())
    }
}
#[tokio::test]
async fn player_shadow_is_cleared_when_a_spectator_joins() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Observer", "Watcher"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Joining after shadowing", json!({})).await?;
        for index in [1, 2] {
            h.send(
                index,
                "tableSpectate",
                json!({"tableId":id,"shadowingPlayerIndex":0}),
            )
            .await?;
        }
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        let (table, _) = h.snapshot(id).await?;
        for (index, player_id, spectator) in [(1, 2, false), (2, 1, true)] {
            let seat = table
                .players()
                .iter()
                .position(|p| p.is(UserId::new(player_id).unwrap()))
                .unwrap();
            let init = h
                .request(index, "gameInitLoad", json!({"tableId":id}))
                .await?;
            ensure!(
                init["mode"]["ourPlayerIndex"] == json!(seat)
                    && init["mode"]["type"] == if spectator { "shadowing" } else { "playing" },
                "Joining changed the player or spectator viewpoint: {init}"
            );
        }
        ensure!(
            table
                .shadows
                .get(&UserId::new(2).unwrap())
                .copied()
                .flatten()
                .is_none(),
            "Joining retained a durable shadow selection"
        );
        // A spectator who does not shadow has no seat.
        h.send(3, "tableSpectate", json!({"tableId":id})).await?;
        let init = h.request(3, "gameInitLoad", json!({"tableId":id})).await?;
        ensure!(
            init["mode"] == json!({"type": "spectating"}),
            "A spectator without a shadow received a seat: {init}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_pregame_spectator_changes_their_shadow_in_place() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Observer"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Changing the shadow", json!({})).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        h.barrier(1).await?;
        h.frames(0);
        h.frames(1);
        h.send(
            1,
            "tableSpectate",
            json!({"tableId":id,"shadowingPlayerIndex":0}),
        )
        .await?;
        h.barrier(0).await?;
        h.barrier(1).await?;
        let (table, _) = h.snapshot(id).await?;
        ensure!(
            table.shadows.get(&UserId::new(2).unwrap()) == Some(&PlayerIndex::new(0)),
            "The spectator does not shadow the player"
        );
        let names: Vec<String> = h.frames(1).into_iter().map(|(name, _)| name).collect();
        ensure!(
            !names
                .iter()
                .any(|name| name == "tableJoined" || name == "chatList"),
            "Changing the shadow joined the table again: {names:?}"
        );
        ensure!(
            !h.frames(0).iter().any(|(name, _)| name == "chat"),
            "Changing the shadow posted a chat notice"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn only_the_start_of_a_game_is_marked_as_just_started() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Just started", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        let started = h.receive_game(1).await?;
        ensure!(
            started["stage"] == "justStarted",
            "A player was not told that the game started: {started}"
        );
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        let joined = h.receive_game(2).await?;
        ensure!(
            joined["stage"] == "playing",
            "A spectator who joined a game in progress was told that it started: {joined}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn player_shadow_from_saved_games_is_cleared_on_reattend() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Recovered player viewpoint", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.stop_hub().await?;
        let (mut table, revision) = h.snapshot(id).await?;
        let alice = table
            .players()
            .iter()
            .position(|p| p.is(UserId::new(1).unwrap()))
            .unwrap();
        let bob = table
            .players()
            .iter()
            .position(|p| p.is(UserId::new(2).unwrap()))
            .unwrap();
        table
            .shadows
            .insert(UserId::new(2).unwrap(), PlayerIndex::new(alice));
        h.store.save_at(&table, revision).await?;
        h.tasks = TaskTracker::new();
        h.hub = Hub::start(
            h.store.clone(),
            h.tasks.clone(),
            crate::server_info::test_info(),
            crate::integrations::IntegrationSlot::default(),
        )
        .await?;
        for index in 0..h.users.len() {
            h.replace(index).await?;
        }
        for restarted in [false, true] {
            if restarted {
                h.restart().await?;
            }
            h.send(1, "tableReattend", json!({"tableId":id})).await?;
            let init = h.request(1, "gameInitLoad", json!({"tableId":id})).await?;
            ensure!(
                init["mode"] == json!({"type": "playing", "ourPlayerIndex": bob}),
                "A recovered player kept another player's viewpoint: {init}"
            );
            ensure!(
                h.snapshot(id)
                    .await?
                    .0
                    .shadows
                    .get(&UserId::new(2).unwrap())
                    .copied()
                    .flatten()
                    .is_none(),
                "Reconnect did not clear the durable shadow selection"
            );
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn spectators_receive_turns_between_the_game_state_and_loading_it() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Observer"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Fast game", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        h.send(2, "gameStateLoad", json!({"tableId":id})).await?;
        h.receive(2, "gameState").await?;
        // A turn before the spectator reports that it loaded the game.
        let (table, _) = h.snapshot(id).await?;
        let game = &table.game().context("Missing game")?.game;
        let active = game.active_player_index;
        let index = h
            .users
            .iter()
            .position(|user| table.players()[active].is(user.user))
            .context("Missing active player")?;
        let card = game.players[active].hand[0];
        h.send(
            index,
            "playerAction",
            json!({"tableId":id,"action":{"type":"play","order":card}}),
        )
        .await?;
        h.barrier(index).await?;
        let events = h
            .frames(2)
            .into_iter()
            .filter(|(command, _)| command == "gameEvent")
            .count();
        ensure!(events > 0, "The spectator missed the turn");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn duck_clue_identity_is_private_in_live_history_and_recovery_but_not_completed_replays()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol", "Observer", "Shadow"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h
            .create(
                0,
                "Duck privacy",
                json!({"options":{"variantRecipe":"r-y-g-b-p_duck"}}),
            )
            .await?;
        for index in 1..3 {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.start(0, id).await?;
        h.send(3, "tableSpectate", json!({"tableId":id})).await?;
        h.send(
            4,
            "tableSpectate",
            json!({"tableId":id,"shadowingPlayerIndex":0}),
        )
        .await?;
        ensure!(
            h.send(0, "tableSpectate", json!({"tableId":id}))
                .await
                .is_err(),
            "Player obtained an unrestricted spectator view"
        );
        for index in 0..5 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.barrier(0).await?;
        for index in 0..5 {
            h.frames(index);
        }
        let mut originals = vec![];
        for clue_type in [
            hanabi_engine::ClueType::Color,
            hanabi_engine::ClueType::Rank,
        ] {
            let (table, _) = h.snapshot(id).await?;
            let game = table.game().unwrap().game.state();
            let seat = game.active_player_index;
            let target = (seat + 1) % game.players.len();
            let values = if clue_type == hanabi_engine::ClueType::Color {
                0..5
            } else {
                1..6
            };
            let action = values
                .map(|value| {
                    if clue_type == hanabi_engine::ClueType::Color {
                        json!({"type":"clue","receiverIndex":target,"clue":{"type":"color","color":value}})
                    } else {
                        json!({"type":"clue","receiverIndex":target,"clue":{"type":"rank","rank":value}})
                    }
                })
                .find(|action| {
                    serde_json::from_value::<hanabi_engine::PlayerAction>(action.clone()).is_ok_and(
                        |action| !hanabi_engine::touched_orders(game, &action).is_empty(),
                    )
                })
                .context("Missing legal clue")?;
            let index = h
                .users
                .iter()
                .position(|user| table.players()[seat].is(user.user))
                .unwrap();
            h.send(index, "playerAction", json!({"tableId":id,"action":action}))
                .await?;
            h.barrier(index).await?;
            let clue = action["clue"].clone();
            originals.push(clue.clone());
            for index in 0..5 {
                let events = h
                    .frames(index)
                    .into_iter()
                    .filter(|(name, _)| name == "gameEvent")
                    .flat_map(|(_, body)| body["events"].as_array().unwrap().clone())
                    .filter(|event| event["type"] == "clue")
                    .collect::<Vec<_>>();
                ensure!(events.len() == 1, "Missing live clue event");
                ensure!(
                    events[0]["clue"]
                        == if index == 3 {
                            clue.clone()
                        } else {
                            Value::Null
                        },
                    "Live clue identity leaked or spectator view changed"
                );
                ensure!(
                    events[0]["orders"]
                        .as_array()
                        .is_some_and(|list| !list.is_empty()),
                    "Public touched cards were lost"
                );
            }
        }
        for recovered in [false, true] {
            if recovered {
                h.restart().await?;
                for index in 0..3 {
                    h.send(index, "tableReattend", json!({"tableId":id}))
                        .await?;
                }
                h.send(3, "tableSpectate", json!({"tableId":id})).await?;
                h.send(
                    4,
                    "tableSpectate",
                    json!({"tableId":id,"shadowingPlayerIndex":0}),
                )
                .await?;
            }
            for index in 0..5 {
                h.send(index, "gameStateLoad", json!({"tableId":id})).await?;
                let history = h.receive(index, "gameState").await?;
                let clues = history["events"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter(|event| event["type"] == "clue")
                    .map(|event| event["clue"].clone())
                    .collect::<Vec<_>>();
                let expected = if index == 3 {
                    originals.clone()
                } else {
                    vec![Value::Null; 2]
                };
                ensure!(
                    clues == expected,
                    "Clue identity leaked through history or recovery"
                );
            }
        }
        let (table, _) = h.snapshot(id).await?;
        let authoritative = serde_json::to_value(&table.game().unwrap().game.events)?;
        let saved = authoritative
            .as_array()
            .unwrap()
            .iter()
            .filter(|event| event["type"] == "clue")
            .map(|event| {
                // The engine names a clue's color or rank `value`; the wire names it by its type.
                let clue = &event["clue"];
                let kind = clue["type"].as_str().unwrap_or_default();
                json!({ "type": kind, (kind): clue["value"] })
            })
            .collect::<Vec<_>>();
        ensure!(
            saved == originals,
            "Recipient filtering changed authoritative history"
        );
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        for index in 0..5 {
            let finished = h.receive(index, "gameFinished").await?;
            let clues = finished["events"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|event| event["type"] == "clue")
                .map(|event| event["clue"].clone())
                .collect::<Vec<_>>();
            ensure!(clues == originals, "Completed replay lost the actual clues");
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn leader_transfers_announce_the_actor_and_target_once_to_the_table() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice<&>", "Bob<&>", "Outsider"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Leader announcements", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        for phase in 0..3 {
            if phase == 1 {
                h.start(1, id).await?;
                for index in 0..2 {
                    h.send(index, "gameLoaded", json!({"tableId":id})).await?;
                }
            } else if phase == 2 {
                h.send(0, "tableTerminate", json!({"tableId":id})).await?;
            }
            h.barrier(0).await?;
            for index in 0..3 {
                h.frames(index);
            }
            let before = h.snapshot(id).await?.0.chat.len();
            let actor = usize::from(phase == 1);
            let target = 1 - actor;
            let data = json!({"tableId":id,"userId":h.users[target].user});
            h.send(actor, "tableSetOwner", data).await?;
            let expected = format!(
                "{} has passed table ownership to: {}",
                h.users[actor].name, h.users[target].name
            );
            h.barrier(0).await?;
            for index in 0..2 {
                let messages = chat_messages(&h.frames(index));
                ensure!(
                    messages.len() == 1,
                    "Expected one leader-change announcement"
                );
                ensure!(messages[0]["text"] == expected);
                ensure!(messages[0]["kind"] == json!({"type":"public","author":{"type":"server"}}));
            }
            ensure!(
                chat_messages(&h.frames(2)).is_empty(),
                "Leader notice leaked outside the table"
            );
            let table = h.snapshot(id).await?.0;
            ensure!(
                table.chat.len() == before + 1
                    && table.chat[before].message.message.text == expected
            );
            ensure!(
                h.send(
                    2,
                    "tableSetOwner",
                    json!({"tableId":id,"userId":h.users[actor].user})
                )
                .await
                .is_err()
            );
            ensure!(
                h.send(actor, "tableSetOwner", json!({"tableId":id,"userId":99}))
                    .await
                    .is_err()
            );
            ensure!(
                h.send(
                    actor,
                    "tableSetOwner",
                    json!({"tableId":id,"userId":h.users[target].user})
                )
                .await
                .is_err()
            );
            h.barrier(0).await?;
            for index in 0..3 {
                ensure!(
                    chat_messages(&h.frames(index)).is_empty(),
                    "Rejected or duplicate transfer emitted chat"
                );
            }
        }
        // Bob now leads the shared replay, and Alice, who follows, takes the lead.
        h.send(
            0,
            "tableSetOwner",
            json!({"tableId":id,"userId":h.users[0].user}),
        )
        .await?;
        h.barrier(0).await?;
        let expected = format!("{} has taken table ownership.", h.users[0].name);
        for index in 0..2 {
            let messages = chat_messages(&h.frames(index));
            ensure!(messages.len() == 1 && messages[0]["text"] == expected);
        }
        ensure!(h.snapshot(id).await?.0.owner.user_id == h.users[0].user);
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_live_game_sends_its_seed_only_when_it_ends() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Hidden seed", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        let init = h.request(1, "gameInitLoad", json!({"tableId":id})).await?;
        ensure!(
            init.get("seed").is_none(),
            "A live game sent its seed: {init}"
        );
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        let finished = h.receive(1, "gameFinished").await?;
        let seed = h.snapshot(id).await?.0.game().unwrap().seed.clone();
        ensure!(
            seed.is_some() && finished["seed"] == json!(seed),
            "A finished game did not send its seed: {finished}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn the_end_of_a_game_posts_a_chat_notice() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "End notice", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
        }
        h.send(0, "chat", json!({"tableId":id,"text":"Unread by Bob"}))
            .await?;
        h.send(0, "chatRead", json!({"tableId":id})).await?;
        for index in [1, 0] {
            h.send(
                index,
                "tableTerminateVote",
                json!({"tableId":id,"voted":true}),
            )
            .await?;
        }
        // The notice follows the end of the game. It is read for Alice, who had read all of the
        // chat, but not for Bob.
        for (index, read) in [(0, json!(true)), (1, Value::Null)] {
            h.receive(index, "gameFinished").await?;
            let notice = h.receive(index, "chat").await?;
            ensure!(
                notice["text"] == "Alice and Bob voted to terminate the game."
                    && notice["read"] == read,
                "Wrong end notice: {notice}"
            );
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn only_the_owner_changes_the_leader_before_the_replay() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Watcher"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Takeover", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        for live in [false, true] {
            if live {
                h.start(0, id).await?;
            }
            for (actor, target) in [(1, 1), (2, 1)] {
                let data = json!({"tableId":id,"userId":h.users[target].user});
                ensure!(
                    h.send(actor, "tableSetOwner", data).await.is_err(),
                    "A non-owner changed the leader (live: {live})"
                );
            }
            ensure!(h.snapshot(id).await?.0.owner.user_id == h.users[0].user);
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn others_cannot_enter_a_solo_replay() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        h.send(0,"replayCreate",json!({"source":{"type":"imported","game":{"playerNames":["Alice","Bob"],"seed":"p2v0s1"}},"visibility":{"type":"solo"}})).await?;
        let id = h.receive_game(0).await?["tableId"].clone();
        ensure!(
            h.send(1, "tableSpectate", json!({"tableId":id})).await.is_err(),
            "Another user entered a solo replay"
        );
        h.send(0, "tableSpectate", json!({"tableId":id})).await?;
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_user_holds_one_solo_replay_and_leads_few_shared_ones() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let result = async {
        let solo = json!({"source":{"type":"imported","game":{"playerNames":["Alice","Bob"],"seed":"p2v0s1"}},"visibility":{"type":"solo"}});
        h.send(0, "replayCreate", solo.clone()).await?;
        let first = h.receive_game(0).await?["tableId"]
            .as_u64()
            .and_then(TableId::new)
            .context("Missing replay identity")?;
        h.send(0, "replayCreate", solo).await?;
        h.receive_game(0).await?;
        tokio::time::timeout(Duration::from_secs(5), async {
            while h.store.get(first).await?.is_some() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            Ok::<(), anyhow::Error>(())
        })
        .await
        .context("The first solo replay stayed open")??;
        for _ in 0..hub::MAX_SHARED_REPLAYS_PER_USER {
            h.replay(0).await?;
        }
        ensure!(
            h.send(0,"replayCreate",json!({"source":{"type":"imported","game":{"playerNames":["Alice","Bob"],"seed":"p2v0s1"}},"visibility":{"type":"shared","joinExisting":false,"spoilerFree":false}})).await.is_err(),
            "A user led too many shared replays"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn abandoned_shared_reviews_expire_without_a_new_visitor() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        for recovered in [false, true] {
            let id = h.store.allocate_table().await?;
            let table = tests::review(id, EndCondition::TerminatedByPlayer)?;
            let revision = h.store.save_at(&table, 0).await?;
            let (hub, mut notifications) = mpsc::channel(32);
            let capacity = Arc::new(Semaphore::new(1));
            let saved = h.store.saved_at(table.id, revision).await?;
            let mut actor = TableActor::new(
                table,
                saved,
                h.store.clone(),
                hub,
                capacity.try_acquire_owned()?,
                crate::server_info::test_info(),
            );
            if !recovered {
                actor.initialize(h.users[0].clone(), vec![]).await?;
                h.users[0].cancel.cancel();
            }
            actor
                .cleanup(Instant::now().checked_sub(Duration::from_secs(61)).unwrap())
                .await?;
            ensure!(
                !actor.retired,
                "Empty review did not receive a reconnect grace period"
            );
            let (_sender, receiver) = mpsc::channel(4);
            Box::pin(tokio::time::timeout(
                Duration::from_secs(2),
                actor.run(receiver, None),
            ))
            .await
            .context("Abandoned review did not expire on its own timer")?;
            ensure!(
                h.state.get(id).await?.is_none(),
                "An expired review remained saved"
            );
            let mut retired = false;
            while let Ok(event) = notifications.try_recv() {
                retired |= matches!(event, HubCommand::Retire(retired_id) if retired_id == id);
            }
            ensure!(retired, "Expired review was not removed from the lobby");
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_disconnected_replay_leader_keeps_the_lead_for_a_grace_period() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        let alice = UserId::new(1).unwrap();
        ensure!(actor.table.owner.user_id == alice);
        for user in &h.users {
            actor
                .reattend(user.clone(), &BTreeSet::new(), true, None)
                .await?;
        }
        h.users[0].cancel.cancel();
        let now = Instant::now();
        actor.cleanup(now).await?;
        ensure!(
            actor.table.owner.user_id == alice,
            "The lead passed on as soon as the leader disconnected"
        );
        actor.cleanup(now + LEADER_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.owner.user_id == UserId::new(2).unwrap(),
            "The lead did not pass on after the grace period"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_new_replay_leader_gets_a_grace_period_of_their_own() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        for user in &h.users {
            actor
                .reattend(user.clone(), &BTreeSet::new(), true, None)
                .await?;
        }
        // The leader disconnects, and Bob takes the lead before the grace period ends.
        h.users[0].cancel.cancel();
        let now = Instant::now();
        actor.cleanup(now).await?;
        let bob = UserId::new(2).unwrap();
        actor.leader(h.users[1].clone(), bob).await?;
        ensure!(actor.table.owner.user_id == bob);
        // Bob disconnects later, so his grace period ends later than the first leader's.
        h.users[1].cancel.cancel();
        let later = now + LEADER_RECONNECT_GRACE / 2;
        actor.cleanup(later).await?;
        actor.cleanup(now + LEADER_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.owner.user_id == bob,
            "The lead passed on at the end of the first leader's grace period"
        );
        actor.cleanup(later + LEADER_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.owner.user_id == UserId::new(3).unwrap(),
            "The lead did not pass on after the grace period"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_replay_leader_after_a_leave_gets_a_grace_period_of_their_own() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        for user in &h.users {
            actor
                .reattend(user.clone(), &BTreeSet::new(), true, None)
                .await?;
        }
        // The leader disconnects, and then leaves the replay from a new connection.
        h.users[0].cancel.cancel();
        let now = Instant::now();
        actor.cleanup(now).await?;
        let (alice, _outgoing) = test_session(1, "Alice", 2);
        actor.leave(alice, false).await?;
        // The lead passes to Bob or to Cathy.
        let leader = actor.table.owner.user_id;
        let (leader_session, other_session) = if h.users[1].user == leader {
            (&h.users[1], &h.users[2])
        } else {
            (&h.users[2], &h.users[1])
        };
        ensure!(leader_session.user == leader);
        // The new leader disconnects later, so their grace period ends later than the first
        // leader's.
        leader_session.cancel.cancel();
        let later = now + LEADER_RECONNECT_GRACE / 2;
        actor.cleanup(later).await?;
        actor.cleanup(now + LEADER_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.owner.user_id == leader,
            "The lead passed on at the end of the first leader's grace period"
        );
        actor.cleanup(later + LEADER_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.owner.user_id == other_session.user,
            "The lead did not pass on after the grace period"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn rejoining_a_shared_review_cancels_its_empty_room_deadline() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let mut table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        let idle_remaining = IDLE_TIMEOUT_MS / 2;
        table.game_mut().unwrap().idle_remaining = idle_remaining;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        actor
            .cleanup(Instant::now().checked_sub(Duration::from_secs(61)).unwrap())
            .await?;
        actor
            .reattend(h.users[1].clone(), &BTreeSet::new(), true, None)
            .await?;
        actor.tick().await?;
        ensure!(!actor.retired, "Rejoining a review immediately closed it");
        // Only the replay's own activity, such as the leader moving a turn, keeps it open longer.
        ensure!(
            actor.table.game().unwrap().idle_remaining <= idle_remaining,
            "Rejoining a review restarted its idle timer"
        );
        h.users[1].cancel.cancel();
        let now = Instant::now();
        actor.cleanup(now).await?;
        ensure!(
            !actor.retired,
            "A later disconnect reused the old cleanup deadline"
        );
        actor.cleanup(now + REPLAY_RECONNECT_GRACE).await?;
        ensure!(actor.retired, "Disconnected review did not expire");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn shared_review_chat_refreshes_idle_and_inactive_reviews_expire() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = Box::pin(async {
        let id = h.store.allocate_table().await?;
        let table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        actor.initialize(h.users[0].clone(), vec![]).await?;
        for text in ["We are still discussing this game.", "/random 1"] {
            let mut next = actor.candidate();
            next.game_mut().unwrap().idle_remaining = 1000;
            actor.persist(next).await?;
            actor.anchor = Instant::now()
                .checked_sub(Duration::from_millis(900))
                .unwrap();
            actor.chat(h.users[0].clone(), text).await?;
            let (saved, _) = h.snapshot(id).await?;
            ensure!(
                saved.game().unwrap().idle_remaining == IDLE_TIMEOUT_MS,
                "Accepted user chat did not renew the shared review"
            );
            actor.anchor -= Duration::from_secs(2);
            actor.tick().await?;
            ensure!(!actor.retired, "Active discussion was closed");
        }
        let mut next = actor.candidate();
        next.game_mut().unwrap().idle_remaining = 1000;
        actor.persist(next).await?;
        actor.anchor = Instant::now()
            .checked_sub(Duration::from_millis(900))
            .unwrap();
        actor.anchor -= Duration::from_secs(2);
        actor.tick().await?;
        ensure!(
            actor.retired && h.state.get(id).await?.is_none(),
            "Inactive review did not expire automatically"
        );
        Ok(())
    })
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_solo_replay_stays_open_while_its_viewer_is_active() -> Result<()> {
    let Some(h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = Box::pin(async {
        let id = h.store.allocate_table().await?;
        let mut table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        table.visible = false;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        actor.initialize(h.users[0].clone(), vec![]).await?;
        let mut next = actor.candidate();
        next.game_mut().unwrap().idle_remaining = 1000;
        actor.persist(next).await?;
        // The client reports that the viewer does something, which restarts the idle timer.
        actor
            .replay_command(h.users[0].clone(), crate::routing::PhaseRequest::IdleReset)
            .await?;
        actor.anchor -= Duration::from_secs(2);
        actor.tick().await?;
        ensure!(
            !actor.retired,
            "A solo replay closed while its viewer was active"
        );
        // Without a report for the whole idle time, the replay closes.
        let mut next = actor.candidate();
        next.game_mut().unwrap().idle_remaining = 1000;
        actor.persist(next).await?;
        actor.anchor -= Duration::from_secs(2);
        actor.tick().await?;
        ensure!(
            actor.retired,
            "A solo replay stayed open while its viewer was idle"
        );
        Ok(())
    })
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_split_of_players_who_returned_to_the_lobby_lists_the_new_table() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Lobby", json!({})).await?;
        for index in [1, 2] {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.send(1, "tableUnattend", json!({"tableId":id})).await?;
        h.barrier(1).await?;
        h.frames(1);
        h.send(0, "chat", json!({"tableId":id,"text":"/split Bob"}))
            .await?;
        h.barrier(1).await?;
        let listed = h.frames(1).into_iter().any(|(name, table)| {
            name == "table"
                && table["settings"]["name"] == "Lobby (split)"
                && table["playerNames"] == json!(["Bob"])
        });
        ensure!(listed, "Bob was not told about the table he was split to");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_typing_player_who_leaves_stops_typing() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Typing", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.send(1, "chatTyping", json!({"tableId":id})).await?;
        ensure!(h.receive(0, "chatTyping").await?["typing"] == true);
        h.send(1, "tableLeave", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        let stopped = h.frames(0).into_iter().any(|(name, typing)| {
            name == "chatTyping" && typing["username"] == "Bob" && typing["typing"] == false
        });
        ensure!(stopped, "Bob left the table and is still shown as typing");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_typing_player_who_sends_a_public_command_stops_typing() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Typing", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.send(1, "chatTyping", json!({"tableId":id})).await?;
        ensure!(h.receive(0, "chatTyping").await?["typing"] == true);
        // A client takes the author of a message off its list of typing users. The server must do
        // the same, or it does not announce the next time that the author types.
        h.send(1, "chat", json!({"tableId":id,"text":"/random 1 6"}))
            .await?;
        h.send(1, "chatTyping", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        let typing_again = h
            .frames(0)
            .into_iter()
            .rfind(|(name, typing)| name == "chatTyping" && typing["username"] == "Bob")
            .is_some_and(|(_, typing)| typing["typing"] == true);
        ensure!(typing_again, "Bob types again and is not shown as typing");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_typing_spectator_who_joins_stops_typing() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Typing", json!({})).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.send(1, "chatTyping", json!({"tableId":id})).await?;
        ensure!(h.receive(0, "chatTyping").await?["typing"] == true);
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        let stopped = h.frames(0).into_iter().any(|(name, typing)| {
            name == "chatTyping" && typing["username"] == "Bob" && typing["typing"] == false
        });
        ensure!(stopped, "Bob joined the table and is still shown as typing");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_player_who_reconnects_to_a_pregame_sees_who_types() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Typing", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.send(0, "chatTyping", json!({"tableId":id})).await?;
        ensure!(h.receive(1, "chatTyping").await?["typing"] == true);
        h.replace(1).await?;
        h.send(1, "tableReattend", json!({"tableId":id})).await?;
        let typing = h.frames(1).into_iter().any(|(name, typing)| {
            name == "chatTyping" && typing["username"] == "Alice" && typing["typing"] == true
        });
        ensure!(typing, "Bob reconnected and was not told that Alice types");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn shared_review_hypothetical_actions_refresh_idle() -> Result<()> {
    let Some(h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let table = tests::review(id, EndCondition::TerminatedByPlayer)?;
        let revision = h.store.save_at(&table, 0).await?;
        let (hub, _notifications) = mpsc::channel(32);
        let capacity = Arc::new(Semaphore::new(1));
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        actor.initialize(h.users[0].clone(), vec![]).await?;
        let action = json!({"type":"turn","turn":1,"currentPlayerIndex":1});
        for request in [
            json!({"tableId":id,"action":{"type":"hypothetical","control":{"type":"start"}}}),
            json!({"tableId":id,"action":{"type":"hypothetical","control":{"type":"events","events":[action]}}}),
            json!({"tableId":id,"action":{"type":"hypothetical","control":{"type":"back"}}}),
        ] {
            let mut next = actor.candidate();
            next.game_mut().unwrap().idle_remaining = 1000;
            actor.persist(next).await?;
            actor.anchor = Instant::now()
                .checked_sub(Duration::from_millis(900))
                .unwrap();
            let message = client_message("replayAction", &request)?;
            let ClientRequest::ReplayAction(action) = &message else {
                bail!("The request is not a replay action");
            };
            actor
                .replay_command(
                    h.users[0].clone(),
                    crate::routing::PhaseRequest::ReplayAction(action),
                )
                .await?;
            let (saved, _) = h.snapshot(id).await?;
            ensure!(
                saved.game().unwrap().idle_remaining == IDLE_TIMEOUT_MS,
                "A hypothetical action did not renew the shared review"
            );
            actor.anchor -= Duration::from_secs(2);
            actor.tick().await?;
            ensure!(!actor.retired, "An active hypothetical was closed");
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_new_leader_shows_the_newest_move_of_the_hypothetical() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.replay(0).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.receive_game(1).await?;
        let control = |control: Value| {
            json!({"tableId":id,"action":{"type":"hypothetical","control":control}})
        };
        let event = json!({"type":"turn","turn":1,"currentPlayerIndex":1});
        for request in [
            json!({"type":"start"}),
            json!({"type":"events","events":[event]}),
            json!({"type":"show","position":0}),
        ] {
            h.send(0, "replayAction", control(request)).await?;
        }
        let position = |snapshot: &TableSnapshot| match &snapshot.phase {
            Phase::Replay { replay, .. } => replay.hypothetical_position,
            _ => None,
        };
        ensure!(
            position(&h.snapshot(id).await?.0).is_some(),
            "The leader did not show an earlier move"
        );
        h.send(
            0,
            "tableSetOwner",
            json!({"tableId":id,"userId":h.users[1].user}),
        )
        .await?;
        ensure!(
            position(&h.snapshot(id).await?.0).is_none(),
            "The new leader shows a move where they cannot make moves"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn hypothetical_controls_after_the_end_do_not_reach_spectators() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.replay(0).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.receive_game(1).await?;
        let control = |control: Value| {
            json!({"tableId":id,"action":{"type":"hypothetical","control":control}})
        };
        h.send(0, "replayAction", control(json!({"type":"start"})))
            .await?;
        h.send(0, "replayAction", control(json!({"type":"end"})))
            .await?;
        // The leader clicked these before the end reached them.
        h.send(0, "replayAction", control(json!({"type":"back"})))
            .await?;
        h.send(
            0,
            "replayAction",
            control(json!({"type":"showDrawnCards","show":true})),
        )
        .await?;
        let event = json!({"type":"turn","turn":1,"currentPlayerIndex":1});
        ensure!(
            h.send(
                0,
                "replayAction",
                control(json!({"type":"events","events":[event]})),
            )
            .await
            .is_err(),
            "Events were accepted without a hypothetical"
        );
        h.send(
            0,
            "replayAction",
            json!({"tableId":id,"action":{"type":"turn","turn":1}}),
        )
        .await?;

        let mut actions = vec![];
        loop {
            let action = h.receive(1, "replayAction").await?["action"].clone();
            if action["type"] == "turn" {
                break;
            }
            actions.push(action["control"]["type"].clone());
        }
        ensure!(
            actions == [json!("start"), json!("end")],
            "The spectator received: {actions:?}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn shared_replay_spectators_return_to_the_same_replay_after_a_restart() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.replay(0).await?;
        for index in [1, 2] {
            h.send(index, "tableSpectate", json!({"tableId":id}))
                .await?;
        }
        h.restart().await?;
        for index in 0..3 {
            let welcome = h.receive(index, "welcome").await?;
            ensure!(
                welcome["spectatingAtTables"] == json!([{"tableId":id}]),
                "A spectator was not sent back to the restored replay: {welcome}"
            );
            // The client spectates the table it was told about.
            h.send(index, "tableSpectate", json!({"tableId":id}))
                .await?;
            ensure!(
                h.receive_game(index).await?["tableId"] == json!(id),
                "A spectator did not rejoin the restored replay"
            );
        }
        let replays = h
            .store
            .load()
            .await?
            .into_iter()
            .filter(|(table, _)| matches!(table.phase, Phase::Replay { .. }))
            .count();
        ensure!(
            replays == 1,
            "The restart duplicated the replay ({replays} replays)"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn shared_replay_links_join_an_existing_replay_of_the_same_game() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol", "Dave"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let game: i32 = sqlx::query_scalar!("INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
             seed,score,num_turns,end_condition,ending_seat,datetime_started,datetime_finished)
             VALUES('Linked game',2,0,NULL,NULL,'p2v0s1',0,1,5,0,NOW(),NOW())
             RETURNING id")
        .fetch_one(&h.store.primary)
        .await?;
        sqlx::query!("INSERT INTO game_participants(game_id,user_id,seat)
             VALUES($1,1,0),($1,2,1)", game)
        .execute(&h.store.primary)
        .await?;
        let request = |visibility: Value| json!({"source":{"type":"saved","gameId":game},"visibility":visibility});
        let shared = |join_existing: bool| json!({"type":"shared","joinExisting":join_existing,"spoilerFree":false});
        let open = async |h: &mut Harness, index: usize, request: Value| -> Result<Value> {
            h.send(index, "replayCreate", request).await?;
            Ok(h.receive_game(index).await?["tableId"].clone())
        };

        let existing = open(&mut h, 0, request(shared(true))).await?;
        let listed = h.receive(2, "table").await?;
        ensure!(
            listed["phase"]["gameId"] == game,
            "The lobby listing of a shared replay did not name its game: {listed}"
        );
        ensure!(
            open(&mut h, 1, request(shared(true))).await? == existing,
            "A link did not join the existing shared replay"
        );
        let newer = open(&mut h, 2, request(shared(false))).await?;
        ensure!(
            newer != existing,
            "Creating a shared replay from the lobby joined an existing one"
        );
        // A refresh follows the link in the address bar, which must return to the user's own replay.
        ensure!(
            open(&mut h, 2, request(shared(true))).await? == newer,
            "A link moved a spectator to another shared replay of the same game"
        );
        ensure!(
            open(&mut h, 2, request(json!({"type":"solo"}))).await? != existing,
            "A solo replay joined a shared one"
        );
        // A link skips a replay that a block keeps the user out of.
        h.change_block(3, "blockAdd", "Alice").await?;
        ensure!(
            open(&mut h, 3, request(shared(true))).await? == newer,
            "A link did not skip a replay whose leader the user blocked"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn spoiler_free_reviews_are_shared_replays_that_tell_everyone() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        h.send(
            0,
            "replayCreate",
            json!({"visibility":{"type":"shared","joinExisting":false,"spoilerFree":true},
                "source":{"type":"imported","game":{"playerNames":["Alice","Bob"],"seed":"p2v0s1"}}}),
        )
        .await?;
        let id = h.receive_game(0).await?["tableId"].clone();
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        let init = h.request(1, "gameInitLoad", json!({"tableId":id})).await?;
        ensure!(
            init["mode"]["type"] == "sharedReplay"
                && init["mode"]["spoilerFree"] == true,
            "A spectator joined a spoiler-free review without being told: {init}"
        );
        // Bob has the name of a player, but he did not play this game at this table.
        ensure!(
            init["mode"]["canPlayAgain"] == false,
            "A replay of an imported game offered a restart: {init}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn shared_replays_of_older_games_start_when_their_table_is_created() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        h.send(
            0,
            "replayCreate",
            json!({"visibility":{"type":"shared","joinExisting":false,"spoilerFree":false},"source":{"type":"imported","game":{
                "playerNames":["Alice","Bob"],"seed":"p2v0s1",
                "actions":[{"type":"gameOver","endCondition":"terminatedByPlayer","playerIndex":0}]}}}),
        )
        .await?;
        let id = h.receive_game(0).await?["tableId"].clone();
        h.stop_hub().await?;
        let (mut table, revision) = h
            .snapshot(TableId::new(id.as_u64().context("Missing replay identity")?).unwrap())
            .await?;
        let created = table.created;
        let game = table.game_mut().context("Missing replay game")?;
        game.started = created - time::Duration::days(2);
        game.finished = Some(created - time::Duration::days(1));
        h.store.save_at(&table, revision).await?;
        h.tasks = TaskTracker::new();
        h.hub = Hub::start(
            h.store.clone(),
            h.tasks.clone(),
            crate::server_info::test_info(),
            crate::integrations::IntegrationSlot::default(),
        )
        .await?;
        for index in 0..h.users.len() {
            h.replace(index).await?;
        }
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        let init = h.request(1, "gameInitLoad", json!({"tableId":id})).await?;
        ensure!(
            init["mode"]["replayStartedAt"]
                    == hanabi_protocol::Timestamp::from(created).as_str(),
            "The shared replay did not start when its table was created: {init}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

/// The server notices in a table's chat.
fn notices(table: &TableSnapshot) -> Vec<String> {
    table
        .chat
        .iter()
        .filter(|c| c.user.is_none())
        .map(|c| c.message.message.text.clone())
        .collect()
}

#[tokio::test]
async fn a_split_of_every_player_moves_them_and_retires_the_lobby() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Everyone", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.send(0, "chat", json!({"tableId":id,"text":"/split Alice Bob"}))
            .await?;
        h.barrier(0).await?;
        let tables = h.store.load().await?;
        ensure!(
            tables.iter().all(|(table, _)| table.id != id),
            "The emptied lobby was not retired"
        );
        let split = tables
            .iter()
            .map(|(table, _)| table)
            .find(|table| table.name == "Everyone (split)")
            .context("Missing the split table")?;
        let names = split
            .players()
            .iter()
            .map(|p| p.name.as_str())
            .collect::<Vec<_>>();
        ensure!(names == ["Alice", "Bob"], "Wrong split players: {names:?}");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn pregame_changes_announce_new_owners_and_splits() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol", "Dave"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Notices", json!({})).await?;
        let chat = |msg: &str| json!({"tableId":id,"text":msg});
        for index in [1, 2] {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.send(3, "tableJoin", json!({"tableId":id})).await?;
        h.send(0, "tableLeave", json!({"tableId":id})).await?;
        h.send(1, "chat", chat("/kick Dave")).await?;
        ensure!(
            h.send(3, "tableSpectate", json!({"tableId":id}))
                .await
                .is_err(),
            "A kicked player spectated the pregame"
        );
        h.send(1, "chat", chat("/split Bob")).await?;
        let source = notices(&h.snapshot(id).await?.0);
        ensure!(
            source
                == [
                    "Alice created the table.",
                    "Bob joined the game.",
                    "Carol joined the game.",
                    "Dave joined the game.",
                    "Alice left the game.",
                    "Bob is the new table owner.",
                    "Successfully kicked \"Dave\" from the game.",
                    "Bob split Bob into a new lobby.",
                    "Carol is the new table owner.",
                ],
            "Unexpected notices: {source:#?}"
        );
        let split = h
            .store
            .load()
            .await?
            .into_iter()
            .map(|(table, _)| table)
            .find(|table| table.name == "Notices (split)")
            .context("Missing the split table")?;
        ensure!(
            notices(&split) == ["This lobby was split from: Notices"],
            "Unexpected split notices: {:#?}",
            notices(&split)
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn pausing_a_game_is_announced_in_its_chat() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h
            .create(
                0,
                "Pause",
                json!({"options":{"timeControl":{"baseSeconds":120,"perTurnSeconds":20}}}),
            )
            .await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
        }
        h.send(1, "pause", json!({"tableId":id,"paused":true}))
            .await?;
        // A paused game takes no actions, even from the active player.
        let (table, _) = h.snapshot(id).await?;
        let game = &table.game().context("Missing game")?.game;
        let active = game.active_player_index;
        let index = h
            .users
            .iter()
            .position(|user| table.players()[active].is(user.user))
            .context("Missing active player")?;
        let card = game.players[active].hand[0];
        let error = h
            .send(
                index,
                "playerAction",
                json!({"tableId":id,"action":{"type":"play","order":card}}),
            )
            .await
            .err()
            .context("A paused game took an action")?;
        ensure!(
            error.to_string().contains("paused"),
            "Unexpected error: {error}"
        );
        h.send(0, "pause", json!({"tableId":id,"paused":false}))
            .await?;
        let (table, _) = h.snapshot(id).await?;
        let notices = notices(&table);
        ensure!(
            notices.ends_with(&[
                "Bob paused the game.".into(),
                "Alice unpaused the game.".into()
            ]),
            "Unexpected notices: {notices:#?}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_pause_notice_is_read_after_its_save_drops_old_chat() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h
            .create(
                0,
                "Pause",
                json!({"options":{"timeControl":{"baseSeconds":120,"perTurnSeconds":20}}}),
            )
            .await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;

        // Fill the chat to what a table keeps, so that the pause notice drops the oldest messages.
        h.stop_hub().await?;
        let (mut table, revision) = h.snapshot(id).await?;
        let filler = chat::server_chat(id, "Filler");
        let archived = (0..)
            .map(|n| crate::model::TableChat {
                id: Some(i32::MAX - n),
                user: None,
                message: filler.clone(),
            })
            .take(chat::MAX_KEPT_CHAT_MESSAGES - table.chat.len());
        table.chat.extend(archived);
        h.store.save_at(&table, revision).await?;
        h.start_hub().await?;
        for index in 0..2 {
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
            h.send(index, "chatRead", json!({"tableId":id})).await?;
        }

        h.send(1, "pause", json!({"tableId":id,"paused":true}))
            .await?;
        ensure!(h.snapshot(id).await?.0.chat.len() == chat::TRIMMED_CHAT_MESSAGES);
        for index in 0..2 {
            h.barrier(index).await?;
            h.frames(index);
            h.send(index, "gameStateLoad", json!({"tableId":id}))
                .await?;
            let history = h.receive(index, "chatList").await?;
            ensure!(
                history["table"]["numUnread"] == 0,
                "The pause notice is unread: {}",
                history["table"]
            );
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_pause_notice_says_that_it_is_read_to_a_user_who_had_read_the_chat() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h
            .create(
                0,
                "Pause",
                json!({"options":{"timeControl":{"baseSeconds":120,"perTurnSeconds":20}}}),
            )
            .await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
        }
        // Alice reads the chat. Bob does not.
        h.send(0, "chat", json!({"tableId":id,"text":"Hello"}))
            .await?;
        h.send(0, "chatRead", json!({"tableId":id})).await?;
        for index in 0..2 {
            h.barrier(index).await?;
            h.frames(index);
        }

        h.send(1, "pause", json!({"tableId":id,"paused":true}))
            .await?;
        let read = h.receive(0, "chat").await?;
        ensure!(
            read["text"] == "Bob paused the game." && read["read"] == true,
            "Alice had read the chat: {read}"
        );
        let unread = h.receive(1, "chat").await?;
        ensure!(
            unread["text"] == "Bob paused the game." && unread.get("read").is_none(),
            "Bob had unread chat: {unread}"
        );
        // The flag agrees with the server's unread counts.
        for (index, read) in [(0, true), (1, false)] {
            h.send(index, "gameStateLoad", json!({"tableId":id}))
                .await?;
            let history = h.receive(index, "chatList").await?;
            ensure!(
                (history["table"]["numUnread"] == 0) == read,
                "Unexpected unread count for user {index}: {}",
                history["table"]
            );
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_queued_pause_waits_for_the_turn_or_pauses_at_once_on_it() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h
            .create(
                0,
                "Pause queue",
                json!({"options":{"timeControl":{"baseSeconds":120,"perTurnSeconds":20}}}),
            )
            .await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
        }
        let (table, _) = h.snapshot(id).await?;
        let game = &table.game().context("Missing game")?.game;
        let active = game.active_player_index;
        let seat_of = |index: usize| {
            table
                .players()
                .iter()
                .position(|player| player.is(h.users[index].user))
        };
        let waiting = (0..2)
            .find(|&index| seat_of(index) != Some(active))
            .context("Missing waiting player")?;
        let waiting_seat = seat_of(waiting).context("Missing seat")?;
        let acting = 1 - waiting;

        h.send(waiting, "pauseQueue", json!({"tableId":id,"queued":true}))
            .await?;
        let (table, _) = h.snapshot(id).await?;
        let state = table.game().context("Missing game")?;
        ensure!(
            state.queued_pauses[waiting_seat] && !state.paused(),
            "Queueing a pause off turn paused the game or did not queue"
        );
        h.send(waiting, "pauseQueue", json!({"tableId":id,"queued":false}))
            .await?;
        let (table, _) = h.snapshot(id).await?;
        let state = table.game().context("Missing game")?;
        ensure!(
            !state.queued_pauses[waiting_seat],
            "Withdrawing a queued pause left it queued"
        );

        h.send(acting, "pauseQueue", json!({"tableId":id,"queued":true}))
            .await?;
        let (table, _) = h.snapshot(id).await?;
        ensure!(
            table.game().context("Missing game")?.paused(),
            "Queueing a pause on the player's own turn did not pause the game"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn lowering_max_players_after_a_restart_keeps_the_owner() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Smaller", json!({})).await?;
        for index in 1..3 {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.start(0, id).await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.send(0, "tableRestart", json!({"tableId":id,"startNow":false}))
            .await?;
        let (table, _) = h.snapshot(id).await?;
        ensure!(
            table.players()[0].name == "Alice",
            "The restart leader does not sit first: {:?}",
            table.players().iter().map(|p| &p.name).collect::<Vec<_>>()
        );
        let removed = table.players()[2].name.clone();
        h.barrier(0).await?;
        h.frames(0);
        h.send(
            0,
            "tableUpdate",
            json!({
                "tableId":id,"settings":{"name":"Smaller","maxPlayers":2}
            }),
        )
        .await?;
        h.barrier(0).await?;
        let (table, _) = h.snapshot(id).await?;
        ensure!(
            table.owner.user_id == h.users[0].user
                && table.players().len() == 2
                && table.players()[0].name == "Alice",
            "Lowering Max Players removed the owner"
        );
        let frames = h.frames(0);
        let left = format!("{removed} left the game.");
        ensure!(
            chat_messages(&frames)
                .iter()
                .any(|m| m["text"] == left.as_str()),
            "The table was not told that {removed} left"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn players_who_return_to_the_lobby_keep_their_seat_while_connected() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let mut table = tests::pregame(id);
        if let Phase::Pregame { players, .. } = &mut table.phase {
            players.push(Player {
                id: Some(h.users[1].user),
                name: h.users[1].name.clone(),
                bot: false,
                stats: crate::stats::zero_stats(),
            });
        }
        let revision = h.store.save_at(&table, 0).await?;
        let capacity = Arc::new(Semaphore::new(1));
        let (hub, _notifications) = mpsc::channel(64);
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        for user in &h.users[..2] {
            actor.initialize(user.clone(), vec![]).await?;
        }
        actor.leave(h.users[1].clone(), false).await?;
        let now = Instant::now();
        actor.cleanup(now).await?;
        actor.cleanup(now + PREGAME_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.players().len() == 2,
            "A connected player who returned to the lobby lost their seat"
        );
        h.users[1].cancel.cancel();
        let later = now + PREGAME_RECONNECT_GRACE;
        actor.cleanup(later).await?;
        actor.cleanup(later + PREGAME_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.players().len() == 1,
            "A player who disconnected from the lobby kept their seat"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    outcome?;
    cleanup
}

#[tokio::test]
async fn players_in_the_lobby_keep_their_seat_after_a_reconnect() -> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let mut table = tests::pregame(id);
        if let Phase::Pregame { players, .. } = &mut table.phase {
            players.push(Player {
                id: Some(h.users[1].user),
                name: h.users[1].name.clone(),
                bot: false,
                stats: crate::stats::zero_stats(),
            });
        }
        let revision = h.store.save_at(&table, 0).await?;
        let capacity = Arc::new(Semaphore::new(1));
        let (hub, _notifications) = mpsc::channel(64);
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        for user in &h.users[..2] {
            actor.initialize(user.clone(), vec![]).await?;
        }
        actor.leave(h.users[1].clone(), false).await?;
        // Bob's connection drops, and a new one replaces it. The client stays in the lobby.
        h.users[1].supersede();
        let old = &h.users[1];
        let (session, _outgoing) = test_session(old.user.get(), &old.name, old.generation + 1);
        actor.keep_lobby_seat(session);
        let now = Instant::now();
        actor.cleanup(now).await?;
        actor.cleanup(now + PREGAME_RECONNECT_GRACE).await?;
        ensure!(
            actor.table.players().len() == 2,
            "A player who reconnected in the lobby lost their seat"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    outcome?;
    cleanup
}

#[tokio::test]
async fn trying_to_join_a_full_table_tells_its_players_once() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let outcome = async {
        h.send(
            0,
            "tableCreate",
            json!({"settings":{"name":"Full table","maxPlayers":2}}),
        )
        .await?;
        let id = h.receive(0, "tableJoined").await?["tableId"].clone();
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.receive(0, "chat").await?; // "Bob joined the game."
        for _ in 0..2 {
            let error = h
                .send(2, "tableJoin", json!({"tableId":id}))
                .await
                .err()
                .context("Carol joined a full table")?;
            ensure!(
                error.to_string().contains("This table is full."),
                "Unexpected error: {error}"
            );
        }
        let chat = h.receive(0, "chat").await?;
        ensure!(
            chat["text"] == "Carol tried to join, but the table is full.",
            "Unexpected chat: {chat}"
        );
        let (table, _) = h
            .snapshot(TableId::new(id.as_u64().context("Missing table ID")?).unwrap())
            .await?;
        let notices = table
            .chat
            .iter()
            .filter(|c| c.message.message.text.contains("tried to join"))
            .count();
        ensure!(notices == 1, "The table was told {notices} times");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_table_needs_a_deck_that_deals_to_two_players() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = async {
        // One suit with a single copy of each rank has 5 cards, but 2 players hold at least 8.
        let tiny = json!({"variantRecipe":"r_1crit_2crit_3crit_4crit"});
        let error = h
            .send(
                0,
                "tableCreate",
                json!({"settings":{"name":"Tiny","options":tiny}}),
            )
            .await
            .err()
            .context("A table was created with a deck too small to deal")?;
        ensure!(
            matches!(
                error.downcast_ref::<CommandError>(),
                Some(CommandError::Rejected { .. })
            ) && error
                .to_string()
                .ends_with("\nThe deck has 5 cards, too few to deal to 2 players."),
            "Unexpected error: {error:#}"
        );
        let id = h.create(0, "Normal", json!({})).await?;
        let error = h
            .send(
                0,
                "tableUpdate",
                json!({"tableId":id,"settings":{"name":"Normal","options":tiny}}),
            )
            .await
            .err()
            .context("A table changed to a deck too small to deal")?;
        ensure!(
            matches!(
                error.downcast_ref::<CommandError>(),
                Some(CommandError::Rejected { .. })
            ) && error
                .to_string()
                .ends_with("\nThe deck has 5 cards, too few to deal to 2 players."),
            "Unexpected error: {error:#}"
        );
        // The server does not create a variant for a table that it rejects.
        ensure!(
            hanabi_engine::find_variant_by_recipe("r_1crit_2crit_3crit_4crit")?.is_none(),
            "The rejected variant was created"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn starting_with_too_many_players_for_the_deck_says_why() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let outcome = async {
        // Two suits with one 1 and one 2 each have 14 cards: enough for 2 players, not for 3.
        let id = h
            .create(
                0,
                "Small",
                json!({"options":{"variantRecipe":"r-y_1crit_2crit"}}),
            )
            .await?;
        for index in 1..3 {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        let error = h
            .start(0, id)
            .await
            .err()
            .context("A game started with a deck too small to deal")?;
        ensure!(
            matches!(
                error.downcast_ref::<CommandError>(),
                Some(CommandError::Rejected { .. })
            ) && error.to_string() == "This variant has 14 cards, too few for 3 players.",
            "Unexpected error: {error:#}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn joining_a_table_with_a_password_checks_the_password() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        h.send(
            0,
            "tableCreate",
            json!({"settings":{"name":"Private"},"password":"secret"}),
        )
        .await?;
        let id = h.receive(0, "tableJoined").await?["tableId"].clone();
        let error = h
            .send(1, "tableJoin", json!({"tableId":id,"password":"wrong"}))
            .await
            .err()
            .context("Bob joined with the wrong password")?;
        ensure!(
            error.to_string().contains("Incorrect table password"),
            "Unexpected error: {error}"
        );
        h.send(1, "tableJoin", json!({"tableId":id,"password":"secret"}))
            .await?;
        let (table, _) = h
            .snapshot(TableId::new(id.as_u64().context("Missing table ID")?).unwrap())
            .await?;
        ensure!(
            table.seated_users().collect::<Vec<_>>()
                == [UserId::new(1).unwrap(), UserId::new(2).unwrap()],
            "Bob did not join with the right password"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn blocked_players_cannot_join_or_spectate_each_others_tables() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let refused =
            async |h: &Harness, index: usize, command: &str, id: TableId| -> Result<String> {
                match h.send(index, command, json!({"tableId":id})).await {
                    Ok(()) => bail!("{command} was allowed"),
                    Err(error) => Ok(error.to_string()),
                }
            };
        // Alice blocks Bob: Bob can neither join nor spectate Alice's table.
        h.change_block(0, "blockAdd", "Bob").await?;
        let id = h.create(0, "Blocking", json!({})).await?;
        ensure!(refused(&h, 1, "tableJoin", id).await? == "You cannot join this table.");
        ensure!(refused(&h, 1, "tableSpectate", id).await? == "You cannot spectate this table.");
        h.send(2, "tableJoin", json!({"tableId":id})).await?;

        // Carol blocks Alice after sitting down; she can still return to her own seat.
        h.change_block(2, "blockAdd", "Alice").await?;
        h.send(2, "tableReattend", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        ensure!(refused(&h, 1, "tableSpectate", id).await? == "You cannot spectate this table.");

        // The block applies whoever made it: Alice cannot join a replay that Bob leads.
        let replay = h.replay(1).await?;
        ensure!(refused(&h, 0, "tableSpectate", replay).await? == "You cannot join this replay.");

        // Unblocking takes effect for both sessions right away.
        h.change_block(0, "blockRemove", "Bob").await?;
        h.send(0, "tableSpectate", json!({"tableId":replay}))
            .await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn spectators_return_to_their_tables_after_reconnecting() -> Result<()> {
    let Some(mut h) =
        Harness::new(&["Alice", "Bob", "Carol", "Dave", "Erin", "Frank", "Grace"]).await?
    else {
        return Ok(());
    };
    let outcome = async {
        let game = h.create(0, "Spectated game", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":game})).await?;
        h.start(0, game).await?;
        h.send(2, "tableSpectate", json!({"tableId":game,"shadowingPlayerIndex":1}))
            .await?;
        let replay = h.replay(3).await?;
        h.send(4, "tableSpectate", json!({"tableId":replay})).await?;
        let pregame = h.create(5, "Spectated pregame", json!({})).await?;
        h.send(6, "tableSpectate", json!({"tableId":replay})).await?;
        h.send(6, "tableSpectate", json!({"tableId":pregame})).await?;

        // Carol shadows seat 1 of the ongoing game; Erin watches Dave's shared replay; Grace
        // watches Frank's pregame, and is still listed at the replay that she watched before.
        for restarted in [false, true] {
            if restarted {
                h.restart().await?;
            } else {
                for index in [2, 4, 6] {
                    h.replace(index).await?;
                }
            }
            for (index, table, spectating, stage) in [
                (
                    2,
                    game,
                    json!([{"tableId":game,"shadowingPlayerIndex":1}]),
                    "playing",
                ),
                (4, replay, json!([{"tableId":replay}]), "replay"),
                (
                    6,
                    pregame,
                    json!([{"tableId":pregame},{"tableId":replay}]),
                    "pregame",
                ),
            ] {
                let welcome = h.receive(index, "welcome").await?;
                ensure!(
                    welcome["spectatingAtTables"] == spectating,
                    "A spectator was not sent back to their table (restarted: {restarted}): {welcome}"
                );
                // The client spectates the newest table it was told about.
                h.send(index, "tableSpectate", spectating[0].clone()).await?;
                let rejoined = h.receive(index, "tableJoined").await?;
                ensure!(
                    rejoined == json!({"tableId":table,"stage":stage}),
                    "A spectator did not rejoin their table (restarted: {restarted}): {rejoined}"
                );
            }
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_spectator_who_left_while_offline_can_tell_the_server_after_reconnecting() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Left while offline", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;

        // Carol's connection drops, and she leaves the table before it comes back. The new
        // connection does not attend the table.
        h.replace(2).await?;
        let welcome = h.receive(2, "welcome").await?;
        ensure!(
            welcome["spectatingAtTables"] == json!([{"tableId":id}]),
            "The spectator was not listed at the table: {welcome}"
        );
        h.send(2, "tableUnattend", json!({"tableId":id})).await?;

        h.replace(2).await?;
        let welcome = h.receive(2, "welcome").await?;
        ensure!(
            welcome["spectatingAtTables"] == json!([]),
            "The spectator who left is sent back to the table: {welcome}"
        );
        // A player who is not at the table still cannot unattend it.
        h.replace(1).await?;
        let error = h
            .send(1, "tableUnattend", json!({"tableId":id}))
            .await
            .err()
            .context("A player who is away left the table")?;
        ensure!(error.to_string().contains("not attending"), "{error}");
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_table_that_retires_during_a_drain_says_so_in_its_handle() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.replay(0).await?;
        // A graceful stop takes the handles of the tables, and then asks each table to drain.
        let handle = request(&h.hub, HubCommand::Quiesce)
            .await?
            .pop()
            .context("Missing table handle")?;
        ensure!(
            !handle.retired.load(std::sync::atomic::Ordering::Acquire),
            "An open table is marked as retired"
        );
        // Between the two, the replay closes, here because its last viewer leaves.
        let leave = client_message("tableUnattend", &json!({"tableId":id}))?;
        let (reply, replied) = oneshot::channel();
        let left = TableCommand::Client {
            session: h.users[0].clone(),
            blocks: Blocks::default(),
            command: Command::Client(Box::new(leave)),
            reply,
        };
        ensure!(
            handle.sender.send(left).await.is_ok(),
            "The table is closed"
        );
        replied.await??;
        handle.sender.closed().await;
        ensure!(
            handle.retired.load(std::sync::atomic::Ordering::Acquire),
            "A table that retired looks like a table that crashed"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn default_table_names_keep_the_creator_and_remain_editable() -> Result<()> {
    let names = ["Alice", "Ren\u{e9}"];
    let Some(mut h) = Harness::new(&names).await? else {
        return Ok(());
    };
    let outcome = async {
        for (index, name) in names.iter().enumerate() {
            let expected = format!("{name}'s table");
            let id = h.create(index, &expected, json!({})).await?;
            ensure!(
                h.snapshot(id).await?.0.name == expected,
                "Incorrect default table name"
            );
            h.send(
                index,
                "tableUpdate",
                json!({"tableId": id, "settings": {"name": expected}}),
            )
            .await?;
            ensure!(
                h.snapshot(id).await?.0.name == expected,
                "Editing changed the table name"
            );
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn expired_pregame_owner_is_removed_but_remaining_players_and_live_games_survive()
-> Result<()> {
    let Some(h) = Harness::new(&["Alice", "Bob", "Carol", "Observer"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.store.allocate_table().await?;
        let mut table = tests::pregame(id);
        if let Phase::Pregame { players, .. } = &mut table.phase {
            for user in &h.users[1..3] {
                players.push(Player {
                    id: Some(user.user),
                    name: user.name.clone(),
                    bot: false,
                    stats: crate::stats::zero_stats(),
                });
            }
        }
        let revision = h.store.save_at(&table, 0).await?;
        let capacity = Arc::new(Semaphore::new(1));
        let (hub, mut notifications) = mpsc::channel(64);
        let saved = h.store.saved_at(table.id, revision).await?;
        let mut actor = TableActor::new(
            table,
            saved,
            h.store.clone(),
            hub,
            capacity.try_acquire_owned()?,
            crate::server_info::test_info(),
        );
        for user in &h.users[..3] {
            actor.initialize(user.clone(), vec![]).await?;
        }
        actor
            .reattend(
                h.users[3].clone(),
                &BTreeSet::new(),
                true,
                PlayerIndex::new(1),
            )
            .await?;
        while notifications.try_recv().is_ok() {}
        h.users[0].cancel.cancel();
        let now = Instant::now();
        actor.cleanup(now).await?;
        actor.cleanup(now + PREGAME_RECONNECT_GRACE).await?;
        let (restored, _) = h.snapshot(id).await?;
        ensure!(
            restored.seated_users().collect::<Vec<_>>()
                == vec![UserId::new(2).unwrap(), UserId::new(3).unwrap()],
            "Disconnected owner kept a pregame seat"
        );
        ensure!(
            restored.owner.user_id == UserId::new(2).unwrap(),
            "Ownership did not pass to a remaining player"
        );
        ensure!(
            restored.shadows.get(&UserId::new(4).unwrap()) == Some(&PlayerIndex::new(0)),
            "Departure changed the spectator's shadow target"
        );
        let mut published_owner = false;
        while let Ok(notification) = notifications.try_recv() {
            if let HubCommand::Effects(effects) = notification {
                for (session, message) in effects.messages {
                    ensure!(
                        !crate::transport::is_event(&message, "connections"),
                        "A pregame sent which players loaded the game: {message}"
                    );
                    if session.user == UserId::new(2).unwrap()
                        && let Some((name, game)) = crate::transport::event(&message)
                        && name == "pregame"
                    {
                        published_owner |= game["owner"]["userId"] == 2
                            && game["players"].as_array().is_some_and(|p| p.len() == 2);
                    }
                }
            }
        }
        ensure!(
            published_owner,
            "Remaining clients did not receive the updated pregame"
        );
        actor.start(h.users[1].clone()).await?;
        for user in &h.users {
            user.cancel.cancel();
        }
        actor.cleanup(now + PREGAME_RECONNECT_GRACE * 3).await?;
        let (ongoing, _) = h.snapshot(id).await?;
        ensure!(
            !actor.retired && matches!(ongoing.phase, Phase::Live { .. }),
            "Disconnect cleanup deleted an ongoing game"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn remade_tables_publish_fresh_statistics_for_every_player() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Observer"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Fresh restart statistics", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        for index in 0..3 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        let mut lock = h.store.primary.begin().await?;
        crate::store::advisory_lock(&mut lock, crate::store::LockSpace::VariantStats, 0).await?;
        let score = loop {
            let (table, _) = h.snapshot(id).await?;
            let snapshot = table.game().context("Missing game")?;
            let game = &snapshot.game;
            if game.end.is_some() {
                ensure!(game.score > 0, "Expected an improved personal best");
                break game.score;
            }
            ensure!(game.turn < 150, "Game did not reach its final round");
            let active = game.active_player_index;
            let hand = &game.players[active].hand;
            let playable = hand.iter().find(|&&order| {
                let card = &game.deck[order];
                card.rank
                    == game.stacks[card.suit_index]
                        .map_or(hanabi_protocol::MIN_RANK, |rank| rank + 1)
            });
            let action = if let Some(order) = playable {
                json!({"tableId":id,"action":{"type":"play","order":order}})
            } else if game.clue_tokens == 8 {
                let target = 1 - active;
                let card = &game.deck[game.players[target].hand[0]];
                json!({"tableId":id,"action":{"type":"clue","receiverIndex":target,"clue":{"type":"rank","rank":card.rank}}})
            } else {
                json!({"tableId":id,"action":{"type":"discard","order":hand[0]}})
            };
            let actor = usize::try_from(snapshot.players[active].user()?.get())? - 1;
            h.send(actor, "playerAction", action).await?;
            for index in 0..3 {
                h.frames(index);
            }
        };
        for index in 0..3 {
            h.barrier(index).await?;
            h.frames(index);
        }
        let mut pending = h
            .begin(0, "tableRestart", json!({"tableId":id,"startNow":false}))
            .await?;
        ensure!(
            tokio::time::timeout(Duration::from_millis(50), &mut pending)
                .await
                .is_err(),
            "Remake finished while statistics were blocked"
        );
        // Release the delayed completion refresh only after the remake is requested.
        lock.rollback().await?;
        pending.await??;
        let mut remade = None;
        for index in 0..3 {
            let frame = h.receive(index, "pregame").await?;
            remade = TableId::new(frame["tableId"].as_u64().context("Missing remade table")?);
            let players = frame["players"].as_array().context("Missing players")?;
            ensure!(players.len() == 2, "Spectator became a player");
            for player in players {
                ensure!(
                    player["stats"]["numGames"] == 1
                        && player["stats"]["variant"]["numGames"] == 1
                        && player["stats"]["variant"]["bestScores"][0]["score"] == score,
                    "Remade table published stale player statistics: {player}"
                );
            }
        }
        let (saved, _) = h.snapshot(remade.context("Missing remade table")?).await?;
        for player in saved.players() {
            ensure!(
                player.stats.variant.best_scores.first().map(|best| best.score)
                    == hanabi_protocol::Score::new(score),
                "Fresh statistics were not persisted"
            );
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn chat_read_positions_survive_game_start_notice_reconnect_and_remake() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Read history", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.send(1, "chatRead", json!({"tableId":id})).await?;
        let bob_read = h.snapshot(id).await?.0.chat.len();
        h.send(0, "chat", json!({"tableId":id,"text":"One unread message"}))
            .await?;
        h.send(0, "chatRead", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.barrier(index).await?;
            h.frames(index);
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
            h.send(index, "gameStateLoad", json!({"tableId":id}))
                .await?;
            let history = h.receive(index, "chatList").await?;
            ensure!(
                history["messages"]
                    .as_array()
                    .and_then(|messages| messages.last())
                    .is_some_and(|last| last["text"] == "Alice started the game."),
                "The game start was not in the chat: {history}"
            );
            // The start notice is read for Alice, who had read all of the chat, but not for Bob.
            ensure!(
                history["table"]["numUnread"] == if index == 0 { 0 } else { 2 },
                "Game start reset the chat read position: {history}"
            );
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.send(1, "tableUnattend", json!({"tableId":id})).await?;
        h.replace(1).await?;
        h.send(1, "tableReattend", json!({"tableId":id})).await?;
        h.send(1, "gameStateLoad", json!({"tableId":id})).await?;
        ensure!(
            h.receive(1, "chatList").await?["table"]["numUnread"] == 2,
            "Reconnect reset the chat read position"
        );
        h.send(1, "gameLoaded", json!({"tableId":id})).await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        for index in 0..2 {
            h.barrier(index).await?;
            h.frames(index);
        }
        h.send(0, "tableRestart", json!({"tableId":id,"startNow":true}))
            .await?;
        let started = h.receive_game(0).await?;
        let remade = started["tableId"]
            .as_u64()
            .and_then(TableId::new)
            .context("Missing remade table")?;
        // A restart keeps the table, and with a hidden pregame starts the next game at once.
        ensure!(remade == id, "The restart moved to table {remade}");
        // Alice read all of the chat, so both start notices count as read for her.
        for (index, read) in [None, Some(bob_read)].into_iter().enumerate() {
            h.replace(index).await?;
            h.send(index, "tableReattend", json!({"tableId":remade}))
                .await?;
            h.send(index, "gameStateLoad", json!({"tableId":remade}))
                .await?;
            let history = h.receive(index, "chatList").await?;
            let total = history["messages"]
                .as_array()
                .context("Missing history")?
                .len();
            ensure!(
                history["table"]["numUnread"] == read.map_or(0, |read| total - read),
                "Remake reset the chat read position: {history}"
            );
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_server_restart_keeps_chat_read() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Read restart", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.send(
            0,
            "chat",
            json!({"tableId":id,"text":"A message that we read"}),
        )
        .await?;
        h.send(0, "chatRead", json!({"tableId":id})).await?;
        h.restart().await?;
        h.send(0, "tableReattend", json!({"tableId":id})).await?;
        h.send(0, "gameStateLoad", json!({"tableId":id})).await?;
        let history = h.receive(0, "chatList").await?;
        ensure!(
            history["table"]["numUnread"] == 0,
            "The restart made the chat unread: {history}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn replay_spectators_stay_spectators_of_the_restarted_pregame_after_a_server_restart()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Remade spectators", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.send(0, "tableRestart", json!({"tableId":id,"startNow":false}))
            .await?;
        h.receive(2, "pregame").await?;
        h.restart().await?;
        let welcome = h.receive(2, "welcome").await?;
        // Without the table here, the client joins the pregame that its address names.
        ensure!(
            welcome["spectatingAtTables"] == json!([{"tableId":id}]),
            "The spectator was not told that they spectate the pregame: {}",
            welcome["spectatingAtTables"]
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn restart_leaves_out_players_who_are_done_playing() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Done playing", json!({})).await?;
        for index in 1..3 {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.start(0, id).await?;
        for index in 0..3 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        for index in 0..3 {
            h.barrier(index).await?;
            h.frames(index);
        }
        h.send(
            2,
            "tableRestartDecline",
            json!({"tableId":id,"declined":true}),
        )
        .await?;
        let mut declined = Vec::new();
        for index in 0..3 {
            declined.push(h.receive(index, "tableRestartDecliners").await?);
        }
        let init = h.request(2, "gameInitLoad", json!({"tableId":id})).await?;
        let carol = init["playerNames"]
            .as_array()
            .and_then(|names| names.iter().position(|name| name == "Carol"))
            .context("Carol has no seat")?;
        for declined in declined {
            ensure!(declined["restartDecliners"] == json!([carol]), "{declined}");
        }
        h.send(2, "gameStateLoad", json!({"tableId":id})).await?;
        let state = h.receive(2, "gameState").await?;
        ensure!(
            state["phase"]["sharedReplay"]["restartDecliners"] == json!([carol])
                && init["mode"]["canPlayAgain"] == true,
            "{init} {state}"
        );
        ensure!(
            h.send(0, "tableRestart", json!({"tableId":id,"startNow":true}))
                .await
                .is_err(),
            "Restarted the game without a player who is done playing"
        );
        h.send(0, "tableRestart", json!({"tableId":id,"startNow":false}))
            .await?;
        let remade = h.receive(0, "pregame").await?;
        let mut players = remade["players"]
            .as_array()
            .context("Missing players")?
            .iter()
            .filter_map(|p| p["username"].as_str())
            .collect::<Vec<_>>();
        players.sort_unstable();
        ensure!(players == ["Alice", "Bob"], "{remade}");
        // Everyone stays at the table and moves from the replay to its next pregame. They do not
        // leave the table first, so that their clients do not show the lobby in between. Carol
        // watches it as a spectator.
        for index in 1..3 {
            let frames = h.frames(index);
            ensure!(
                !frames.iter().any(|(command, _)| command == "tableLeft")
                    && frames.iter().any(|(command, data)| command == "tableJoined"
                        && data == &json!({"tableId":id,"stage":"pregame"})),
                "Did not move from the replay to the pregame: {frames:?}"
            );
            if index == 2 {
                ensure!(
                    frames.iter().any(|(command, data)| command == "spectators"
                        && data["spectators"][0]["username"] == "Carol"),
                    "Carol is not spectating"
                );
            }
        }
        let table = h.snapshot(id).await?.0;
        ensure!(
            matches!(table.phase, Phase::Pregame { .. }) && table.name == "Done playing (#2)",
            "The table did not become the next game's pregame"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn pregame_announces_spectators() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Spectator notices", json!({})).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        let history = h.receive(1, "chatList").await?;
        ensure!(history["messages"][1]["text"] == "Bob joined the game (as a spectator).");
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        // A reconnect does not announce the spectator again.
        h.replace(1).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.send(1, "tableUnattend", json!({"tableId":id})).await?;
        let notices = chat_messages(&h.frames(0))
            .into_iter()
            .map(|m| m["text"].clone())
            .collect::<Vec<_>>();
        ensure!(
            notices
                == [
                    "Bob joined the game (as a spectator).",
                    "Bob left the game (as a spectator).",
                ],
            "{notices:?}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn spectator_notices_count_toward_the_chat_limit() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Spectator flood", json!({})).await?;
        let before = h.snapshot(id).await?.0.chat.len();
        // Each visit posts two notices. The visits past the limit still happen, without notices.
        for _ in 0..TABLE_CHAT_LIMIT {
            h.send(1, "tableSpectate", json!({"tableId":id})).await?;
            h.send(1, "tableUnattend", json!({"tableId":id})).await?;
            // A full outgoing queue would close the connections.
            h.frames(0);
            h.frames(1);
        }
        ensure!(h.snapshot(id).await?.0.chat.len() == before + TABLE_CHAT_LIMIT);
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn player_and_option_notices_count_toward_the_chat_limit() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Player flood", json!({})).await?;
        let before = h.snapshot(id).await?.0.chat.len();
        // Each visit posts two notices. The visits past the limit still happen, without notices.
        for _ in 0..TABLE_CHAT_LIMIT {
            h.send(1, "tableJoin", json!({"tableId":id})).await?;
            h.send(1, "tableLeave", json!({"tableId":id})).await?;
            // A full outgoing queue would close the connections.
            h.frames(0);
            h.frames(1);
        }
        ensure!(h.snapshot(id).await?.0.chat.len() == before + TABLE_CHAT_LIMIT);
        let before = h.snapshot(id).await?.0.chat.len();
        for i in 0..=TABLE_CHAT_LIMIT {
            let name = if i % 2 == 0 { "Name A" } else { "Name B" };
            h.send(
                0,
                "tableUpdate",
                json!({"tableId":id,"settings":{"name":name}}),
            )
            .await?;
            h.frames(0);
            h.frames(1);
        }
        let (table, _) = h.snapshot(id).await?;
        ensure!(table.chat.len() == before + TABLE_CHAT_LIMIT);
        ensure!(table.name == "Name A");
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn spectators_can_join_after_leaving_a_pregame_they_returned_to_the_lobby_from() -> Result<()>
{
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let old = h.create(1, "Old", json!({})).await?;
        h.send(1, "tableUnattend", json!({"tableId":old})).await?;
        let new = h.create(0, "New", json!({})).await?;
        h.send(1, "tableSpectate", json!({"tableId":new})).await?;
        // The "Join Game" button leaves the other table first.
        h.send(1, "tableLeave", json!({"tableId":old})).await?;
        h.send(1, "tableJoin", json!({"tableId":new})).await?;
        let (table, _) = h.snapshot(new).await?;
        ensure!(
            table
                .players()
                .iter()
                .map(|p| p.name.as_str())
                .collect::<Vec<_>>()
                == ["Alice", "Bob"],
            "Bob did not join the new table"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn pregame_history_survives_join_return_and_actor_recovery() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Outsider"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Chat recovery", json!({})).await?;
        h.send(0, "tableUnattend", json!({"tableId":id})).await?;
        h.send(0, "tableReattend", json!({"tableId":id})).await?;
        let history = h.receive(0, "chatList").await?;
        ensure!(history["messages"][0]["text"] == "Alice created the table.");
        ensure!(history["messages"][0]["kind"]["author"]["type"] == "server");
        ensure!(
            history["table"]["numUnread"] == 0,
            "The creator has unread chat: {history}"
        );
        h.send(0, "chat", json!({"tableId":id,"text":"Before Bob joined"}))
            .await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        let history = h.receive(1, "chatList").await?;
        ensure!(history["messages"][1]["text"] == "Before Bob joined");
        ensure!(history["messages"][2]["text"] == "Bob joined the game.");
        ensure!(history["messages"][2]["kind"]["author"]["type"] == "server");
        ensure!(
            chat_messages(&h.frames(0))
                .iter()
                .any(|m| m["text"] == "Bob joined the game.")
        );
        h.send(1, "chat", json!({"tableId":id,"text":"Bob's message"}))
            .await?;
        h.send(1, "tableUnattend", json!({"tableId":id})).await?;
        h.frames(1);
        h.send(0, "chat", json!({"tableId":id,"text":"While Bob was away"}))
            .await?;
        h.send(1, "tableReattend", json!({"tableId":id})).await?;
        let history = h.receive(1, "chatList").await?;
        ensure!(history["messages"].as_array().unwrap().len() == 5);
        ensure!(history["messages"][4]["text"] == "While Bob was away");
        h.send(1, "tableLeave", json!({"tableId":id})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        let history = h.receive(1, "chatList").await?;
        ensure!(history["messages"][5]["text"] == "Bob left the game.");
        ensure!(history["messages"][6]["text"] == "Bob joined the game.");
        ensure!(
            h.frames(2)
                .iter()
                .all(|(name, _)| name != "chat" && name != "chatList"),
            "Table chat leaked to an outsider"
        );
        let snapshot = h.snapshot(id).await?.0;
        ensure!(snapshot.chat.len() == 7 && snapshot.chat.iter().all(|chat| chat.id.is_some()));
        let count: i64 = sqlx::query_scalar!(
            "SELECT count(*) AS \"v!\" FROM table_chat WHERE table_id=$1",
            i32::try_from(id.get())?
        )
        .fetch_one(&h.store.primary)
        .await?;
        ensure!(count == 7, "Pregame messages were not archived");
        h.restart().await?;
        h.send(0, "tableReattend", json!({"tableId":id})).await?;
        let restored = h.receive(0, "chatList").await?;
        ensure!(
            restored["messages"] == history["messages"],
            "Recovery changed pregame history"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

/// The chat messages that the second player sees after they send this message.
async fn chat_reply(h: &mut Harness, id: TableId, text: &str) -> Result<Vec<Value>> {
    h.barrier(0).await?;
    h.frames(1);
    h.send(1, "chat", json!({"tableId":id,"text":text})).await?;
    h.barrier(0).await?;
    Ok(chat_messages(&h.frames(1)))
}

fn chat_messages(frames: &[(String, Value)]) -> Vec<Value> {
    frames
        .iter()
        .filter(|(name, _)| name == "chat")
        .map(|(_, data)| data.clone())
        .collect()
}

#[tokio::test]
async fn pregame_leader_moves_to_first_seat_without_reordering_live_players() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Leader seating", json!({})).await?;
        for index in 1..3 {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.barrier(0).await?;
        for index in 0..3 {
            h.frames(index);
        }
        h.send(0, "tableSetOwner", json!({"tableId":id,"userId":3}))
            .await?;
        for index in 0..3 {
            let game = h.receive(index, "pregame").await?;
            ensure!(game["owner"]["userId"] == 3);
            let players = game["players"].as_array().context("Missing players")?;
            for (seat, name) in ["Carol", "Bob", "Alice"].iter().enumerate() {
                ensure!(
                    players[seat]["username"] == *name,
                    "Leader transfer did not swap the new leader into the first seat"
                );
            }
        }
        let expected = vec![
            UserId::new(3).unwrap(),
            UserId::new(2).unwrap(),
            UserId::new(1).unwrap(),
        ];
        ensure!(
            h.snapshot(id).await?.0.seated_users().collect::<Vec<_>>() == expected,
            "Leader seating was not persisted"
        );
        h.start(2, id).await?;
        let live_players = h.snapshot(id).await?.0.seated_users().collect::<Vec<_>>();
        h.send(2, "tableSetOwner", json!({"tableId":id,"userId":1}))
            .await?;
        let table = h.snapshot(id).await?.0;
        ensure!(table.owner.user_id == UserId::new(1).unwrap());
        ensure!(
            table.seated_users().collect::<Vec<_>>() == live_players,
            "Changing a live game's leader changed the seats"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_replay_keeps_its_leader_while_they_return_after_a_restart() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.replay(0).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        // After a restart, the table has no one at it until its viewers return.
        h.restart().await?;
        h.send(1, "tableReattend", json!({"tableId":id})).await?;
        h.request(1, "gameInitLoad", json!({"tableId":id})).await?;
        h.send(1, "gameStateLoad", json!({"tableId":id})).await?;
        let state = h.receive(1, "gameState").await?;
        ensure!(
            state["phase"]["sharedReplay"]["owner"]["userId"] == 1,
            "The first viewer to return took the lead: {state}"
        );
        ensure!(h.snapshot(id).await?.0.owner.user_id == UserId::new(1).unwrap());
        // Alice returns to a replay that she still leads.
        h.send(0, "tableReattend", json!({"tableId":id})).await?;
        h.request(0, "gameInitLoad", json!({"tableId":id})).await?;
        h.send(0, "gameStateLoad", json!({"tableId":id})).await?;
        let state = h.receive(0, "gameState").await?;
        ensure!(state["phase"]["sharedReplay"]["owner"]["userId"] == 1);
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_replay_leader_who_leaves_tells_the_new_leader() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.replay(0).await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.receive(1, "tableJoined").await?;
        h.send(0, "tableUnattend", json!({"tableId":id})).await?;
        ensure!(
            h.receive(1, "tableOwner").await?["owner"]["userId"] == 2,
            "Bob was not told that he leads the replay"
        );
        ensure!(h.snapshot(id).await?.0.owner.user_id == UserId::new(2).unwrap());
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn finished_game_publishes_replay_leader_candidates_without_reconnecting() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Observer", "Outsider"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Leader candidates", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        for index in 0..3 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.barrier(0).await?;
        for index in 0..4 {
            h.frames(index);
        }
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        for index in 0..3 {
            let (before, roster) = h.receive_after(index, "spectators").await?;
            ensure!(
                !before.iter().any(|name| name == "connections"),
                "A replay has no players to wait for"
            );
            let names = roster["spectators"]
                .as_array()
                .context("Missing roster")?
                .iter()
                .map(|p| p["username"].as_str().unwrap())
                .collect::<BTreeSet<_>>();
            ensure!(
                names == BTreeSet::from(["Alice", "Bob", "Observer"]),
                "Finished-game players were missing from replay leader candidates"
            );
            // The client stops the clocks when the game finishes, so no clock follows.
            let (before, _) = h.receive_after(index, "gameFinished").await?;
            ensure!(
                !before.iter().any(|name| name == "clock"),
                "The finish sent a clock"
            );
        }
        ensure!(
            h.frames(3).iter().all(|(name, _)| name != "spectators"),
            "Replay roster was sent to a non-attendee"
        );
        h.send(0, "tableSetOwner", json!({"tableId":id,"userId":2}))
            .await?;
        ensure!(h.receive(0, "tableOwner").await?["owner"]["userId"] == 2);
        ensure!(h.snapshot(id).await?.0.owner.user_id == UserId::new(2).unwrap());
        h.send(2, "tableUnattend", json!({"tableId":id})).await?;
        let roster = h.receive(0, "spectators").await?;
        ensure!(roster["spectators"].as_array().unwrap().len() == 2);
        ensure!(
            roster["spectators"]
                .as_array()
                .unwrap()
                .iter()
                .all(|p| p["username"] != "Observer"),
            "Departed attendee remained a leader candidate"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_game_with_a_bot_sets_no_best_score() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bot-Ann"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "With a bot", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..2 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.barrier(0).await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.receive_after(0, "gameFinished").await?;
        let (table, _) = h.snapshot(id).await?;
        let snapshot = table.game().context("Missing game")?;
        // The refresh after the game runs in the background, so the test runs it again.
        crate::stats::refresh(&h.store.primary, snapshot).await?;
        let game = snapshot.game_id.context("Missing game ID")?.get();
        let has_bot = sqlx::query_scalar!("SELECT has_bot FROM games WHERE id=$1", game)
            .fetch_one(&h.store.primary)
            .await?;
        ensure!(has_bot, "The saved game does not record its bot");
        let best = sqlx::query_scalar!("SELECT best_score FROM user_stats")
            .fetch_all(&h.store.primary)
            .await?;
        ensure!(
            best.is_empty(),
            "A game with a bot set a best score: {best:?}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn a_shared_replay_state_carries_the_leaders_latest_changes() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.replay(0).await?;
        h.send(
            0,
            "replayAction",
            json!({"tableId":id,"action":{"type":"efficiency","modifier":3}}),
        )
        .await?;
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        let init = h.request(1, "gameInitLoad", json!({"tableId":id})).await?;
        ensure!(
            init["mode"].get("efficiencyModifier").is_none(),
            "The reply to gameInitLoad carried a shared replay's changing state: {init}"
        );
        h.send(1, "gameStateLoad", json!({"tableId":id})).await?;
        let state = h.receive(1, "gameState").await?;
        ensure!(
            state["phase"]["sharedReplay"]["efficiencyModifier"] == 3,
            "The game state did not carry the leader's change: {state}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn replay_loading_reports_no_connections_and_never_starts_a_game_clock() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.replay(0).await?;
        let initial = h.snapshot(id).await?.0;
        h.barrier(0).await?;
        h.frames(0);
        h.send(0, "gameLoaded", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        ensure!(
            h.frames(0)
                .iter()
                .all(|(command, _)| command != "clock" && command != "connections")
        );
        tokio::time::sleep(Duration::from_millis(25)).await;
        h.send(
            0,
            "replayAction",
            json!({"tableId":id,"action":{"type":"turn","turn":0}}),
        )
        .await?;
        let snapshot = h.snapshot(id).await?.0;
        let replay = snapshot.game().unwrap();
        let before = initial.game().unwrap();
        ensure!(!replay.timer_started);
        ensure!(
            replay.clocks == before.clocks
                && replay.turn_elapsed == before.turn_elapsed
                && replay.duration == before.duration,
            "Replay navigation advanced game clocks"
        );
        h.send(1, "tableSpectate", json!({"tableId":id})).await?;
        h.send(1, "gameStateLoad", json!({"tableId":id})).await?;
        let state = h.receive(1, "gameState").await?;
        ensure!(state.get("connections").is_none() && state.get("clock").is_none());
        h.send(1, "gameLoaded", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        for index in 0..2 {
            let frames = h.frames(index);
            ensure!(
                frames
                    .iter()
                    .all(|(command, _)| command != "clock" && command != "connections"),
                "Loading another replay viewer sent a live clock or connections"
            );
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

/// Browsers send whole numbers such as `0.0` as `0`, as `JSON.stringify` does.
#[expect(
    clippy::cast_possible_truncation,
    reason = "only whole floats are converted"
)]
fn browser_json(value: Value) -> Value {
    match value {
        Value::Number(n) if n.as_f64().is_some_and(|f| f % 1.0 == 0.0) && !n.is_i64() => {
            json!(n.as_f64().unwrap() as i64)
        }
        Value::Array(items) => Value::Array(items.into_iter().map(browser_json).collect()),
        Value::Object(map) => {
            Value::Object(map.into_iter().map(|(k, v)| (k, browser_json(v))).collect())
        }
        other => other,
    }
}

/// The settings of each `tableSettingsSuggestion` in `frames`.
fn variant_choices(frames: &[(String, Value)]) -> Vec<Value> {
    frames
        .iter()
        .filter(|(name, _)| name == "variantChoices")
        .map(|(_, data)| data.clone())
        .collect()
}
fn suggestions(frames: &[(String, Value)]) -> Vec<Value> {
    frames
        .iter()
        .filter(|(name, _)| name == "tableSettingsSuggestion")
        .map(|(_, data)| data["settings"].clone())
        .collect()
}
/// Gives a player the 2-player max score in every variant of the test's database, except `except`
/// if it is given.
async fn mark_complete(h: &Harness, user: i32, except: Option<&str>) -> Result<()> {
    mark_complete_except(h, user, except.as_slice()).await
}

/// Gives a player the 2-player max score in every variant of the test's database but these.
async fn mark_complete_except(h: &Harness, user: i32, except: &[&str]) -> Result<()> {
    let variants = hanabi_engine::every_variant()
        .into_iter()
        .filter(|v| !except.contains(&v.name.as_str()))
        .collect::<Vec<_>>();
    let ids = variants
        .iter()
        .map(|v| i32::try_from(v.id))
        .collect::<Result<Vec<_>, _>>()?;
    let scores = variants
        .iter()
        .map(|v| i16::try_from(v.max_score))
        .collect::<Result<Vec<_>, _>>()?;
    sqlx::query!(
        "INSERT INTO user_stats(user_id,variant_id,num_players,best_score,best_game_id)
         SELECT $1,v.id,2,v.score,1 FROM UNNEST($2::integer[],$3::smallint[]) AS v(id,score)
         JOIN variants USING (id)
         ON CONFLICT(user_id,variant_id,num_players) DO UPDATE
         SET best_score=excluded.best_score,best_game_id=1",
        user,
        &ids,
        &scores
    )
    .execute(&h.store.primary)
    .await?;
    Ok(())
}

#[tokio::test]
async fn pregame_total_counts_only_normal_games() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let games: Vec<i32> = sqlx::query_scalar!("INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
             seed,score,num_turns,end_condition,datetime_started,datetime_finished)
             SELECT 'Stats fixture',2,CASE WHEN n=2 THEN (SELECT id FROM variants WHERE recipe='r-y-g-b-p-t') ELSE 0 END,NULL,NULL,
             'stats-'||n,CASE WHEN n=1 THEN 25 ELSE 0 END,30,
             CASE n WHEN 3 THEN 2 WHEN 4 THEN 3 WHEN 5 THEN 5 WHEN 6 THEN 4
                    WHEN 7 THEN 6 ELSE 1 END,NOW(),NOW()
             FROM generate_series(1,7) n ORDER BY n RETURNING id")
        .fetch_all(&h.store.primary)
        .await?;
        sqlx::query!("INSERT INTO game_participants(game_id,user_id,seat)
             SELECT id,1,0 FROM unnest($1::integer[]) games(id)", &games)
        .execute(&h.store.primary)
        .await?;
        let mut tx = h.store.primary.begin().await?;
        crate::database::recount_users(&mut tx, &[1]).await?;
        tx.commit().await?;
        let id = h.create(0, "Count parity", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        let snapshot = h.snapshot(id).await?.0;
        let players = snapshot.players();
        ensure!(
            players.iter().find(|player| player.is(UserId::new(1).unwrap())).context("Missing Alice")?.stats.num_games == hanabi_protocol::Count::new(2).unwrap(),
            "Pregame total must count normal games across variants, including zero-score normal finishes"
        );
        ensure!(
            players.iter().find(|player| player.is(UserId::new(2).unwrap())).context("Missing Bob")?.stats.num_games == hanabi_protocol::Count::new(0).unwrap(),
            "Another player's history must not affect the total"
        );
        ensure!(
            crate::database::game_count(&h.store.primary, UserId::new(1).unwrap()).await? == 7,
            "Welcome/history totals must count every game, however it ended"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    outcome?;
    cleanup
}

#[tokio::test]
async fn tables_refuse_unknown_slash_commands_and_bots_read_other_commands() -> Result<()> {
    let Some(mut h) = Harness::new(&["Bot", "Alice", "Outsider"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Bot table", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        for running in [false, true] {
            if running {
                h.start(0, id).await?;
                ensure!(matches!(h.snapshot(id).await?.0.phase, Phase::Live { .. }));
            }
            for index in 0..3 {
                h.frames(index);
            }
            let before = h.snapshot(id).await?.0.chat.len();
            // Only the sender sees an unknown slash command, with the reason.
            h.send(1, "chat", json!({"tableId":id,"text":"/setall 11"}))
                .await?;
            h.barrier(0).await?;
            ensure!(
                chat_messages(&h.frames(0)).is_empty(),
                "Another player received an unknown command"
            );
            let messages = chat_messages(&h.frames(1));
            ensure!(
                messages.len() == 1
                    && messages[0]["kind"]["type"] == "private"
                    && messages[0]["text"]
                        == "The chat command of \"/setall\" is not valid. Use \"/commands\" to get a list of available commands.",
                "Sender did not get the refusal: {messages:?}"
            );
            ensure!(
                h.snapshot(id).await?.0.chat.len() == before,
                "An unknown command was persisted"
            );
            // Bots read commands that start with another character.
            for text in ["!setall 11", "!custom-bot <level>"] {
                h.send(1, "chat", json!({"tableId":id,"text":text})).await?;
                let messages = chat_messages(&h.frames(0));
                ensure!(
                    messages.len() == 1
                        && messages[0]["text"] == text
                        && messages[0]["kind"]["author"]
                            == json!({"type":"user","username":"Alice"}),
                    "Bot did not receive the command: {messages:?}"
                );
            }
            ensure!(
                chat_messages(&h.frames(2)).is_empty(),
                "Outsider received chat"
            );
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    outcome?;
    cleanup
}

#[tokio::test]
async fn option_proposals_publish_changed_values_but_keep_apply_button_private() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob<&>", "Carol", "Outsider"]).await? else {
        return Ok(());
    };
    let result =
        async {
            let id = h.create(0, "Original", json!({})).await?;
            for index in 1..3 {
                h.send(index, "tableJoin", json!({"tableId":id})).await?;
            }
            h.barrier(0).await?;
            for index in 0..4 {
                h.frames(index);
            }
            h.send(1, "tableUpdate", json!({
            "tableId":id,"settings":{"name":"Proposal","maxPlayers":2,
            "options":{"variantRecipe":"r-y-g-b-p-t_emptyclues","timeControl":{"baseSeconds":120,"perTurnSeconds":20}}}
        })).await?;
            h.barrier(0).await?;
            for index in 0..3 {
                let frames = h.frames(index);
                let messages = chat_messages(&frames);
                let summary = messages
                    .iter()
                    .find(|m| m["kind"]["type"] == "public")
                    .context("Missing public summary")?;
                let text = summary["text"].as_str().context("Missing summary text")?;
                for expected in [
                    "Bob<&> proposes the following options:",
                    "\nTable Name: Proposal",
                    "\nVariant: Empty Clues (6 Suits)",
                    "\nTimed: 120 / 20",
                    "\nMax Players: 2",
                    "Players above the new limit will be removed.",
                ] {
                    ensure!(
                        text.contains(expected),
                        "Missing proposal detail: {expected}"
                    );
                }
                let suggestions = suggestions(&frames);
                if index == 0 {
                    let suggestion = suggestions
                        .first()
                        .context("Owner is missing the apply button")?;
                    ensure!(
                        suggestion["options"]["variantRecipe"] == "r-y-g-b-p-t_emptyclues"
                            && suggestion["maxPlayers"] == 2
                            && suggestion["name"] == "Proposal"
                    );
                } else {
                    ensure!(suggestions.is_empty(), "Apply button leaked to a non-owner");
                }
            }
            ensure!(chat_messages(&h.frames(3)).is_empty());
            let table = h.snapshot(id).await?.0;
            ensure!(
                table.options.variant_id == hanabi_protocol::DEFAULT_VARIANT_ID.get()
                    && table.name == "Original"
                    && table.max_players == 5
            );
            let message = &table
                .chat
                .last()
                .context("Summary was not persisted")?
                .message;
            ensure!(message.message.text.contains("\nVariant: Empty Clues (6 Suits)"));
            ensure!(matches!(
                message.message.kind,
                hanabi_protocol::ChatKind::Public { .. }
            ));
            let before = table.chat.len();
            let error = h
                .send(
                    1,
                    "tableUpdate",
                    json!({"tableId":id,"settings":{"name":"Original"}}),
                )
                .await
                .expect_err("Unchanged options should be rejected");
            ensure!(error.to_string() == "There are no new options proposed.");
            ensure!(h.snapshot(id).await?.0.chat.len() == before);
            // An owner who changes nothing does not announce a change.
            h.send(
                0,
                "tableUpdate",
                json!({"tableId":id,"settings":{"name":"Original"}}),
            )
            .await?;
            ensure!(h.snapshot(id).await?.0.chat.len() == before);
            // A proposal is written to the chat, so a muted user cannot make one.
            sqlx::query!(
                "INSERT INTO ip_restrictions(ip,restriction,user_id)
                 SELECT $1::text::inet,id,$2 FROM ip_restriction_types WHERE name='mute'
                 ON CONFLICT DO NOTHING",
                h.users[1].ip,
                h.users[1].user.get()
            )
            .execute(&h.store.primary)
            .await?;
            let error = h
                .send(
                    1,
                    "tableUpdate",
                    json!({"tableId":id,"settings":{"name":"Muted"}}),
                )
                .await
                .expect_err("A muted user proposed options");
            ensure!(error.to_string() == MUTED, "Unexpected refusal: {error}");
            ensure!(h.snapshot(id).await?.0.chat.len() == before);
            Ok::<(), anyhow::Error>(())
        }
        .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn table_chat_is_rate_limited_and_drops_its_oldest_messages() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.create(0, "Original", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        let proposal = json!({"tableId":id,"settings":{"name":"Proposal"}});
        // Proposals count like chat messages, as does the notice that Bob joined.
        for _ in 1..TABLE_CHAT_LIMIT {
            h.send(1, "tableUpdate", proposal.clone()).await?;
        }
        let refused = h
            .send(1, "tableUpdate", proposal.clone())
            .await
            .expect_err("A proposal past the chat limit was accepted");
        ensure!(refused.to_string().contains("too quickly"), "{refused:#}");

        // Fill the chat to what a table keeps. Restarting also resets the rate limit.
        h.stop_hub().await?;
        let (mut table, revision) = h.snapshot(id).await?;
        let filler = chat::server_chat(id, "Filler");
        // IDs from the top do not collide with the messages that `table_chat` holds.
        let archived = (0..)
            .map(|n| crate::model::TableChat {
                id: Some(i32::MAX - n),
                user: None,
                message: filler.clone(),
            })
            .take(chat::MAX_KEPT_CHAT_MESSAGES - table.chat.len());
        table.chat.extend(archived);
        let oldest = table.chat[0].id;
        h.store.save_at(&table, revision).await?;
        h.start_hub().await?;
        for index in 0..2 {
            h.send(index, "tableReattend", json!({"tableId":id}))
                .await?;
        }

        // A message past the limit drops the oldest messages, which `table_chat` holds.
        h.send(1, "chat", json!({"tableId":id,"text":"Hello"}))
            .await?;
        let table = h.snapshot(id).await?.0;
        ensure!(table.chat.len() == chat::TRIMMED_CHAT_MESSAGES);
        ensure!(table.chat.iter().all(|chat| chat.id != oldest));
        ensure!(
            table
                .chat
                .last()
                .map(|chat| chat.message.message.text.as_str())
                == Some("Hello")
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    let cleanup = h.close().await;
    result?;
    cleanup
}

#[tokio::test]
async fn findvariant_offers_variants_and_a_pick_suggests_one_to_the_owner() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        mark_complete(&h, 2, Some("Rainbow")).await?;
        let id = h
            .create(
                0,
                "Team discovery",
                json!({"options":{"timeControl":{"baseSeconds":120,"perTurnSeconds":20}}}),
            )
            .await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        // The search answers only the player who asked, with no message in the chat.
        h.send(1, "chat", json!({"tableId":id,"text":"/findvariant"}))
            .await?;
        h.barrier(0).await?;
        let (alice, bob) = (h.frames(0), h.frames(1));
        ensure!(
            variant_choices(&alice).is_empty()
                && chat_messages(&alice).is_empty()
                && chat_messages(&bob).is_empty(),
            "The search wrote to others: {alice:?}"
        );
        let choices = variant_choices(&bob)
            .into_iter()
            .next()
            .context("No choices")?;
        ensure!(
            choices
                == json!({"tableId":id,"kind":"curated","numPlayers":2,"selects":false,
            "variants":[{"name":"Rainbow","recipe":"r-y-g-b-ra"}]}),
            "Wrong choices: {choices}"
        );
        h.send(
            1,
            "tableVariantPick",
            json!({"tableId":id,"recipe":"r-y-g-b-ra"}),
        )
        .await?;
        h.barrier(0).await?;
        let (alice, bob) = (h.frames(0), h.frames(1));
        let proposal = suggestions(&alice)
            .into_iter()
            .next()
            .context("Owner did not receive proposal")?;
        ensure!(suggestions(&bob).is_empty(), "Non-owner received proposal");
        let chats = chat_messages(&bob);
        ensure!(
            chats
                .iter()
                .map(|v| v["text"].as_str().unwrap_or(""))
                .collect::<Vec<_>>()
                == vec!["Bob suggests the variant: Rainbow"],
            "Wrong suggestion: {chats:?}"
        );
        // Only an offered variant can be picked.
        let refused = h
            .send(
                1,
                "tableVariantPick",
                json!({"tableId":id,"recipe":"r-y-g-b-p"}),
            )
            .await;
        ensure!(
            refused.is_err_and(|e| e.to_string().contains("did not offer")),
            "An unoffered variant was picked"
        );
        let suggestion = browser_json(proposal);
        let options = &suggestion["options"];
        ensure!(
            options["variantRecipe"] == "r-y-g-b-ra"
                && suggestion["name"] == "Team discovery"
                && suggestion["maxPlayers"] == 5
                && options["timeControl"]["baseSeconds"] == 120,
            "Proposal lost table settings"
        );
        h.send(
            0,
            "tableUpdate",
            json!({"tableId":id,"settings":suggestion}),
        )
        .await?;
        let before = h.snapshot(id).await?.1;
        let (alice, bob) = (h.users[0].user, h.users[1].user);
        for data in [
            json!({"tableId":id,"intendedPlayerIds":[alice,alice]}),
            json!({"tableId":id,"intendedPlayerIds":[alice]}),
        ] {
            h.send(0, "tableStart", data).await?;
            ensure!(
                h.snapshot(id).await?.1 == before,
                "Stale start intent mutated the game"
            );
        }
        h.send(
            0,
            "tableStart",
            json!({"tableId":id,"intendedPlayerIds":[bob,alice]}),
        )
        .await?;
        ensure!(
            matches!(h.snapshot(id).await?.0.phase, Phase::Live { .. }),
            "Valid guarded start failed"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_random_findvariant_pick_by_the_owner_sets_the_variant_and_says_it_was_random()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        mark_complete(&h, 2, Some("Rainbow")).await?;
        let id = h.create(0, "Random pick", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.send(0, "chat", json!({"tableId":id,"text":"/fv"})).await?;
        h.barrier(0).await?;
        let choices = variant_choices(&h.frames(0));
        ensure!(choices.len() == 1 && choices[0]["selects"] == true, "{choices:?}");
        h.send(0, "tableVariantPick", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        let chats = chat_messages(&h.frames(1));
        ensure!(
            chats.iter().any(|m| m["text"]
                == "Alice selects the only curated variant that no one here has the 2-player max score in: Rainbow"),
            "{chats:?}"
        );
        ensure!(
            h.snapshot(id).await?.0.options.variant()?.recipe == "r-y-g-b-ra",
            "The variant did not change"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn findvariant_works_only_before_the_game_starts() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        mark_complete(&h, 2, Some("Rainbow")).await?;
        let id = h.create(0, "Find variant", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        // An offer from the pregame cannot be picked once the game starts.
        let (choices, _) = choices_reply(&mut h, id).await?;
        ensure!(choices["kind"] == "curated", "{choices}");
        h.start(0, id).await?;
        let picked = h.send(1, "tableVariantPick", json!({"tableId":id})).await;
        ensure!(
            picked.is_err_and(|e| e.to_string().contains("before the game starts")),
            "A pick during the game was accepted"
        );
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        h.send(1, "chat", json!({"tableId":id,"text":"/fv"}))
            .await?;
        h.barrier(0).await?;
        let frames = h.frames(1);
        let messages = chat_messages(&frames);
        ensure!(
            variant_choices(&frames).is_empty()
                && messages.len() == 1
                && messages[0]["text"] == "You can only find a variant before the game starts."
                && messages[0]["kind"]["recipient"] == "Bob",
            "{messages:?}"
        );
        ensure!(
            chat_messages(&h.frames(0)).is_empty(),
            "Alice saw the reply"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn findvariant_says_when_the_team_has_every_max_score() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        mark_complete_except(&h, 2, &[]).await?;
        let id = h.create(0, "Find variant", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        let messages = chat_reply(&mut h, id, "/findvariant").await?;
        ensure!(
            messages.iter().any(|m| m["text"]
                == "This team has the 2-player max score in every variant. Create a new variant!"),
            "{messages:?}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

/// The variants that `/findvariant` offers to the second player, with their names.
async fn choices_reply(h: &mut Harness, id: TableId) -> Result<(Value, Vec<String>)> {
    h.barrier(0).await?;
    h.frames(1);
    h.send(1, "chat", json!({"tableId":id,"text":"/findvariant"}))
        .await?;
    h.barrier(0).await?;
    let frames = h.frames(1);
    let choices = variant_choices(&frames)
        .into_iter()
        .next()
        .with_context(|| format!("No choices: {frames:?}"))?;
    let names = choices["variants"]
        .as_array()
        .context("No variants")?
        .iter()
        .map(|v| v["name"].as_str().unwrap_or_default().to_owned())
        .collect();
    Ok((choices, names))
}

/// The number of variants that `/findvariant` offers that everyone at a 3-player table needs for
/// an achievement.
async fn achievement_choices(h: &mut Harness, id: TableId) -> Result<usize> {
    let (choices, names) = choices_reply(h, id).await?;
    ensure!(choices["kind"] == "achievement", "{choices}");
    Ok(names.len())
}

#[tokio::test]
async fn findvariant_offers_the_variants_that_everyone_needs_for_an_achievement_once_every_curated_one_is_maxed()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Carol", "Dave"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let pink = hanabi_engine::find_variant_by_recipe("r-y-g-b-pi")?.context("No Pink")?;
        // Alice has the 3-player max score in every variant.
        let variants = hanabi_engine::every_variant();
        sqlx::query!(
            "INSERT INTO user_stats(user_id,variant_id,num_players,best_score,best_game_id)
             SELECT u.id,v.id,3,v.score,1 FROM UNNEST($1::integer[],$2::smallint[]) AS v(id,score)
             JOIN variants USING (id),users u WHERE u.username='Alice'",
            &variants.iter().map(|v| i32::try_from(v.id)).collect::<Result<Vec<_>, _>>()?,
            &variants.iter().map(|v| i16::try_from(v.max_score)).collect::<Result<Vec<_>, _>>()?,
        )
        .execute(&h.store.primary)
        .await?;
        let id = h.create(0, "Achievements", json!({})).await?;
        for index in 1..3 {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        let before = achievement_choices(&mut h, id).await?;
        // Alice and Bob win Pink 10 times with Dave, who is not at the table. Carol still needs
        // Pink, but not everyone at the table does.
        let games: Vec<i32> = sqlx::query_scalar!(
            "INSERT INTO games(name,num_players,variant_id,seed,score,num_turns,end_condition,datetime_started,
               datetime_finished)
             SELECT 'Pink',3,$1,'pink-'||n,$2,30,$3,NOW(),NOW()
             FROM generate_series(1,10) n RETURNING id",
            i32::try_from(pink.id)?,
            i16::try_from(pink.max_score)?,
            crate::archive::end_condition_to_db(EndCondition::Normal),
        )
        .fetch_all(&h.store.primary)
        .await?;
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state or failures directly"
        )]
        sqlx::query(
            "INSERT INTO game_participants(game_id,user_id,seat)
             SELECT g.id,u.id,(row_number() OVER (PARTITION BY g.id ORDER BY u.id))-1
             FROM unnest($1::integer[]) g(id),users u WHERE u.username<>'Carol'",
        )
        .bind(&games)
        .execute(&h.store.primary)
        .await?;
        let after = achievement_choices(&mut h, id).await?;
        ensure!(after + 1 == before, "{before} choices became {after}");
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn findvariant_offers_the_curated_variants_that_the_team_needs() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let curated: Vec<_> = crate::public_http::curated_variant_groups()
            .iter()
            .flat_map(|group| &group.recipes)
            .collect();
        let needed: Vec<_> = hanabi_engine::every_variant()
            .into_iter()
            .filter(|v| curated.contains(&&v.recipe))
            .take(2)
            .map(|v| v.name.as_str())
            .collect();
        ensure!(
            needed.len() == 2,
            "The test needs two curated variants: {needed:?}"
        );
        mark_complete_except(&h, 2, &needed).await?;
        let id = h.create(0, "Find variant", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        let (choices, names) = choices_reply(&mut h, id).await?;
        ensure!(choices["kind"] == "curated" && names == needed, "{choices}");
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn findvariant_offers_the_most_played_needed_variants_once_every_curated_one_is_maxed()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        // Six variants that are not curated have 1 to 6 games with 3 players, and Bob needs each of
        // them. Each player counts each game.
        let curated: Vec<_> = crate::public_http::curated_variant_groups()
            .iter()
            .flat_map(|group| &group.recipes)
            .collect();
        let needed: Vec<_> = hanabi_engine::every_variant()
            .into_iter()
            .filter(|v| !curated.contains(&&v.recipe))
            .take(6)
            .map(|v| v.name.as_str())
            .collect();
        mark_complete_except(&h, 2, &needed).await?;
        for (games, name) in (1..).zip(needed.iter().rev()) {
            sqlx::query!(
                "INSERT INTO user_stats(user_id,variant_id,num_players,num_games) VALUES(1,$1,3,$2)",
                i32::try_from(hanabi_engine::get_variant(name)?.id)?,
                games * 3
            )
            .execute(&h.store.primary)
            .await?;
        }
        let id = h.create(0, "Find variant", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        // The least played of the six is left out. Each shows its number of games.
        let (choices, names) = choices_reply(&mut h, id).await?;
        let games: Vec<_> = choices["variants"]
            .as_array()
            .context("No variants")?
            .iter()
            .map(|v| v["numGames"].clone())
            .collect();
        ensure!(
            choices["kind"] == "popular" && names == needed[..5] && games == [6, 5, 4, 3, 2],
            "{choices} is not {needed:?}"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn findvariant_rechecks_roster_after_lookup_without_blocking_table_commands() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        mark_complete(&h, 2, Some("Rainbow")).await?;
        mark_complete(&h, 3, None).await?;
        let id = h.create(0, "Changing team", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        for index in 0..3 {
            h.frames(index);
        }
        let mut lock = h.store.primary.begin().await?;
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state or failures directly"
        )]
        sqlx::query("LOCK TABLE user_stats IN ACCESS EXCLUSIVE MODE")
            .execute(&mut *lock)
            .await?;
        let finding = h
            .begin(1, "chat", json!({"tableId":id,"text":"/fv"}))
            .await?;
        h.wait_locks(1).await?;
        h.send(0, "tableLeave", json!({"tableId":id})).await?;
        let joining = h.begin(2, "tableJoin", json!({"tableId":id})).await?;
        h.wait_locks(2).await?;
        lock.commit().await?;
        joining.await??;
        finding.await??;
        h.barrier(1).await?;
        let (table, _) = h.snapshot(id).await?;
        ensure!(
            table.seated_users().collect::<Vec<_>>()
                == vec![UserId::new(2).unwrap(), UserId::new(3).unwrap()],
            "Concurrent roster change was blocked"
        );
        for index in 0..3 {
            let frames = h.frames(index);
            let chats = chat_messages(&frames);
            ensure!(
                suggestions(&frames).is_empty()
                    && !chats.iter().any(|v| v["text"]
                        .as_str()
                        .is_some_and(|text| text.contains("Rainbow"))),
                "The search wrote to the table: {chats:?}"
            );
            if index == 1 {
                ensure!(
                        variant_choices(&frames)
                            .iter()
                            .any(|v| v["variants"]
                                == json!([{"name":"Rainbow","recipe":"r-y-g-b-ra"}])),
                        "Lookup did not preserve its captured team"
                    );
            }
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn findvariant_pick_targets_only_the_current_owner_generation() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        mark_complete(&h, 2, Some("Rainbow")).await?;
        let id = h.create(0, "Current owner", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        let mut lock = h.store.primary.begin().await?;
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state or failures directly"
        )]
        sqlx::query("LOCK TABLE user_stats IN ACCESS EXCLUSIVE MODE")
            .execute(&mut *lock)
            .await?;
        let finding = h
            .begin(1, "chat", json!({"tableId":id,"text":"/fv"}))
            .await?;
        h.wait_locks(1).await?;
        let (old, mut old_frames) = h.replace(0).await?;
        h.send(0, "tableReattend", json!({"tableId":id})).await?;
        lock.commit().await?;
        finding.await??;
        h.send(1, "tableVariantPick", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        ensure!(!old.active(), "Owner generation was not fenced");
        ensure!(
            !suggestions(&h.frames(0)).is_empty(),
            "Current owner did not get the button"
        );
        while let Ok(frame) = old_frames.try_recv() {
            ensure!(
                !frame.message.to_text()?.contains("tableSettingsSuggestion"),
                "Old owner received a proposal"
            );
        }
        ensure!(
            suggestions(&h.frames(1)).is_empty(),
            "Requester received owner-only action"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_player_cannot_add_more_than_the_tag_limit_to_a_live_game() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Tag limit", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        for index in 0..hanabi_protocol::MAX_TAGS_PER_PLAYER {
            h.send(
                0,
                "tagAdd",
                json!({"tableId":id,"tag":format!("tag {index}")}),
            )
            .await?;
        }
        ensure!(
            h.send(0, "tagAdd", json!({"tableId":id,"tag":"one too many"}))
                .await
                .is_err(),
            "A player added more tags than the limit"
        );
        h.send(0, "tagAdd", json!({"tableId":id,"tag":"tag 0"}))
            .await
            .context("Adding an existing tag again was refused")?;
        h.send(1, "tagAdd", json!({"tableId":id,"tag":"bob"}))
            .await
            .context("One player's tags limited another player")?;
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_game_with_a_control_character_in_a_tag_can_end() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Tag characters", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        // PostgreSQL refuses a NUL character in text, so the tag must not keep it.
        h.send(0, "tagAdd", json!({"tableId":id,"tag":"a\u{0}b"}))
            .await?;
        h.send(0, "tableTerminate", json!({"tableId":id}))
            .await
            .context("The game could not end")?;
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn tags_use_authoritative_sorted_frames_and_private_live_acknowledgements() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Tags", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        for _ in 0..2 {
            h.send(0, "tagAdd", json!({"tableId":id,"tag":" ALPHA <b> "}))
                .await?;
        }
        h.barrier(0).await?;
        let private = chat_messages(&h.frames(0));
        ensure!(
            private.len() == 2
                && private.iter().all(|v| v["text"]
                    == "Successfully added a tag of \"alpha <b>\"."
                    && v["kind"]["recipient"] == "Alice"),
            "Unexpected live tag acknowledgements"
        );
        ensure!(
            chat_messages(&h.frames(1)).is_empty(),
            "Live tag leaked to another player"
        );
        ensure!(
            h.snapshot(id).await?.0.game().unwrap().tags.len() == 1,
            "Live tag map duplicated an entry"
        );
        ensure!(
            h.send(1, "tagRemove", json!({"tableId":id,"tag":"alpha <b>"}))
                .await
                .is_err(),
            "Another author deleted a live tag"
        );
        // Each user has their own tags, so a second user's tag does not take over the first's.
        h.send(1, "tagAdd", json!({"tableId":id,"tag":"alpha <b>"}))
            .await?;
        ensure!(
            h.snapshot(id).await?.0.game().unwrap().tags.len() == 2,
            "A second author's live tag replaced the first author's"
        );
        h.send(1, "tagRemove", json!({"tableId":id,"tag":"alpha <b>"}))
            .await?;
        h.send(0, "tagRemove", json!({"tableId":id,"tag":"alpha <b>"}))
            .await
            .context("The first author lost their live tag")?;
        h.send(0, "tagAdd", json!({"tableId":id,"tag":"alpha <b>"}))
            .await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        let game_id = h
            .snapshot(id)
            .await?
            .0
            .game()
            .unwrap()
            .game_id
            .context("The game was not saved")?;
        sqlx::query!(
            "INSERT INTO game_tags(game_id,user_id,tag) VALUES($1,2,'zeta'),($1,2,'alpha <b>')",
            game_id.get()
        )
        .execute(&h.store.primary)
        .await?;
        h.send(0, "chat", json!({"tableId":id,"text":"/tags"}))
            .await?;
        h.barrier(0).await?;
        for index in 0..2 {
            let chats = chat_messages(&h.frames(index));
            let lines = chats
                .iter()
                .map(|v| v["text"].as_str().unwrap_or(""))
                .collect::<Vec<_>>();
            ensure!(
                lines
                    == vec![
                        "/tags",
                        "The list of tags for this game is as follows:",
                        "1) alpha <b>",
                        "2) zeta"
                    ],
                "Tag listing was stale, duplicated, unescaped, or combined"
            );
            ensure!(
                chats.iter().all(|v| v["kind"]["type"] == "public"),
                "Replay list was not public"
            );
        }
        h.send(1, "tagRemove", json!({"tableId":id,"tag":"zeta"}))
            .await?;
        h.barrier(0).await?;
        ensure!(
            chat_messages(&h.frames(0))
                .iter()
                .any(|v| v["text"] == "Bob has deleted a game tag of \"zeta\"."),
            "Replay tag action was not published"
        );
        h.frames(1);
        for index in 0..2 {
            h.send(index, "tagRemove", json!({"tableId":id,"tag":"alpha <b>"}))
                .await?;
        }
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        h.send(1, "chat", json!({"tableId":id,"text":"/tags"}))
            .await?;
        h.barrier(0).await?;
        ensure!(
            chat_messages(&h.frames(0))
                .iter()
                .map(|v| v["text"].as_str().unwrap_or(""))
                .collect::<Vec<_>>()
                == vec!["/tags", "There are not yet any tags for this game."],
            "Empty tag list differs"
        );
        let leaked: i64 = sqlx::query_scalar!(
            "SELECT count(*) AS \"v!\" FROM table_chat WHERE message LIKE 'Successfully%tag%'"
        )
        .fetch_one(&h.store.primary)
        .await?;
        ensure!(
            leaked == 0,
            "Private live acknowledgement entered public archive"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn seed_and_id_commands_reply_only_to_the_sender() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Seed", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        let ask = async |h: &mut Harness, text: &str| -> Result<String> {
            h.send(0, "chat", json!({"tableId":id,"text":text})).await?;
            h.barrier(0).await?;
            let chats = chat_messages(&h.frames(0));
            ensure!(
                chats.len() == 1 && chats[0]["kind"]["recipient"] == "Alice",
                "{text} did not reply privately"
            );
            ensure!(
                chat_messages(&h.frames(1)).is_empty(),
                "{text} leaked to another player"
            );
            Ok(chats[0]["text"].as_str().unwrap_or("").to_owned())
        };
        ensure!(
            ask(&mut h, "/seed").await? == "This game shows its seed when it ends.",
            "A live game showed its seed"
        );
        ensure!(
            ask(&mut h, "/id").await? == "This game gets an ID when it ends.",
            "A live game showed an ID"
        );
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.barrier(0).await?;
        h.frames(0);
        h.frames(1);
        let table = h.snapshot(id).await?.0;
        let game = table.game().unwrap();
        let (seed, game_id) = (game.seed.clone().unwrap(), game.game_id.unwrap());
        ensure!(
            ask(&mut h, "/seed").await? == format!("Seed: {seed}"),
            "Wrong seed"
        );
        ensure!(
            ask(&mut h, "/ID").await? == format!("Game ID: {game_id}"),
            "Wrong game ID"
        );
        ensure!(
            h.snapshot(id).await?.0.chat.iter().all(|c| {
                let text = &c.message.message.text;
                !text.starts_with("Seed: ") && !text.starts_with("Game ID: ")
            }),
            "A private reply entered the table chat"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn playing_membership_is_separate_from_replay_attendance_and_bots_can_play_multiple_tables()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy", "Bot-Worker"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let replay_id = h.replay(0).await?;
        let pregame = h.create(0, "Concurrent pregame", json!({})).await?;
        ensure!(
            matches!(h.snapshot(replay_id).await?.0.phase, Phase::Replay { .. })
                && matches!(h.snapshot(pregame).await?.0.phase, Phase::Pregame { .. }),
            "Creation evicted the attended replay"
        );
        h.send(
            0,
            "replayAction",
            json!({"tableId":replay_id,"action":{"type":"turn","turn":1}}),
        )
        .await?;
        h.send(0, "tableUnattend", json!({"tableId":pregame}))
            .await?;
        ensure!(
            h.send(
                0,
                "tableCreate",
                json!({"settings":{"name":"second human game"}})
            )
            .await
            .is_err(),
            "Unattending bypassed single-playing restriction"
        );
        h.send(0, "tableReattend", json!({"tableId":pregame}))
            .await?;
        let bot_one = h.create(3, "Bot first", json!({})).await?;
        ensure!(
            h.send(3, "tableCreate", json!({"settings":{"name":"Bot extra"}}))
                .await
                .is_err(),
            "A bot led a second table"
        );
        let bot_two = h.create(1, "Bot second", json!({})).await?;
        h.send(3, "tableJoin", json!({"tableId":bot_two})).await?;
        ensure!(
            bot_one != bot_two,
            "Bot did not get distinct playing memberships"
        );
        let (old, _old_frames) = h.replace(3).await?;
        ensure!(
            !old.active(),
            "Bot logout/replacement did not fence every attendance"
        );
        h.send(3, "tableReattend", json!({"tableId":bot_one}))
            .await?;
        h.send(3, "tableReattend", json!({"tableId":bot_two}))
            .await?;
        let (old_alice, _old_frames) = h.replace(0).await?;
        ensure!(!old_alice.active(), "Human replacement was not fenced");
        h.send(0, "tableReattend", json!({"tableId":pregame}))
            .await?;
        h.send(0, "tableSpectate", json!({"tableId":replay_id}))
            .await?;
        let (reply, replied) = oneshot::channel();
        h.hub
            .send(HubCommand::Client {
                session: old_alice,
                message: client_message(
                    "replayAction",
                    &json!({"tableId":replay_id,"action":{"type":"turn","turn":9}}),
                )?,
                reply,
            })
            .await?;
        ensure!(
            replied.await?.is_err(),
            "Old generation mutated a separately attended replay"
        );
        h.hub.send(HubCommand::Logout(h.users[3].clone())).await?;
        h.barrier(0).await?;
        ensure!(
            !h.users[3].active(),
            "Explicit logout did not cancel multi-table session"
        );
        ensure!(
            h.snapshot(bot_one).await?.0.players()[0].is(UserId::new(4).unwrap())
                && h.snapshot(bot_two).await?.0.players()[1].is(UserId::new(4).unwrap()),
            "Logout lost durable bot memberships"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn pending_join_claim_survives_replacement_until_the_committed_view_is_published()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let first = h.create(0, "First", json!({})).await?;
        let second = h.create(2, "Second", json!({})).await?;
        h.barrier(1).await?;
        h.frames(1);
        // Hold the table's checkpoint row so that the join's save waits.
        let mut blocker = h.db.pool.begin().await?;
        sqlx::query_scalar!(
            "SELECT id FROM live_tables WHERE id = $1 FOR UPDATE",
            i32::try_from(first.get())?
        )
        .fetch_one(&mut *blocker)
        .await?;
        let joining = h.begin(1, "tableJoin", json!({"tableId":first})).await?;
        // Other tests save tables at the same time in their own databases, so only a wait in this
        // test's database is the join's save.
        tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                let waiting = sqlx::query_scalar!(
                    "SELECT EXISTS(SELECT 1 FROM pg_stat_activity
                     WHERE datname = current_database() AND wait_event_type = 'Lock'
                       AND query LIKE 'UPDATE live_tables%') AS \"blocked!\""
                )
                .fetch_one(&h.db.pool)
                .await?;
                if waiting {
                    return Ok::<(), anyhow::Error>(());
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await??;
        let (old, mut old_frames) = h.replace(1).await?;
        ensure!(!old.active(), "Old joining generation remained active");
        ensure!(
            h.send(1, "tableJoin", json!({"tableId":second}))
                .await
                .unwrap_err()
                .to_string()
                .contains("pending"),
            "Replacement bypassed pending join claim"
        );
        ensure!(
            h.send(
                1,
                "tableCreate",
                json!({"settings":{"name":"racing creation"}})
            )
            .await
            .unwrap_err()
            .to_string()
            .contains("pending"),
            "Replacement bypassed pending create restriction"
        );
        blocker.rollback().await?;
        joining.await??;
        h.barrier(1).await?;
        ensure!(
            h.snapshot(first)
                .await?
                .0
                .players()
                .iter()
                .any(|p| p.is(UserId::new(2).unwrap())),
            "Accepted old-generation join was lost"
        );
        ensure!(
            h.send(1, "tableJoin", json!({"tableId":second}))
                .await
                .unwrap_err()
                .to_string()
                .contains("more than one"),
            "Claim released before committed membership publication"
        );
        h.send(1, "tableReattend", json!({"tableId":first})).await?;
        h.barrier(1).await?;
        while let Ok(frame) = old_frames.try_recv() {
            ensure!(
                !crate::transport::is_event(frame.message.to_text()?, "tableJoined"),
                "Old generation received delayed private join output"
            );
        }
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn ban_disconnects_every_session_from_the_banned_ip() -> Result<()> {
    let Some(h) = Harness::new(&[]).await? else {
        return Ok(());
    };
    let outcome = async {
        let mut outgoing = vec![];
        let mut sessions = vec![];
        for (user, name, ip) in [
            (1, "Alice", "192.0.2.1"),
            (2, "AliceAlt", "192.0.2.1"),
            (3, "Bob", "192.0.2.2"),
        ] {
            let (session, receiver) = Session::with_token(
                crate::transport::Identity {
                    user: UserId::new(user).unwrap(),
                    name: name.into(),
                    normalized_name: crate::accounts::normalize_username(name),
                    ip: ip.into(),
                    bot: false,
                },
                1,
                tokio_util::sync::CancellationToken::new(),
                Arc::new(Semaphore::new(crate::transport::GLOBAL_OUTPUT_BYTES)),
            );
            h.register(session.clone()).await?;
            sessions.push(session);
            outgoing.push(receiver);
        }
        let (reply, replied) = oneshot::channel();
        h.hub
            .send(HubCommand::Operations {
                command: Operation::Ban {
                    user_id: UserId::new(1).unwrap(),
                    ip: "192.0.2.1".into(),
                },
                reply,
            })
            .await?;
        replied.await??;
        // Commands are no longer checked against the ban list, so other accounts on the
        // banned address must be disconnected too.
        ensure!(
            sessions[0].cancel.is_cancelled() && sessions[1].cancel.is_cancelled(),
            "A session from the banned IP stayed connected"
        );
        ensure!(
            !sessions[2].cancel.is_cancelled(),
            "A session from another IP was disconnected"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn replay_arrows_sounds_and_loads_skip_durable_checkpoints() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let result = async {
        let id = h.replay(0).await?;
        let (_, revision) = h.snapshot(id).await?;
        h.send(0, "gameLoaded", json!({"tableId":id})).await?;
        for (kind, extra) in [
            ("arrow", json!({"target":{"type":"card","order":0}})),
            ("sound", json!({"sound":"clap"})),
        ] {
            let mut data = json!({"tableId":id,"action":{"type":kind}});
            data["action"]
                .as_object_mut()
                .context("object")?
                .extend(extra.as_object().context("object")?.clone());
            h.send(0, "replayAction", data).await?;
        }
        ensure!(
            h.snapshot(id).await?.1 == revision,
            "Loading or an arrow or sound wrote a checkpoint"
        );
        // A segment change is still saved.
        tokio::time::sleep(Duration::from_millis(50)).await;
        h.send(
            0,
            "replayAction",
            json!({"tableId":id,"action":{"type":"turn","turn":1}}),
        )
        .await?;
        let (table, saved) = h.snapshot(id).await?;
        ensure!(saved > revision, "A segment change was not saved");
        let Phase::Replay { replay, .. } = &table.phase else {
            bail!("Not a replay");
        };
        ensure!(replay.segment.get() == 1, "The saved segment is stale");
        Ok(())
    }
    .await;
    h.close().await?;
    result
}

#[tokio::test]
async fn table_chat_commands_link_to_the_server_url() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Chat commands", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        for (command, expected) in [("/replay 5 3", "http://localhost/replay/5#3")] {
            h.barrier(0).await?;
            h.frames(0);
            h.send(0, "chat", json!({"text":command,"tableId":id}))
                .await?;
            h.barrier(0).await?;
            let messages = chat_messages(&h.frames(0));
            ensure!(
                messages
                    .iter()
                    .any(|m| m["text"].as_str().is_some_and(|msg| msg.contains(expected))),
                "{command} did not reply with {expected}: {messages:?}"
            );
        }
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn table_chat_is_rate_limited_per_player() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Chatty", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        for index in 0..TABLE_CHAT_LIMIT {
            h.send(
                0,
                "chat",
                json!({"tableId":id,"text":format!("Message {index}")}),
            )
            .await?;
        }
        let refused = h
            .send(0, "chat", json!({"tableId":id,"text":"One too many"}))
            .await
            .expect_err("Chat past the limit was accepted");
        ensure!(
            refused.to_string().contains("too quickly"),
            "Unexpected refusal: {refused:#}"
        );
        h.send(
            1,
            "chat",
            json!({"tableId":id,"text":"Players have separate limits"}),
        )
        .await?;
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn commands_for_another_phase_are_rejected() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Phases", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId": id})).await?;
        let refusal = |error: anyhow::Error| {
            ensure!(
                matches!(
                    error.downcast_ref::<CommandError>(),
                    Some(CommandError::Rejected { .. })
                ),
                "Not a rejection: {error:#}"
            );
            Ok(error.to_string())
        };
        let error = h
            .send(
                0,
                "playerAction",
                json!({"tableId":id,"action":{"type": "discard", "order": 0}}),
            )
            .await
            .expect_err("A pregame accepted a game action");
        ensure!(refusal(error)? == "Not an ongoing game.");
        let error = h
            .send(
                0,
                "replayAction",
                json!({"tableId":id,"action":{"type":"turn","turn":1}}),
            )
            .await
            .expect_err("A pregame accepted a replay action");
        ensure!(refusal(error)? == "Not a replay.");
        h.start(0, id).await?;
        let error = h
            .send(
                0,
                "tableUpdate",
                json!({"tableId": id, "settings": {"name": "Later"}}),
            )
            .await
            .expect_err("A live game accepted new options");
        ensure!(refusal(error)? == "Game already started.");
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_failed_table_creation_ends_its_seat_reservation() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = async {
        ensure!(
            h.send(
                0,
                "tableCreate",
                json!({"settings":{"name":"Broken","options":{"variantRecipe":"r-y-g-b-p_cm_nm"}}}),
            )
            .await
            .is_err(),
            "A table with an unknown variant was created"
        );
        h.create(0, "Working", json!({})).await?;
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_link_to_an_ended_table_forgets_it_without_a_warning() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let error = h
            .send(0, "tableSpectate", json!({"tableId":999_999}))
            .await
            .err()
            .context("Spectating an unknown table succeeded")?;
        ensure!(
            matches!(
                error.downcast_ref::<CommandError>(),
                Some(CommandError::Rejected { silent: true, .. })
            ),
            "An unknown table was not rejected silently: {error:#}"
        );
        ensure!(
            h.receive(0, "tableRemoved").await?["tableId"] == json!(999_999),
            "The client was not told to forget the unknown table"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn saved_actions_leave_the_termination_to_the_game_row() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Votes", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.receive_game(0).await?;
        let (table, _) = h.snapshot(id).await?;
        let game = &table.game().context("Missing game")?.game;
        let active = game.active_player_index;
        let index = h
            .users
            .iter()
            .position(|user| table.players()[active].is(user.user))
            .context("Missing active player")?;
        let card = game.players[active].hand[0];
        h.send(
            index,
            "playerAction",
            json!({"tableId":id,"action":{"type":"play","order":card}}),
        )
        .await?;
        // A repeated vote stays cast, so the second player's vote still ends the game.
        for index in [0, 0, 1] {
            h.send(
                index,
                "tableTerminateVote",
                json!({"tableId":id,"voted":true}),
            )
            .await?;
        }
        h.barrier(0).await?;
        let stored = sqlx::query_scalar!("SELECT actions FROM game_actions")
            .fetch_all(&h.store.primary)
            .await?;
        let play = u8::try_from(i32::from(hanabi_engine::RecordedActionType::Play))?;
        ensure!(
            stored == [vec![play, u8::try_from(card)?, 0]],
            "Unexpected stored actions: {stored:?}"
        );
        // The game row stores the termination, which no player caused, and the table.
        let saved = sqlx::query!("SELECT id,end_condition,ending_seat,table_id FROM games")
            .fetch_one(&h.store.primary)
            .await?;
        ensure!(
            saved.end_condition
                == crate::archive::end_condition_to_db(EndCondition::TerminatedByVote)
                && saved.ending_seat.is_none()
                && saved.table_id == Some(i32::try_from(id.get())?),
            "Unexpected stored end: {saved:?}"
        );
        // A replay of the saved game reads the actions back, with the termination.
        let game = saved.id;
        h.send(
            0,
            "replayCreate",
            json!({"source":{"type":"saved","gameId":game},"visibility":{"type":"solo"}}),
        )
        .await?;
        let replay = h.receive_game(0).await?["tableId"].clone();
        h.send(0, "gameStateLoad", json!({"tableId":replay}))
            .await?;
        let history = h.receive(0, "gameState").await?;
        let events = history["events"].as_array().context("Missing actions")?;
        ensure!(
            events.iter().any(|event| {
                ["play", "misplay"].contains(&event["type"].as_str().unwrap_or_default())
                    && event["order"] == card
            }) && events
                .iter()
                .any(|event| event["type"] == "gameOver" && event.get("playerIndex").is_none()),
            "The replay lost the saved actions: {history}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_note_goes_only_to_the_spectators_who_may_see_it_and_the_finish_carries_all_notes()
-> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Observer", "Shadow"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Notes", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        let (table, _) = h.snapshot(id).await?;
        let alice_seat = table
            .players()
            .iter()
            .position(|player| player.is(h.users[0].user))
            .context("Alice has no seat")?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        // The shadow watches Bob, so it may not see Alice's notes or the observer's.
        h.send(
            3,
            "tableSpectate",
            json!({"tableId":id,"shadowingPlayerIndex":1 - alice_seat}),
        )
        .await?;
        for index in 0..4 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.barrier(0).await?;
        for index in 0..4 {
            h.frames(index);
        }
        let notes = |h: &mut Harness, index: usize| {
            h.frames(index)
                .into_iter()
                .filter(|(name, _)| name == "note")
                .map(|(_, body)| body)
                .collect::<Vec<_>>()
        };

        h.send(0, "note", json!({"tableId":id,"order":1,"text":"alice"}))
            .await?;
        h.barrier(0).await?;
        ensure!(
            notes(&mut h, 2)
                == [json!({"tableId":id,"order":1,"note":{"username":"Alice","text":"alice","spectator":false}})],
            "The observer did not get only Alice's note"
        );
        ensure!(notes(&mut h, 3).is_empty(), "The shadow saw another seat's note");
        ensure!(notes(&mut h, 0).is_empty(), "A player got a note event");

        h.send(2, "note", json!({"tableId":id,"order":1,"text":"observer"}))
            .await?;
        h.barrier(2).await?;
        ensure!(notes(&mut h, 2).is_empty(), "The author got their own note back");
        ensure!(notes(&mut h, 3).is_empty(), "The shadow saw another spectator's note");

        h.send(3, "note", json!({"tableId":id,"order":2,"text":"shadow"}))
            .await?;
        h.barrier(3).await?;
        ensure!(
            notes(&mut h, 2)
                == [json!({"tableId":id,"order":2,"note":{"username":"Shadow","text":"shadow","spectator":true}})],
            "The observer did not get the shadow's note"
        );

        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        let (_, finished) = h.receive_after(1, "gameFinished").await?;
        let authors = finished["notes"]
            .as_array()
            .context("gameFinished has no notes")?
            .iter()
            .map(|notes| notes["username"].as_str().unwrap_or_default().to_owned())
            .collect::<std::collections::BTreeSet<_>>();
        ensure!(
            authors == ["Alice", "Bob", "Observer", "Shadow"].map(String::from).into(),
            "A player did not get everyone's notes when the game finished: {authors:?}"
        );
        h.barrier(1).await?;
        let after = h.frames(1);
        ensure!(
            after.iter().all(|(name, _)| name != "clock" && name != "noteList"),
            "The finish sent more than gameFinished: {after:?}"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

/// Waits until the saved table `id` has started its game.
async fn wait_live(h: &Harness, id: TableId) -> Result<()> {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            if matches!(h.snapshot(id).await?.0.phase, Phase::Live { .. }) {
                return Ok::<(), anyhow::Error>(());
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await?
}

#[tokio::test]
async fn games_archive_chat_and_last_replay_departure_retires_table() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "auto parity", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        wait_live(&h, id).await?;
        h.send(
            2,
            "tableSpectate",
            json!({"tableId":id,"shadowingPlayerIndex":0}),
        )
        .await?;
        h.send(
            0,
            "chat",
            json!({"tableId":id,"text":"retained authored chat"}),
        )
        .await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        let rows: i64 = sqlx::query_scalar!(
            "SELECT count(*) AS \"v!\" FROM table_chat WHERE user_id=1
             AND table_id=$1 AND message='retained authored chat'",
            i32::try_from(id.get())?
        )
        .fetch_one(&h.store.primary)
        .await?;
        ensure!(
            rows == 1,
            "Accepted authored chat was omitted or duplicated in PostgreSQL"
        );
        ensure!(
            h.snapshot(id)
                .await?
                .0
                .chat
                .iter()
                .all(|chat| chat.id.is_some()),
            "Chat was not archived with its checkpoint"
        );
        for index in 0..h.users.len() {
            h.send(index, "tableUnattend", json!({"tableId":id}))
                .await?;
        }
        h.receive(2, "tableRemoved").await?;
        ensure!(
            h.store.load().await?.is_empty(),
            "Departed replay remained recoverable"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn actual_actor_split_replay_hypothetical_and_restart_are_durable() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "split parity", json!({"maxPlayers":5})).await?;
        for index in 1..h.users.len() {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.send(0, "chat", json!({"tableId":id,"text":"/split Bob"}))
            .await?;
        let tables = h.store.load().await?;
        ensure!(tables.len() == 2, "Split table not persisted");
        let source = tables
            .iter()
            .find(|(t, _)| t.id == id)
            .context("Lost source")?;
        ensure!(
            source.0.seated_users().collect::<Vec<_>>()
                == vec![UserId::new(1).unwrap(), UserId::new(3).unwrap()],
            "Wrong split membership"
        );
        h.send(
            0,
            "tableUpdate",
            json!({
                "tableId":id,
                "settings":{"name":"Split","options":{"variantRecipe":"r-y-g-b-p.rev"}},
            }),
        )
        .await?;
        h.start(0, id).await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.send(
            0,
            "replayAction",
            json!({"tableId":id,"action":{"type":"hypothetical","control":{"type":"start"}}}),
        )
        .await?;
        let action = json!({"type":"turn","turn":7,"currentPlayerIndex":1});
        h.send(
            0,
            "replayAction",
            json!({"tableId":id,"action":{"type":"hypothetical","control":{"type":"events","events":[action]}}}),
        )
        .await?;
        let (source, _) = h.snapshot(id).await?;
        let Phase::Replay { replay, .. } = &source.phase else {
            bail!("Not a replay");
        };
        ensure!(
            replay.hypothetical
                && serde_json::to_value(&replay.hypothetical_actions)? == json!([action]),
            "Hypothetical was not recovered exactly"
        );
        h.send(0, "tableRestart", json!({"tableId":id,"startNow":true}))
            .await?;
        wait_live(&h, id).await?;
        let tables = h.store.load().await?;
        let (table, _) = tables
            .iter()
            .find(|(t, _)| t.id == id)
            .context("Lost the restarted table")?;
        ensure!(
            table.options.variant()?.name == "Purple Reversed" && table.players().len() == 2,
            "Restart lost rules or seats"
        );
        ensure!(
            tables
                .iter()
                .all(|(t, _)| !matches!(t.phase, Phase::Replay { .. })),
            "Restart retained the replay"
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn actors_run_multiplayer_variants_and_recover_all_runtime_mutations() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Cathy"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h
            .create(
                0,
                "native",
                json!({
                    "maxPlayers": 5,
                    "seedSuffix": "native",
                    "options": {
                        "variantRecipe": "r-y-g-b-p-t_starved_extracard",
                        "timeControl": {"baseSeconds": 120, "perTurnSeconds": 20},
                    },
                }),
            )
            .await?;
        for index in 1..h.users.len() {
            h.send(index, "tableJoin", json!({"tableId":id})).await?;
        }
        h.start(0, id).await?;
        let (table, _) = h.snapshot(id).await?;
        let s = table.game().context("Not a game")?;
        ensure!(
            s.players.len() == 3 && s.game.stacks.len() == 6 && s.game.clue_tokens == 16,
            "Native variant ignored"
        );
        let active = s.game.active_player_index;
        let actor = usize::try_from(s.players[active].user()?.get())? - 1;
        h.send(actor, "gameLoaded", json!({"tableId":id})).await?;
        h.send(actor, "pause", json!({"tableId":id,"paused":true}))
            .await?;
        h.send(
            actor,
            "note",
            json!({"tableId":id,"order":0,"text":"private"}),
        )
        .await?;
        h.send(actor, "tagAdd", json!({"tableId":id,"tag":"native-live"}))
            .await?;
        let (table, _) = h.snapshot(id).await?;
        let s = table.game().context("Not a game")?;
        ensure!(
            s.paused() && s.notes[active][0] == "private" && s.tags.len() == 1,
            "Runtime mutations not durable"
        );
        h.stop_hub().await?;
        let (table, _) = h.snapshot(id).await?;
        ensure!(
            table.game().context("Not a game")?.maintenance_applied,
            "Maintenance allowance was not persisted"
        );
        h.start_hub().await
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_table_prepared_while_the_hub_drains_recovers_after_the_restart() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice"]).await? else {
        return Ok(());
    };
    let outcome = async {
        // Hold the checkpoint table so that preparing the new table waits to save it.
        let mut blocker = h.db.pool.begin().await?;
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state or failures directly"
        )]
        sqlx::query("LOCK TABLE live_tables IN SHARE MODE")
            .execute(&mut *blocker)
            .await?;
        let creating = h
            .begin(0, "tableCreate", json!({"settings":{"name":"Drained"}}))
            .await?;
        // Other tests run at the same time in their own databases, so only a wait in this test's
        // database shows that the table is being prepared.
        tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                #[expect(
                    clippy::disallowed_methods,
                    reason = "test SQL that sets up database state or failures directly"
                )]
                let waiting: bool = sqlx::query_scalar(
                    "SELECT EXISTS(SELECT 1 FROM pg_stat_activity
                     WHERE datname = current_database() AND wait_event_type = 'Lock'
                       AND query LIKE '%live_tables%')",
                )
                .fetch_one(&h.db.pool)
                .await?;
                if waiting {
                    return Ok::<(), anyhow::Error>(());
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await??;
        let (reply, replied) = oneshot::channel();
        h.hub.send(HubCommand::Quiesce(reply)).await?;
        ensure!(replied.await?.is_empty(), "The hub had a table to drain");
        blocker.commit().await?;
        let error = tokio::time::timeout(Duration::from_secs(10), creating)
            .await??
            .unwrap_err();
        ensure!(
            error.to_string().contains("will recover"),
            "Unexpected refusal: {error}"
        );
        let (reply, replied) = oneshot::channel();
        h.hub.send(HubCommand::Stop(reply)).await?;
        replied.await?;
        h.tasks.close();
        h.tasks.wait().await;
        #[expect(
            clippy::disallowed_methods,
            reason = "test SQL that sets up database state or failures directly"
        )]
        let ids: Vec<i32> = sqlx::query_scalar("SELECT id FROM live_tables")
            .fetch_all(&h.db.pool)
            .await?;
        h.start_hub().await?;
        ensure!(ids.len() == 1, "The prepared table was not kept: {ids:?}");
        let id = TableId::new(u64::try_from(ids[0])?).context("Invalid table ID")?;
        ensure!(
            h.snapshot(id).await?.0.name == "Drained",
            "The prepared table did not recover"
        );
        Ok::<(), anyhow::Error>(())
    }
    .await;
    h.close().await?;
    outcome
}

#[tokio::test]
async fn a_shadowing_spectator_who_returns_after_the_game_gets_every_note() -> Result<()> {
    let Some(mut h) = Harness::new(&["Alice", "Bob", "Observer", "Shadow"]).await? else {
        return Ok(());
    };
    let outcome = async {
        let id = h.create(0, "Notes after the game", json!({})).await?;
        h.send(1, "tableJoin", json!({"tableId":id})).await?;
        h.start(0, id).await?;
        h.send(2, "tableSpectate", json!({"tableId":id})).await?;
        h.send(
            3,
            "tableSpectate",
            json!({"tableId":id,"shadowingPlayerIndex":0}),
        )
        .await?;
        for index in 0..4 {
            h.send(index, "gameLoaded", json!({"tableId":id})).await?;
        }
        h.send(2, "note", json!({"tableId":id,"order":1,"text":"observer"}))
            .await?;
        // The shadow loses its connection, and the game ends while it is away.
        h.hub.send(HubCommand::Logout(h.users[3].clone())).await?;
        h.barrier(0).await?;
        h.send(0, "tableTerminate", json!({"tableId":id})).await?;
        h.receive(1, "gameFinished").await?;
        // The shadow connects again. The server sends it back to the table, which is now a replay.
        h.replace(3).await?;
        let welcome = h.receive(3, "welcome").await?;
        let back = welcome["spectatingAtTables"][0].clone();
        ensure!(
            back["tableId"] == json!(id),
            "The shadow was not sent back to the replay: {welcome}"
        );
        h.send(3, "tableSpectate", back).await?;
        let authors = |state: &Value| {
            state["notes"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|notes| notes["notes"][1] == "observer")
                .map(|notes| notes["username"].as_str().unwrap_or_default().to_owned())
                .collect::<Vec<_>>()
        };
        // A viewer who stayed gets the observer's note in the replay.
        h.send(1, "gameStateLoad", json!({"tableId":id})).await?;
        let stayed = h.receive(1, "gameState").await?;
        ensure!(
            authors(&stayed) == ["Observer"],
            "A viewer of the replay did not get the observer's note: {stayed}"
        );
        h.send(3, "gameStateLoad", json!({"tableId":id})).await?;
        let returned = h.receive(3, "gameState").await?;
        ensure!(
            authors(&returned) == ["Observer"],
            "A spectator who shadowed a player and came back after the game did not get the \
             observer's note in the replay: {}",
            returned["notes"]
        );
        Ok(())
    }
    .await;
    h.close().await?;
    outcome
}
