use crate::{
    errors::CommandResult,
    lobby::{OnlineUser, Publication},
    model::TableSnapshot,
    operations::Operation,
    server_info::ServerInfo,
    store::{Saved, Store},
    transport::{Frame, Outgoing, Session},
};
#[cfg(test)]
use anyhow::Context;
use anyhow::Result;
use hanabi_protocol::ClientRequest;
use hanabi_protocol::GameId;
use hanabi_protocol::PlayerIndex;
use hanabi_protocol::ReplyData;
use hanabi_protocol::TableId;
use hanabi_protocol::UserId;
#[cfg(test)]
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::{Arc, atomic::AtomicBool},
    time::{Duration, Instant},
};
use tokio::sync::{Notify, OwnedSemaphorePermit, mpsc, oneshot};
use tokio_util::task::TaskTracker;

#[cfg(test)]
mod protocol_tests;
mod replay_helpers;
#[cfg(test)]
mod tests;

mod chat;
mod hub;
mod membership;
mod pending;
mod play;
mod pregame;
mod replay;
mod setup;
mod table;

pub use hub::Hub;
type Reply = oneshot::Sender<CommandResult>;
/// The answer to a client request: its reply's data, if it has any.
pub type RequestReply = oneshot::Sender<CommandResult<Option<ReplyData>>>;

/// Sends an actor a command that carries a reply channel, and waits for the reply.
pub async fn request<C, T>(
    actor: &mpsc::Sender<C>,
    command: impl FnOnce(oneshot::Sender<T>) -> C,
) -> Result<T> {
    let (reply, received) = oneshot::channel();
    actor
        .send(command(reply))
        .await
        .map_err(|_| anyhow::anyhow!("The {} actor stopped", actor_name::<C>()))?;
    received
        .await
        .map_err(|_| anyhow::anyhow!("The {} actor stopped before it answered", actor_name::<C>()))
}

/// The name of the actor that takes commands of type `C`, for errors.
fn actor_name<C>() -> &'static str {
    let name = std::any::type_name::<C>();
    name.rsplit("::").next().unwrap_or(name)
}

/// The refusal of a muted user who tries to write to a chat.
pub const MUTED: &str = "You have been muted by an administrator.";

/// The refusal of a command to a table that closed.
const TABLE_CLOSED: &str = "Table closed.";
/// The failure of a request that the hub did not finish because it stopped.
const HUB_STOPPED: &str = "Coordinator stopped.";

const PREGAME_RECONNECT_GRACE: Duration = Duration::from_secs(60);
const REPLAY_RECONNECT_GRACE: Duration = Duration::from_secs(60);
/// How long a shared replay keeps a leader who lost their connection, so that they can return to
/// it. After it, the lead passes to someone who is present.
const LEADER_RECONNECT_GRACE: Duration = Duration::from_secs(30);

pub struct Allocation {
    pub id: TableId,
    permit: Option<OwnedSemaphorePermit>,
    cleanup: Option<(Store, TaskTracker)>,
    revision: i32,
    reservation: Option<SeatReservation>,
}
/// The hub's hold on the seats of users with a pending request to play at a table, such as a join
/// or a table creation. While it lasts, those users cannot start another such request. The hub ends
/// it when the request finishes; a reservation dropped earlier asks the hub to end it.
pub struct SeatReservation {
    id: u64,
    users: Vec<UserId>,
    hub: Option<mpsc::Sender<HubCommand>>,
}
impl SeatReservation {
    /// The reservation's ID and users, for the hub to end it. Dropping it afterward does nothing.
    fn take(mut self) -> (u64, Vec<UserId>) {
        self.hub = None;
        (self.id, std::mem::take(&mut self.users))
    }
}
impl Drop for SeatReservation {
    fn drop(&mut self) {
        let Some(hub) = self.hub.take() else {
            return;
        };
        let end = HubCommand::EndReservation {
            id: self.id,
            users: std::mem::take(&mut self.users),
        };
        if let Err(mpsc::error::TrySendError::Full(end)) = hub.try_send(end) {
            tokio::spawn(async move {
                let _ = hub.send(end).await;
            });
        }
    }
}
impl Allocation {
    fn new(
        id: TableId,
        permit: OwnedSemaphorePermit,
        store: Store,
        tasks: TaskTracker,
        revision: i32,
    ) -> Self {
        Self {
            id,
            permit: Some(permit),
            cleanup: Some((store, tasks)),
            revision,
            reservation: None,
        }
    }
    fn into_permit(mut self) -> OwnedSemaphorePermit {
        self.cleanup = None;
        self.permit.take().expect("owned allocation permit")
    }
    fn preserve(&mut self) {
        self.cleanup = None;
    }
}
impl Drop for Allocation {
    fn drop(&mut self) {
        if let Some((store, tasks)) = self.cleanup.take() {
            let id = self.id;
            let revision = self.revision;
            let permit = self.permit.take();
            let reservation = self.reservation.take();
            tasks.spawn(async move {
                if let Err(error) = store.remove(id, revision).await {
                    tracing::error!("Uninstalled table {id} cleanup failed: {error}");
                }
                drop(permit);
                drop(reservation);
            });
        }
    }
}
#[derive(Clone, PartialEq)]
pub struct TableView {
    players: Vec<UserId>,
    /// The table's owner, or a replay's leader.
    owner: UserId,
    replay: bool,
    /// The database game shown by a replay.
    replay_game: Option<GameId>,
    /// The table's entry in the lobby's table list. Absent for a table that the lobby does not
    /// list: a solo replay.
    listing: Option<hanabi_protocol::Table>,
    reconnects: BTreeMap<UserId, Option<PlayerIndex>>,
}
impl TableView {
    /// Whether the lobby lists the table.
    const fn visible(&self) -> bool {
        self.listing.is_some()
    }
}
#[derive(Clone)]
pub struct TableHandle {
    pub sender: mpsc::Sender<TableCommand>,
    pub cleanup: Arc<Notify>,
    /// Whether the table retired: it removed itself, such as an empty replay, and then closed its
    /// mailbox. A table that crashed also has a closed mailbox, but it did not retire.
    pub retired: Arc<AtomicBool>,
}
struct Entry {
    handle: TableHandle,
    view: TableView,
    /// The table's attendees, as it last published them.
    attendees: BTreeSet<UserId>,
    published: bool,
}
/// What a connected user is doing. The hub keeps it with the user's table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Lobby,
    Pregame,
    Playing,
    Spectating,
    Replay,
    SharedReplay,
}
/// A connected user, as the hub keeps them.
struct Presence {
    session: Arc<Session>,
    status: Status,
    table: Option<TableId>,
    h_group: bool,
    h_group_level: Option<hanabi_protocol::HGroupLevel>,
    inactive: bool,
    blocks: Blocks,
}
impl Presence {
    fn new(session: Arc<Session>, settings: &hanabi_protocol::Settings, blocks: Blocks) -> Self {
        Self {
            session,
            status: Status::Lobby,
            table: None,
            h_group: settings.h_group_conventions,
            h_group_level: settings.h_group_level,
            inactive: false,
            blocks,
        }
    }
}
/// The users whom a user has blocked or was blocked by. The hub keeps each connected user's set
/// and sends it with the user's table commands.
pub type Blocks = Arc<BTreeSet<UserId>>;
pub struct Effects {
    pub table: TableId,
    pub view: TableView,
    /// The users whom the table keeps as attendees, connected or not. The table publishes them so
    /// that the hub wakes only the tables of a user who connects or leaves.
    pub attendees: BTreeSet<UserId>,
    pub statuses: Vec<(Arc<Session>, Status, Option<TableId>)>,
    pub messages: Vec<(Arc<Session>, Frame)>,
}
impl Effects {
    /// Shows the table to a user who enters it, at the given stage.
    pub fn enter(
        &mut self,
        session: Arc<Session>,
        status: Status,
        stage: hanabi_protocol::TableStage,
    ) {
        self.statuses
            .push((session.clone(), status, Some(self.table)));
        self.messages.push((
            session,
            crate::transport::frame(
                hanabi_protocol::event::TABLE_JOINED,
                hanabi_protocol::TableJoined {
                    table_id: self.table,
                    stage,
                },
            ),
        ));
    }
    /// Sends a user who leaves the table back to the lobby.
    pub fn leave(&mut self, session: Arc<Session>) {
        self.statuses.push((session.clone(), Status::Lobby, None));
        self.messages.push((
            session,
            crate::transport::frame(
                hanabi_protocol::event::TABLE_LEFT,
                hanabi_protocol::TableRef {
                    table_id: self.table,
                },
            ),
        ));
    }
}
pub enum HubCommand {
    Register {
        session: Arc<Session>,
        blocks: BTreeSet<UserId>,
        welcome: hanabi_protocol::Welcome,
        initial: Vec<Frame>,
        reply: Reply,
    },
    Logout(Arc<Session>),
    Allocate(oneshot::Sender<CommandResult<Allocation>>),
    Client {
        session: Arc<Session>,
        message: ClientRequest,
        reply: RequestReply,
    },
    /// Lists the online users, for a private message. Fails for a stale session.
    Directory {
        session: Arc<Session>,
        reply: oneshot::Sender<CommandResult<Vec<OnlineUser>>>,
    },
    LobbyEffects {
        session: Arc<Session>,
        effects: Vec<Publication>,
        reply: Reply,
    },
    /// Sends messages from outside the server, such as Discord, to everyone in the lobby.
    Broadcast {
        messages: Vec<Outgoing>,
        reply: Reply,
    },
    /// A join to a table finished; the hub ends its seat reservation and answers the request.
    JoinFinished {
        result: CommandResult<Option<ReplyData>>,
        reply: RequestReply,
        reservation: SeatReservation,
    },
    /// Reserves seats for users who move from table `from` to a new table, such as in a split.
    ReserveSeats {
        users: Vec<UserId>,
        from: TableId,
        reply: oneshot::Sender<CommandResult<SeatReservation>>,
    },
    /// Ends a seat reservation that was dropped before its request finished.
    EndReservation {
        id: u64,
        users: Vec<UserId>,
    },
    Operations {
        command: Operation,
        reply: oneshot::Sender<Result<()>>,
    },
    /// The tables have drained: tells every connection that the server is going down, then closes
    /// it. `reconnect` tells clients to reconnect, and `message` is the administrator's reason.
    Drained {
        reconnect: bool,
        message: Option<String>,
        reply: oneshot::Sender<Result<()>>,
    },
    /// Answers whether the hub runs and the server still owns the live tables, for the
    /// operations endpoint.
    Inspect(oneshot::Sender<Result<()>>),
    /// Sends the reply to a request that succeeded. The hub sends it after the messages that the
    /// request's work published, which reach the hub first.
    Reply {
        session: Arc<Session>,
        frame: Frame,
        reply: Reply,
    },
    Effects(Effects),
    Retire(TableId),
    /// A table's task panicked.
    TableFailed(TableId),
    Install {
        table: Box<TableSnapshot>,
        saved: Saved,
        allocation: Allocation,
        session: Arc<Session>,
        warnings: Vec<String>,
        reply: RequestReply,
    },
    Spawn {
        table: Box<TableSnapshot>,
        saved: Saved,
        allocation: Allocation,
        attendees: Vec<(Arc<Session>, bool, Option<PlayerIndex>)>,
        seated_in_lobby: HashMap<UserId, Arc<Session>>,
    },
    Quiesce(oneshot::Sender<Vec<TableHandle>>),
    Stop(oneshot::Sender<()>),
}
pub enum Command {
    /// A client command, decoded once into its payload type.
    Client(Box<ClientRequest>),
    /// Restores a reconnecting user's attendance and view.
    Reattend {
        spectate: bool,
        shadow: Option<PlayerIndex>,
    },
    /// Tells a pre-game that one of its players connected again. The player keeps their seat
    /// while they stay in the lobby.
    Reconnected,
}
pub enum TableCommand {
    Client {
        session: Arc<Session>,
        /// The user's blocks when the hub sent the command.
        blocks: Blocks,
        command: Command,
        reply: RequestReply,
    },
    Drain(oneshot::Sender<Result<()>>),
}
/// Decodes a command the way the WebSocket parser does, for tests that build commands by name. A
/// test names only the table settings that it checks: the others take their defaults.
#[cfg(test)]
pub(crate) fn client_message(name: &str, data: &Value) -> Result<ClientRequest> {
    let mut data = data.clone();
    if matches!(name, "tableCreate" | "tableUpdate")
        && let Some(settings) = data.get_mut("settings").and_then(Value::as_object_mut)
    {
        let defaults = serde_json::to_value(hanabi_protocol::TableSettings::named(""))?;
        for field in ["maxPlayers", "options"] {
            settings
                .entry(field)
                .or_insert_with(|| defaults[field].clone());
        }
    }
    ClientRequest::decode(name, &data)?.with_context(|| format!("Unregistered command {name}"))
}

#[cfg(test)]
pub(crate) fn test_table() -> hanabi_protocol::Table {
    hanabi_protocol::Table {
        table_id: TableId::new(1).unwrap(),
        settings: hanabi_protocol::TableSettings::named("test"),
        variant_name: hanabi_protocol::DEFAULT_VARIANT_NAME.into(),
        owner: hanabi_protocol::UserRef {
            user_id: UserId::new(1).unwrap(),
            username: "test".into(),
        },
        password_protected: false,
        player_names: vec!["test".into()],
        phase: hanabi_protocol::TablePhase::Pregame {},
        spectators: vec![],
    }
}
#[cfg(test)]
pub(crate) fn test_welcome() -> hanabi_protocol::Welcome {
    hanabi_protocol::Welcome {
        user: hanabi_protocol::UserRef {
            user_id: UserId::new(1).unwrap(),
            username: "test".into(),
        },
        muted: false,
        first_time_user: false,
        settings: hanabi_protocol::Settings::default(),
        friends: vec![],
        blocked: vec![],
        playing_at_tables: vec![],
        spectating_at_tables: vec![],
        users: vec![],
        tables: vec![],
    }
}
/// The part of a game that a client requests as it loads one: first the setup, then the state.
#[derive(Clone, Copy, PartialEq, Eq)]
enum GameInfo {
    Init,
    State,
}

struct Attendance {
    session: Arc<Session>,
    loaded: bool,
    /// Whether the attendee received the game's events so far, in `gameState`. From then on, it
    /// receives each new event, even before it reports `gameLoaded`.
    synced: bool,
    spectator: bool,
    shadow: Option<PlayerIndex>,
    typing_until: Option<Instant>,
    /// When the attendee started viewing the replay, for their review time. `None` outside
    /// replays.
    reviewing_since: Option<Instant>,
}
impl Attendance {
    /// A new attendance, which has not loaded the game and does not type.
    const fn new(
        session: Arc<Session>,
        spectator: bool,
        shadow: Option<PlayerIndex>,
        reviewing_since: Option<Instant>,
    ) -> Self {
        Self {
            session,
            loaded: false,
            synced: false,
            spectator,
            shadow,
            typing_until: None,
            reviewing_since,
        }
    }
}
/// The achievements that a saved game unlocks, which arrive later, and the names of its players.
type QueuedAchievements = (
    oneshot::Receiver<Vec<crate::achievements::Unlocked>>,
    HashMap<UserId, String>,
);
struct TableActor {
    table: TableSnapshot,
    /// What the database holds for the table.
    saved: Saved,
    retired: bool,
    /// Tells the holders of the table's handle that the table retired.
    retired_flag: Arc<AtomicBool>,
    attendees: HashMap<UserId, Attendance>,
    /// The connections of the players who returned to the lobby from the pregame. They keep their
    /// seat until they leave or disconnect.
    seated_in_lobby: HashMap<UserId, Arc<Session>>,
    chat_read: HashMap<UserId, usize>,
    cleanup: Arc<Notify>,
    store: Store,
    hub: mpsc::Sender<HubCommand>,
    anchor: Instant,
    /// When the last candidate brought its timers up to date. Installing that candidate makes this
    /// the anchor, so that the time a save takes still counts.
    candidate_at: std::sync::Mutex<Option<Instant>>,
    /// When the table may retry timed work that failed.
    timer_retry: Option<Instant>,
    /// When a replay's leader who is not at the table passes the lead to someone who is. Kept in
    /// memory: after a restart, the leader has a new grace period to return.
    leader_away_until: Option<Instant>,
    /// Each player's recent table chat. Kept in memory: a restart forgives it.
    chat_limit: crate::accounts::Counter<i32>,
    /// The serialized size of the table's chat, to keep only its newest messages.
    chat_bytes: chat::ChatBytes,
    /// How many of the oldest chat messages the saves dropped in all. It moves a chat position
    /// from before a save to after it.
    chat_dropped: usize,
    /// The notice of how the game ended, saved with the end. `transitions` sends it after the end.
    end_notice: Option<chat::ShownNotice>,
    /// Whether a variant search is pending. A table runs one at a time.
    discovering: bool,
    /// The variants that `/findvariant` last offered to each user, who picks one of them.
    offered_variants: HashMap<UserId, chat::OfferedVariants>,
    /// The achievements of saved games, which the background statistics work sends, with the
    /// names of each game's players. The table's loop waits for them.
    queued_achievements: Vec<QueuedAchievements>,
    _permit: OwnedSemaphorePermit,
    info: Arc<ServerInfo>,
}
