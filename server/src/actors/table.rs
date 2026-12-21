use super::request;
use super::{
    Allocation, Attendance, Blocks, Command, Effects, GameInfo, HubCommand, LEADER_RECONNECT_GRACE,
    PREGAME_RECONNECT_GRACE, REPLAY_RECONNECT_GRACE, RequestReply, SeatReservation, Status,
    StatusAt, TableActor, TableCommand, TableView,
    chat::{TABLE_CHAT_LIMIT, TABLE_CHAT_WINDOW, is_variant_discovery},
    pending::{Completed, Pending},
    pregame::remove_pregame_players,
    setup::table_settings,
};
use crate::errors::OrReject;
use crate::errors::{CommandError, CommandResult};
use crate::routing::{PhaseRequest, TableRequest, route};
use crate::store::{Commit, Outcome, Saved};
use crate::{
    model::{
        IDLE_WARNING_MS, MS_PER_SECOND, Phase, Player, ReplayState, Snapshot, TableSnapshot,
        idle_timeout_ms,
    },
    server_info::ServerInfo,
    store::Store,
    transport::{Frame, Session, frame},
};
use anyhow::{Context, Result};
use futures_util::{FutureExt, future::BoxFuture};
use hanabi_engine::EndCondition;
use hanabi_protocol::{
    Chat, ChatTyping, ClientRequest, IdleWarning, Notice, ReplyData, TableStage, UserId,
};
use hanabi_protocol::{PlayerIndex, RecipeFlag};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    sync::Arc,
    time::{Duration, Instant},
};
use time::OffsetDateTime;
use tokio::sync::{Notify, OwnedSemaphorePermit, mpsc};

/// How long a table waits before retrying timed work that failed.
const TIMER_RETRY: Duration = Duration::from_millis(250);

/// The refusal of a command that the table's phase does not accept.
pub(super) fn wrong_phase(request: PhaseRequest<'_>) -> CommandError {
    use PhaseRequest as P;
    let reason = match request {
        P::TableStart(_) => "Already started.",
        P::TableUpdate(_) => "Game already started.",
        P::PlayerAction(_)
        | P::Pause(_)
        | P::PauseQueue(_)
        | P::IdleReset
        | P::Note(_)
        | P::TableTerminate
        | P::TableTerminateVote(_) => "Not an ongoing game.",
        P::ReplayAction(_) => "Not a replay.",
        P::TableRestartDecline(_) => super::NOT_SHARED_REPLAY,
        P::TableRestart => super::NOT_REPLAY_LEADER,
        P::Tag(_) => "No game.",
    };
    rejection!("{reason}")
}

/// The game of a table that is about to change, such as a candidate. A table without a game is
/// an internal error, not a panic, so that a command that runs in the wrong phase fails alone.
pub(super) fn game_mut(table: &mut TableSnapshot) -> CommandResult<&mut Snapshot> {
    match table.game_mut() {
        Some(snapshot) => Ok(snapshot),
        None => bail_internal!("A game command ran at a table without a game."),
    }
}

/// The players and the kicked users of a pregame that is about to change, such as a candidate.
pub(super) fn pregame_mut(
    table: &mut TableSnapshot,
) -> CommandResult<(&mut Vec<Player>, &mut Vec<UserId>)> {
    match &mut table.phase {
        Phase::Pregame {
            players, kicked, ..
        } => Ok((players, kicked)),
        _ => bail_internal!("A pregame command ran outside a pregame."),
    }
}

/// The game and the replay state of a replay that is about to change, such as a candidate.
pub(super) fn replay_mut(
    table: &mut TableSnapshot,
) -> CommandResult<(&mut Snapshot, &mut ReplayState)> {
    match &mut table.phase {
        Phase::Replay {
            snapshot, replay, ..
        } => Ok((snapshot, replay)),
        _ => bail_internal!("A replay command ran outside a replay."),
    }
}

/// A game's timers at some time after they were last brought up to date.
pub(super) struct Timers {
    idle_remaining: i64,
    /// The active player's clock: the time they have left in a timed game, or the time they have
    /// taken in an untimed one.
    pub(super) active_clock: i64,
    /// How long the active player has taken this turn.
    turn_elapsed: i64,
    duration: i64,
    /// Whether the active player's clock is counting down.
    counting: bool,
    timed: bool,
}

impl Timers {
    /// The timers of game `s` `elapsed` milliseconds after they were last brought up to date.
    /// The idle timer always runs. A `live` game in progress also counts its duration, and its
    /// active player's clock once the clock has started, unless the game is paused.
    pub(super) fn of(s: &Snapshot, live: bool, elapsed: i64) -> Self {
        let in_progress = live && s.game.end.is_none();
        let counting = in_progress && s.timer_started && !s.paused();
        let running = if counting { elapsed } else { 0 };
        let timed = s.game.options.time_control.is_some();
        let clock = s.clocks[s.game.active_player_index];
        Self {
            idle_remaining: (s.idle_remaining - elapsed).max(0),
            active_clock: if timed {
                clock - running
            } else {
                clock + running
            },
            turn_elapsed: s.turn_elapsed + running,
            duration: if in_progress {
                s.duration.saturating_add(elapsed)
            } else {
                s.duration
            },
            counting,
            timed,
        }
    }
    fn timed_out(&self) -> bool {
        self.timed && self.counting && self.active_clock <= 0
    }
}
/// The time added to each clock of a timed game when a graceful restart drains its table, so that
/// players do not lose time to the restart.
const MAINTENANCE_CLOCK_ALLOWANCE_SECONDS: i64 = 20;

/// How a client command went on: it started slow work, which finishes it later, or it finished
/// with its reply's data, if it has any.
enum Started {
    Work(BoxFuture<'static, Completed>),
    Done(Option<ReplyData>),
}

impl TableActor {
    pub(super) fn new(
        table: TableSnapshot,
        saved: Saved,
        store: Store,
        hub: mpsc::Sender<HubCommand>,
        permit: OwnedSemaphorePermit,
        info: Arc<ServerInfo>,
    ) -> Self {
        Self {
            table,
            saved,
            retired: false,
            retired_flag: Arc::default(),
            attendees: HashMap::new(),
            seated_in_lobby: HashMap::new(),
            chat_read: HashMap::new(),
            cleanup: Arc::new(Notify::new()),
            store,
            hub,
            anchor: Instant::now(),
            candidate_at: std::sync::Mutex::new(None),
            timer_retry: None,
            leader_away_until: None,
            chat_limit: crate::accounts::Counter::new(TABLE_CHAT_LIMIT, TABLE_CHAT_WINDOW),
            chat_bytes: super::chat::ChatBytes::default(),
            chat_dropped: 0,
            end_notice: None,
            discovering: false,
            offered_variants: HashMap::new(),
            queued_achievements: Vec::new(),
            _permit: permit,
            info,
        }
    }
    /// Counts the chat of a restored table as read by its players and spectators. The server keeps
    /// who read what only in memory, so without this, all of the chat would be unread.
    pub(super) fn restore_chat_read(&mut self) {
        let read = self.table.chat.len();
        let members = self.table.players().iter().filter_map(|p| p.id);
        for user in members
            .chain(self.table.shadows.keys().copied())
            .collect::<Vec<_>>()
        {
            self.chat_read.insert(user, read);
        }
    }
    pub(super) fn view(&self) -> TableView {
        let replay = self.table.is_replay();
        let variant = self
            .table
            .options
            .variant()
            .expect("the server holds only tables whose variant it knows");
        let max_progress = i32::from(hanabi_protocol::MAX_PROGRESS);
        let progress = if let Some(s) = self.table.game() {
            if let Phase::Replay { replay, .. } = &self.table.phase {
                (i32::from(replay.segment) * max_progress / s.game.turn.max(1))
                    .clamp(0, max_progress)
            } else {
                // In "Throw It in a Hole", the players must not learn the score. So the lobby
                // shows the cards that they played, whether or not a play failed.
                let score = if variant.has(RecipeFlag::ThrowItInAHole) {
                    let played = s.game.events.iter().filter(|event| {
                        matches!(
                            event,
                            hanabi_engine::EngineEvent::Play { .. }
                                | hanabi_engine::EngineEvent::Discard { failed: true, .. }
                        )
                    });
                    i32::try_from(played.count()).unwrap_or(i32::MAX)
                } else {
                    s.game.score
                };
                score.saturating_mul(max_progress) / variant.max_score
            }
        } else {
            0
        };
        let progress =
            hanabi_protocol::Progress::new(progress.clamp(0, max_progress)).unwrap_or_default();
        let spectators = self.spectators();
        let replay_game = match &self.table.phase {
            Phase::Replay { snapshot, .. } => snapshot.game_id,
            _ => None,
        };
        TableView {
            players: self.table.seated_users().collect(),
            owner: self.table.owner.user_id,
            replay,
            replay_game,
            reconnects: self
                .table
                .shadows
                .iter()
                .filter(|(id, _)| replay || !self.table.is_seated(**id))
                .map(|(id, shadow)| (*id, *shadow))
                .collect(),
            listing: self.table.visible.then(|| hanabi_protocol::Table {
                table_id: self.table.id,
                settings: self.settings(),
                variant_name: variant.name.clone(),
                owner: self.table.owner.clone(),
                password_protected: self.table.password_hash.is_some(),
                player_names: self
                    .table
                    .players()
                    .iter()
                    .map(|p| p.name.as_str().into())
                    .collect(),
                phase: match self.table.phase {
                    Phase::Pregame { .. } => hanabi_protocol::TablePhase::Pregame {},
                    Phase::Replay { .. } => hanabi_protocol::TablePhase::SharedReplay {
                        game_id: replay_game,
                        progress,
                    },
                    Phase::Live { .. } => hanabi_protocol::TablePhase::Playing { progress },
                },
                spectators,
            }),
        }
    }
    pub(super) fn spectators(&self) -> Vec<hanabi_protocol::Spectator> {
        self.attendees
            .values()
            .filter(|a| a.spectator && a.session.active())
            .map(|a| hanabi_protocol::Spectator {
                user: hanabi_protocol::UserRef {
                    user_id: a.session.user,
                    username: a.session.name.clone().into(),
                },
                shadowing_player_index: a.shadow,
            })
            .collect()
    }
    pub(super) fn spectator_messages(&self, e: &mut Effects) {
        self.add_all(
            e,
            hanabi_protocol::event::SPECTATORS,
            hanabi_protocol::Spectators {
                table_id: self.table.id,
                spectators: self.spectators(),
            },
        );
    }
    /// The status of a user who watches this table's replay.
    pub(super) const fn replay_status(&self) -> StatusAt {
        if self.table.visible {
            Status::SharedReplay
        } else {
            Status::Replay
        }
    }
    pub(super) fn effects(&self) -> Effects {
        Effects {
            table: self.table.id,
            view: self.view(),
            attendees: BTreeSet::new(),
            statuses: vec![],
            messages: vec![],
        }
    }
    pub(super) async fn publish(&self, mut effects: Effects) -> CommandResult<()> {
        self.store.check_state()?;
        effects.attendees = self.attendees.keys().copied().collect();
        Ok(self
            .hub
            .send(HubCommand::Effects(effects))
            .await
            .context(super::HUB_STOPPED)?)
    }
    pub(super) fn attending(&self, s: &Session) -> bool {
        self.attendance(s).is_some()
    }
    /// Refuses a command from a session that does not attend the table.
    pub(super) fn ensure_attending(&self, s: &Session) -> CommandResult<()> {
        ensure_or_reject!(self.attending(s), "{}", super::NOT_ATTENDING);
        Ok(())
    }
    /// Whether the user in `s` owns the table, or leads its replay.
    pub(super) fn is_owner(&self, s: &Session) -> bool {
        s.user == self.table.owner.user_id
    }
    /// Refuses a command of the table's owner from anyone else, with `message`.
    pub(super) fn ensure_attending_owner(&self, s: &Session, message: &str) -> CommandResult<()> {
        ensure_or_reject!(self.attending(s) && self.is_owner(s), "{message}");
        Ok(())
    }
    /// Whether `s` leads the table's shared replay, and is here.
    pub(super) fn is_replay_leader(&self, s: &Session) -> bool {
        self.attending(s) && self.is_owner(s) && self.table.visible
    }
    /// The attendance of this session, if it is the one that attends the table.
    pub(super) fn attendance(&self, s: &Session) -> Option<&Attendance> {
        self.attendees
            .get(&s.user)
            .filter(|a| s.active() && a.session.generation == s.generation)
    }
    pub(super) fn attendance_mut(&mut self, s: &Session) -> Option<&mut Attendance> {
        self.attendees
            .get_mut(&s.user)
            .filter(|a| s.active() && a.session.generation == s.generation)
    }
    pub(super) fn seat(&self, s: &Session) -> CommandResult<usize> {
        self.table
            .seat_of(s.user)
            .or_reject("You are not playing at this table.")
    }
    /// Whether the players of the game in progress chose its seed.
    pub(super) fn live_seed_chosen(&self) -> bool {
        self.table.is_live() && self.table.extra.set_seed_suffix.is_some()
    }
    /// Whether everyone at the table may see the game's seed. A seed finds other games on the same
    /// deck, so a live game hides it, unless its players chose it and so know it.
    pub(super) fn seed_visible(&self) -> bool {
        !self.table.is_live() || self.live_seed_chosen()
    }
    /// Whether the user in `s` played the game at this table and can play it again with a restart.
    /// The seats of a replay of a saved or imported game have no users, so it matches nobody.
    pub(super) fn can_play_again(&self, s: &Session) -> bool {
        self.table.is_seated(s.user)
    }
    pub(super) fn audience(&self) -> impl Iterator<Item = &Attendance> {
        self.attendees.values().filter(|a| a.session.active())
    }
    /// Gives a replay whose leader is away a leader who is present: the first of the audience, or
    /// else `joining`, a user who is joining it. The leader first has `LEADER_RECONNECT_GRACE`
    /// from `now` to return, such as after they lose their connection or the server restarts.
    /// Returns the new leader.
    pub(super) fn present_leader(
        &mut self,
        next: &mut TableSnapshot,
        joining: Option<&Session>,
        now: Instant,
    ) -> Option<hanabi_protocol::UserRef> {
        if self.attendees.contains_key(&next.owner.user_id)
            || joining.is_some_and(|session| session.user == next.owner.user_id)
        {
            self.leader_away_until = None;
            return None;
        }
        if !next.is_replay() {
            return None;
        }
        // The deadline stays until the leader is present, so that a failed save does not restart
        // it.
        if now
            < *self
                .leader_away_until
                .get_or_insert(now + LEADER_RECONNECT_GRACE)
        {
            return None;
        }
        let successor = self
            .audience()
            .map(|a| a.session.as_ref())
            .chain(joining)
            .map(|session| session.user_ref())
            .next()?;
        next.set_owner(successor.clone());
        Some(successor)
    }
    /// Tells the audience, apart from `except`, who leads the replay now.
    pub(super) fn leader_messages(
        &self,
        e: &mut Effects,
        owner: &hanabi_protocol::UserRef,
        except: Option<UserId>,
    ) {
        for a in self.audience().filter(|a| Some(a.session.user) != except) {
            e.messages.push((
                a.session.clone(),
                frame(
                    hanabi_protocol::event::TABLE_OWNER,
                    hanabi_protocol::TableOwner {
                        table_id: self.table.id,
                        owner: owner.clone(),
                    },
                ),
            ));
        }
    }
    pub(super) fn add_all<T: Serialize>(
        &self,
        e: &mut Effects,
        message: hanabi_protocol::ServerEvent<T>,
        data: T,
    ) {
        let message = frame(message, data);
        for a in self.audience() {
            e.messages.push((a.session.clone(), message.clone()));
        }
    }
    pub(super) fn spectating(&self, user: UserId) -> bool {
        self.attendees.get(&user).is_some_and(|a| a.spectator)
    }
    pub(super) fn add_chat(&self, e: &mut Effects, chat: &Chat) {
        self.add_all(e, hanabi_protocol::event::CHAT, chat.clone());
    }
    /// Sends a chat message to the audience, apart from `except`.
    pub(super) fn add_chat_except(&self, e: &mut Effects, chat: &Chat, except: UserId) {
        let message = frame(hanabi_protocol::event::CHAT, chat.clone());
        for a in self.audience().filter(|a| a.session.user != except) {
            e.messages.push((a.session.clone(), message.clone()));
        }
    }
    pub(super) fn typing_messages(
        &self,
        e: &mut Effects,
        author: UserId,
        name: &str,
        typing: bool,
    ) {
        let message = self.typing_frame(name, typing);
        for a in self.audience().filter(|a| a.session.user != author) {
            e.messages.push((a.session.clone(), message.clone()));
        }
    }
    /// Tells a client whether the user `name` types in the table's chat.
    fn typing_frame(&self, name: &str, typing: bool) -> Frame {
        frame(
            hanabi_protocol::event::CHAT_TYPING,
            ChatTyping {
                table_id: self.table.id,
                username: name.into(),
                typing,
            },
        )
    }
    /// Tells the audience that an attendee who left the table stopped typing. Clients remove a
    /// typing name only when they are told.
    pub(super) fn departed_typing_messages(&self, e: &mut Effects, departed: &Attendance) {
        if departed.typing_until.is_some() {
            self.typing_messages(e, departed.session.user, &departed.session.name, false);
        }
    }
    /// Removes the attendance of `user`, counts their review time, and sends them back to the
    /// lobby. The view of `e` then shows the table without them.
    pub(super) fn remove_attendee(&mut self, e: &mut Effects, user: UserId) {
        let Some(a) = self.attendees.remove(&user) else {
            return;
        };
        self.credit_review([&a], Instant::now());
        self.departed_typing_messages(e, &a);
        e.leave(a.session);
        e.view = self.view();
    }
    /// The table's settings, as the lobby and its players see them.
    fn settings(&self) -> hanabi_protocol::TableSettings {
        table_settings(
            &self.table.name,
            self.table.max_players,
            &self.table.options,
            &self.table.extra,
        )
    }
    pub(super) fn pregame_messages(&self, e: &mut Effects) {
        let players = self
            .table
            .players()
            .iter()
            .filter_map(|p| {
                Some(hanabi_protocol::PregamePlayer {
                    user: p.user_ref().ok()?,
                    present: p
                        .id
                        .and_then(|id| self.attendees.get(&id))
                        .is_some_and(|a| a.session.active() && !a.spectator),
                    stats: p.stats.clone(),
                })
            })
            .collect();
        self.add_all(
            e,
            hanabi_protocol::event::PREGAME,
            hanabi_protocol::Pregame {
                table_id: self.table.id,
                settings: self.settings(),
                variant: self
                    .table
                    .options
                    .variant()
                    .and_then(hanabi_engine::variant_rules)
                    .expect("the server holds only tables whose variant it knows"),
                owner: self.table.owner.clone(),
                players,
                password_protected: self.table.password_hash.is_some(),
            },
        );
    }
    /// Sends the table's chat to a session that just came to the table: its messages, and who types
    /// now. (A client that reconnects forgets who typed, because it can miss that they stopped.)
    pub(super) fn chat_history(
        &self,
        e: &mut Effects,
        session: &Arc<Session>,
    ) -> CommandResult<()> {
        let read = self.chat_read.get(&session.user).copied().unwrap_or(0);
        e.messages.push((
            session.clone(),
            frame(
                hanabi_protocol::event::CHAT_LIST,
                hanabi_protocol::ChatList::table(
                    self.table.id,
                    self.table
                        .chat
                        .iter()
                        // The list names its table once, not in each message.
                        .map(|chat| chat.message.message.clone())
                        .collect(),
                    hanabi_protocol::Count::try_from(self.table.chat.len().saturating_sub(read))?,
                ),
            ),
        ));
        for a in self
            .audience()
            .filter(|a| a.session.user != session.user && a.typing_until.is_some())
        {
            e.messages
                .push((session.clone(), self.typing_frame(&a.session.name, true)));
        }
        Ok(())
    }
    /// The milliseconds since the stored timers were last brought up to date.
    fn elapsed_ms(&self) -> i64 {
        self.elapsed_ms_at(Instant::now())
    }
    /// The milliseconds from when the stored timers were last brought up to date to `now`.
    fn elapsed_ms_at(&self, now: Instant) -> i64 {
        i64::try_from(now.saturating_duration_since(self.anchor).as_millis())
            .unwrap_or(i64::MAX)
            .min(hanabi_protocol::MAX_SAFE_INTEGER)
    }
    /// The game's timers as they stand now, read without copying the table.
    fn timers(&self) -> Option<Timers> {
        let live = self.table.is_live();
        Some(Timers::of(self.table.game()?, live, self.elapsed_ms()))
    }
    /// When the table next has timed work: an expiring typing indicator or reconnection grace, an
    /// idle warning or ending, or a player running out of time.
    pub(super) fn next_timer(&self) -> Option<Instant> {
        if self.store.check_state().is_err() {
            return None;
        }
        let anchor = self.anchor;
        let after = |ms: i64| anchor + Duration::from_millis(u64::try_from(ms).unwrap_or(0));
        let mut deadlines = self
            .attendees
            .values()
            .filter_map(|a| a.typing_until)
            .collect::<Vec<_>>();
        deadlines.extend(self.timer_retry);
        match &self.table.phase {
            Phase::Pregame { runtime, .. } => {
                deadlines.extend(runtime.absent_until.values().copied());
            }
            Phase::Replay {
                snapshot: s,
                runtime,
                ..
            } => {
                deadlines.extend(runtime.absent_until);
                // A leader who is away passes the lead only to someone who is present.
                if self.audience().next().is_some() {
                    deadlines.extend(self.leader_away_until);
                }
                deadlines.push(after(s.idle_remaining));
            }
            Phase::Live {
                snapshot: s,
                runtime,
            } => {
                if s.game.end.is_none() {
                    deadlines.push(after(s.idle_remaining));
                    if !runtime.idle_warned {
                        deadlines.push(after(s.idle_remaining - IDLE_WARNING_MS));
                    }
                    if s.game.options.time_control.is_some() && s.timer_started && !s.paused() {
                        deadlines.push(after(s.clocks[s.game.active_player_index]));
                    }
                }
            }
        }
        let earliest = deadlines.iter().min().copied()?;
        Some(
            self.timer_retry
                .map_or(earliest, |retry| earliest.max(retry)),
        )
    }
    /// Runs the table's timed work, retrying after `TIMER_RETRY` if it fails.
    async fn run_timers(&mut self) {
        match self.tick().await {
            Ok(()) => self.timer_retry = None,
            Err(error) => {
                tracing::error!("Table timer: {error}");
                self.retry_timers();
            }
        }
    }
    /// Removes the attendees who left, retrying after `TIMER_RETRY` if it fails.
    pub(super) async fn run_cleanup(&mut self) {
        if let Err(error) = self.cleanup(Instant::now()).await {
            tracing::error!("Table cleanup: {error}");
            self.retry_timers();
        }
    }
    /// Runs the timed work again after `TIMER_RETRY`, after work that failed.
    pub(super) fn retry_timers(&mut self) {
        self.timer_retry = Some(Instant::now() + TIMER_RETRY);
    }
    /// When each absent pregame player loses their seat. `None` outside a pregame.
    pub(super) fn absent_players(&mut self) -> Option<&mut HashMap<UserId, Instant>> {
        match &mut self.table.phase {
            Phase::Pregame { runtime, .. } => Some(&mut runtime.absent_until),
            _ => None,
        }
    }
    /// When an empty replay closes. `None` outside a replay.
    pub(super) fn replay_absent(&mut self) -> Option<&mut Option<Instant>> {
        match &mut self.table.phase {
            Phase::Replay { runtime, .. } => Some(&mut runtime.absent_until),
            _ => None,
        }
    }
    /// How long until the game ends from inactivity, once the table was warned.
    pub(super) fn idle_warning_remaining(&self) -> Option<hanabi_protocol::Milliseconds> {
        let Phase::Live { runtime, .. } = &self.table.phase else {
            return None;
        };
        if !runtime.idle_warned {
            return None;
        }
        let timers = self.timers()?;
        Some(hanabi_protocol::Milliseconds::saturating(
            timers.idle_remaining,
        ))
    }
    /// Whether a game was warned that it is about to end for inactivity. `None` outside a game.
    pub(super) fn idle_warned(&mut self) -> Option<&mut bool> {
        match &mut self.table.phase {
            Phase::Live { runtime, .. } => Some(&mut runtime.idle_warned),
            _ => None,
        }
    }
    /// Who a pregame was told tried to join it while it was full. `None` outside a pregame.
    pub(super) fn full_join_notices(&mut self) -> Option<&mut HashSet<UserId>> {
        match &mut self.table.phase {
            Phase::Pregame { runtime, .. } => Some(&mut runtime.full_join_notices),
            _ => None,
        }
    }
    pub(super) fn candidate(&self) -> TableSnapshot {
        let mut next = self.table.clone();
        let live = next.is_live();
        let now = Instant::now();
        let elapsed = self.elapsed_ms_at(now);
        *self
            .candidate_at
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(now);
        if let Some(s) = next.game_mut() {
            let timers = Timers::of(s, live, elapsed);
            s.idle_remaining = timers.idle_remaining;
            s.clocks[s.game.active_player_index] = timers.active_clock;
            s.turn_elapsed = timers.turn_elapsed;
            s.duration = timers.duration;
        }
        next
    }
    /// Makes `next`, the last candidate, the table's state, with its timers up to date as of when
    /// the candidate was taken. A turn or an idle reset that restarts the idle timer lets the idle
    /// warning be sent again.
    fn install(&mut self, next: TableSnapshot) {
        let was_replay = self.table.is_replay();
        self.table = next;
        self.anchor = self
            .candidate_at
            .get_mut()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take()
            .unwrap_or_else(Instant::now);
        // Review time starts when a game becomes a replay, and ends when a replay is restarted.
        let replay = self.table.is_replay();
        if replay != was_replay {
            self.restart_review(self.anchor, replay.then_some(self.anchor));
        }
        if self
            .table
            .game()
            .is_some_and(|s| s.idle_remaining > IDLE_WARNING_MS)
            && let Some(warned) = self.idle_warned()
        {
            *warned = false;
        }
    }
    /// When a user who enters the table started viewing it as a replay. A user who is already
    /// here, such as from another tab, keeps their start.
    pub(super) fn reviewing_since(&self, user: UserId) -> Option<Instant> {
        self.table.is_replay().then(|| {
            self.attendees
                .get(&user)
                .and_then(|a| a.reviewing_since)
                .unwrap_or_else(Instant::now)
        })
    }
    /// Counts the time that `viewers` spent in this replay, up to `until`, as their review time.
    pub(super) fn credit_review<'a>(
        &self,
        viewers: impl IntoIterator<Item = &'a Attendance>,
        until: Instant,
    ) {
        self.store.credit_review_background(
            viewers
                .into_iter()
                .filter_map(|a| {
                    Some((
                        a.session.user,
                        until.saturating_duration_since(a.reviewing_since?),
                    ))
                })
                .collect(),
        );
    }
    /// Counts the time that every attendee spent in this replay, up to `until`, as their review
    /// time. Their review time then starts again at `since`: `None` outside a replay.
    fn restart_review(&mut self, until: Instant, since: Option<Instant>) {
        self.credit_review(self.attendees.values(), until);
        for a in self.attendees.values_mut() {
            a.reviewing_since = since;
        }
    }
    /// Keeps a change that is not worth a durable write, such as an idle-timer reset, in memory.
    /// The next checkpoint saves it, including the one written when the server drains; a crash
    /// before then only loses this change.
    pub(super) fn apply_without_checkpoint(&mut self, next: TableSnapshot) -> CommandResult<()> {
        self.store.check_state()?;
        self.install(next);
        Ok(())
    }
    /// Restarts the idle timer of the table's game. Like arrows and sounds, this skips the durable
    /// write.
    pub(super) fn reset_idle_timer(&mut self) -> CommandResult<()> {
        let mut next = self.candidate();
        game_mut(&mut next)?.idle_remaining = idle_timeout_ms();
        self.apply_without_checkpoint(next)
    }
    pub(super) async fn persist(&mut self, next: TableSnapshot) -> CommandResult<()> {
        self.persist_with(next, Commit::default()).await.map(|_| ())
    }
    /// Saves a turn of a live game and sends its events. Events from position `from` on are new.
    pub(super) async fn persist_turn(
        &mut self,
        next: TableSnapshot,
        from: usize,
    ) -> CommandResult<()> {
        self.persist_with(next, Commit::default()).await?;
        self.transitions(from).await
    }
    /// Saves a change to the table, with the work that goes with it, in one transaction. A finished
    /// game becomes a replay and is archived in the same commit. When saving fails, the table keeps
    /// its earlier state.
    pub(super) async fn persist_with(
        &mut self,
        mut next: TableSnapshot,
        mut work: Commit<'_>,
    ) -> CommandResult<Outcome> {
        self.store.check_state()?;
        let finished = next.settle(
            &self.table,
            self.audience().map(|a| a.session.user),
            OffsetDateTime::now_utc(),
        )?;
        if finished {
            // The players receive the leader with the replay.
            self.present_leader(&mut next, None, Instant::now());
        }
        work.archive = finished && !next.extra.no_write_to_database;
        let archived = work.archive;
        let end_notice = if finished {
            super::play::end_notice(&mut next, self.chat_dropped)
        } else {
            None
        };
        let dropped = self.chat_bytes.trim(&mut next.chat)?;
        let outcome = match self.store.commit(&mut next, &mut self.saved, work).await {
            Ok(outcome) => outcome,
            Err(error) => {
                // The table keeps its earlier chat, which the trim did not measure.
                self.chat_bytes = super::chat::ChatBytes::default();
                return Err(error.into());
            }
        };
        self.chat_dropped += dropped;
        self.end_notice = end_notice;
        for read in self.chat_read.values_mut() {
            *read = read.saturating_sub(dropped);
        }
        if archived && let Some(s) = next.game() {
            let (sender, receiver) = tokio::sync::oneshot::channel();
            self.store.refresh_background(s.clone(), sender);
            let names = s
                .players
                .iter()
                .filter_map(|p| Some((p.id?, p.name.clone())))
                .collect();
            self.queued_achievements.push((receiver, names));
        }
        let became_replay = self.table.is_live() && next.is_replay();
        self.install(next);
        for a in self.attendees.values_mut() {
            if became_replay {
                a.spectator = true;
                a.shadow = None;
            }
            if let Some(shadow) = self.table.shadows.get(&a.session.user) {
                a.shadow = *shadow;
            }
        }
        Ok(outcome)
    }
    /// Wakes the cleanup when a session that the table just added is not active any more. The
    /// user's connection can be replaced while the table saves the join. The hub did not tell the
    /// table about the new connection, because the table did not list the user yet. Without the
    /// cleanup, the user would keep the seat with no time limit.
    pub(super) fn wake_cleanup_for(&self, session: &Session) {
        if !session.active() {
            self.cleanup.notify_one();
        }
    }
    /// Makes `session` attend the table, in place of any earlier attendance of its user. Returns
    /// the effects that show the new attendance.
    pub(super) fn attend(
        &mut self,
        session: &Arc<Session>,
        spectator: bool,
        shadow: Option<PlayerIndex>,
    ) -> Effects {
        let reviewing_since = self.reviewing_since(session.user);
        let replaced = self.attendees.insert(
            session.user,
            Attendance::new(session.clone(), spectator, shadow, reviewing_since),
        );
        self.wake_cleanup_for(session);
        if let Some(absent) = self.replay_absent() {
            *absent = None;
        }
        let mut e = self.effects();
        // The new attendance does not type yet, so the others stop showing that the user types.
        if let Some(replaced) = &replaced {
            self.departed_typing_messages(&mut e, replaced);
        }
        e
    }
    pub(super) async fn initialize(
        &mut self,
        s: Arc<Session>,
        warnings: Vec<String>,
    ) -> CommandResult<()> {
        if let Some(absent) = self.absent_players() {
            absent.remove(&s.user);
        }
        let replay = self.table.is_replay();
        if replay {
            let mut next = self.candidate();
            next.shadows.insert(s.user, None);
            self.persist(next).await?;
        }
        let mut e = self.attend(&s, replay, None);
        if self.table.is_pregame() {
            self.pregame_messages(&mut e);
            e.enter(s.clone(), Status::Pregame, TableStage::Pregame);
            self.chat_history(&mut e, &s)?;
        } else {
            e.enter(s.clone(), self.replay_status(), TableStage::Replay);
        }
        for warning in warnings {
            e.messages.push((
                s.clone(),
                frame(hanabi_protocol::event::WARNING, Notice::new(warning)),
            ));
        }
        self.publish(e).await
    }
    pub(super) async fn run(
        mut self,
        mut receiver: mpsc::Receiver<TableCommand>,
        initial: Option<(Arc<Session>, Vec<String>, RequestReply)>,
    ) {
        let mut pending = Pending::default();
        if initial.is_none() && self.table.is_pregame() {
            let pool = self.store.lobby_reads.clone();
            let users = self.table.seated_users().collect::<Vec<_>>();
            pending.start(
                async move {
                    Completed::GameCounts(
                        crate::database::normal_game_counts(&pool, &users)
                            .await
                            .map(|counts| (users, counts)),
                    )
                },
                None,
            );
        }
        if let Some((session, warnings, reply)) = initial {
            let result = self.initialize(session, warnings).await;
            let _ = reply.send(result.map(|()| None));
        }
        // Recovered tables start their reconnection grace and catch up on missed deadlines.
        if self.store.check_state().is_ok() {
            self.run_timers().await;
        }
        loop {
            if self.retired {
                break;
            }
            let timer = self.next_timer();
            tokio::select! {
                (completed, reply) = pending.next() => {
                    let result = self.complete(completed).await;
                    match reply {
                        Some(reply) => {
                            let _ = reply.send(result.map(|()| None));
                        }
                        None => {
                            if let Err(error) = result {
                                tracing::warn!("Table {} background work failed: {error}", self.table.id);
                            }
                        }
                    }
                }
                command = receiver.recv() => match command {
                    None => break,
                    Some(TableCommand::Drain(reply)) => {
                        let _ = reply.send(self.drain().await.map_err(anyhow::Error::from));
                        break;
                    }
                    Some(TableCommand::Client { session, blocks, command, reply }) => {
                        match self.client(session, &blocks, command).await {
                            Ok(Started::Work(work)) => pending.start(work, Some(reply)),
                            Ok(Started::Done(data)) => {
                                let _ = reply.send(Ok(data));
                            }
                            Err(error) => {
                                let _ = reply.send(Err(error));
                            }
                        }
                    }
                },
                () = self.cleanup.notified() => {
                    self.run_cleanup().await;
                }
                () = async { tokio::time::sleep_until(timer.expect("scheduled timer").into()).await }, if timer.is_some() => {
                    self.run_timers().await;
                }
            }
            for (receiver, names) in self.queued_achievements.drain(..) {
                pending.start(
                    async move {
                        Completed::Achievements {
                            unlocked: receiver.await.unwrap_or_default(),
                            names,
                        }
                    },
                    None,
                );
            }
        }
        pending.close();
        // The flag is set before the mailbox closes, so whoever finds the mailbox closed can tell
        // a table that retired from a table that crashed.
        if self.retired {
            self.retired_flag
                .store(true, std::sync::atomic::Ordering::Release);
        }
        receiver.close();
        while let Some(command) = receiver.recv().await {
            match command {
                TableCommand::Drain(reply) => {
                    let _ = reply.send(if self.retired {
                        Ok(())
                    } else {
                        self.store.check_state()
                    });
                }
                TableCommand::Client { reply, .. } => {
                    let _ = reply.send(Err(rejection!("{}", super::TABLE_CLOSED)));
                }
            }
        }
    }
    /// Applies work that finished outside the table's loop.
    async fn complete(&mut self, completed: Completed) -> CommandResult<()> {
        match completed {
            Completed::GameCounts(result) => self.apply_game_counts(result).await,
            Completed::Achievements { unlocked, names } => {
                self.announce_achievements(&unlocked, &names).await
            }
            Completed::Discovery {
                discovery,
                selected,
            } => {
                self.discovering = false;
                self.finish_discovery(discovery, selected).await
            }
            Completed::Password {
                session,
                blocks,
                hash,
                valid,
            } => {
                self.finish_password_check(session, &blocks, hash, valid)
                    .await
            }
            Completed::Restart {
                session,
                hide,
                stats,
            } => self.finish_restart(session, hide, stats).await,
        }
    }
    /// Updates the cached game totals of pregame players after a recovery.
    async fn apply_game_counts(
        &mut self,
        result: Result<(Vec<UserId>, BTreeMap<UserId, i64>)>,
    ) -> CommandResult<()> {
        let (users, counts) = result?;
        let mut next = self.candidate();
        if next.set_game_counts(&users, &counts)? {
            self.persist(next).await?;
            let mut effects = self.effects();
            self.pregame_messages(&mut effects);
            self.publish(effects).await?;
        }
        Ok(())
    }
    /// Saves the table for a graceful stop, giving timed games their maintenance allowance once.
    async fn drain(&mut self) -> CommandResult<()> {
        // Viewers reconnect to the restored replay, which starts their review time again.
        let now = Instant::now();
        self.restart_review(now, self.table.is_replay().then_some(now));
        let mut next = self.candidate();
        if let Some(s) = next.game_mut()
            && s.game.end.is_none()
            && s.game.options.time_control.is_some()
            && !s.maintenance_applied
        {
            for clock in &mut s.clocks {
                *clock += MAINTENANCE_CLOCK_ALLOWANCE_SECONDS * MS_PER_SECOND;
            }
            s.maintenance_applied = true;
        }
        self.persist(next).await
    }
    pub(super) async fn cleanup(&mut self, now: Instant) -> CommandResult<()> {
        self.store.check_state()?;
        let before = self.attendees.len();
        let departed = self
            .attendees
            .extract_if(|_, a| !a.session.active())
            .collect::<Vec<_>>();
        let empty = self.attendees.is_empty();
        if let Some(absent) = self.replay_absent() {
            if empty {
                if now >= *absent.get_or_insert(now + REPLAY_RECONNECT_GRACE) {
                    self.credit_review(departed.iter().map(|(_, a)| a), now);
                    return self.retire().await;
                }
            } else {
                *absent = None;
            }
        }
        let mut leader = None;
        let leader_due = self.leader_away_until.is_some_and(|until| now >= until);
        if before != self.attendees.len() || leader_due {
            let mut next = self.candidate();
            leader = self.present_leader(&mut next, None, now);
            if leader.is_some()
                && let Err(error) = self.persist(next).await
            {
                // The departed attendees stay until the save succeeds, so that the retry gives the
                // replay a new leader and sends the messages about them.
                self.attendees.extend(departed);
                return Err(error);
            }
        }
        self.credit_review(departed.iter().map(|(_, a)| a), now);
        for (id, _) in &departed {
            tracing::info!("Account {id} left the table: its connection closed.");
        }
        if before != self.attendees.len() || leader.is_some() {
            let mut e = self.effects();
            if let Some(owner) = leader {
                self.leader_messages(&mut e, &owner, None);
            }
            for (_, a) in &departed {
                self.departed_typing_messages(&mut e, a);
            }
            // A game in progress shows who is away with its connections, and a pregame with its
            // players. (A pregame can also have fewer players than a game.)
            match self.table.phase {
                Phase::Live { .. } => self.add_all(
                    &mut e,
                    hanabi_protocol::event::CONNECTIONS,
                    self.connections(),
                ),
                Phase::Pregame { .. } => self.pregame_messages(&mut e),
                Phase::Replay { .. } => {}
            }
            self.spectator_messages(&mut e);
            self.publish(e).await?;
        }
        self.cleanup_pregame(now).await
    }
    pub(super) async fn cleanup_pregame(&mut self, now: Instant) -> CommandResult<()> {
        let Phase::Pregame { players, .. } = &self.table.phase else {
            self.seated_in_lobby.clear();
            return Ok(());
        };
        self.seated_in_lobby
            .retain(|id, session| session.active() && players.iter().any(|p| p.is(*id)));
        let absent = players
            .iter()
            .filter_map(|p| p.id)
            .filter(|id| {
                !self.seated_in_lobby.contains_key(id)
                    && !self
                        .attendees
                        .get(id)
                        .is_some_and(|a| !a.spectator && a.session.active())
            })
            .collect::<HashSet<_>>();
        let Some(absent_until) = self.absent_players() else {
            return Ok(());
        };
        absent_until.retain(|id, _| absent.contains(id));
        for id in absent {
            // Recovered pregames also get a fresh grace period for reconnecting clients.
            absent_until
                .entry(id)
                .or_insert(now + PREGAME_RECONNECT_GRACE);
        }
        let removed = absent_until
            .iter()
            .filter(|(_, deadline)| now >= **deadline)
            .map(|(id, _)| *id)
            .collect::<HashSet<_>>();
        if removed.is_empty() {
            return Ok(());
        }
        let mut next = self.candidate();
        let notices = remove_pregame_players(&mut next, &removed, true);
        if next.players().is_empty() {
            return self.retire().await;
        }
        self.persist(next).await?;
        if let Some(absent) = self.absent_players() {
            absent.retain(|id, _| !removed.contains(id));
        }
        let mut effects = self.effects();
        self.pregame_messages(&mut effects);
        self.spectator_messages(&mut effects);
        for message in notices {
            self.add_chat(&mut effects, &message);
        }
        self.publish(effects).await
    }
    pub(super) fn connections(&self) -> hanabi_protocol::Connections {
        hanabi_protocol::Connections {
            table_id: self.table.id,
            connections: self
                .table
                .players()
                .iter()
                .map(|p| {
                    p.id.and_then(|id| self.attendees.get(&id))
                        .is_some_and(|a| a.loaded && !a.spectator && a.session.active())
                })
                .collect(),
        }
    }
    pub(super) fn card_identities(s: &Snapshot) -> Vec<hanabi_protocol::CardIdentity> {
        s.game
            .identities()
            .iter()
            .map(|card| hanabi_engine::card_identity(card.suit_index, card.rank))
            .collect()
    }
    pub(super) fn clock(&self) -> CommandResult<hanabi_protocol::Clock> {
        let s = self
            .table
            .game()
            .context("A clock was read without a game")?;
        let now = Timers::of(s, self.table.is_live(), self.elapsed_ms());
        let live = self.table.is_live() && s.game.end.is_none();
        let mut times = s.clocks.clone();
        times[s.game.active_player_index] = now.active_clock;
        Ok(hanabi_protocol::Clock {
            table_id: self.table.id,
            clock: hanabi_protocol::ClockState {
                player_times_ms: times
                    .into_iter()
                    .map(hanabi_protocol::PlayerClock::saturating)
                    .collect(),
                current_player_index: live
                    .then(|| PlayerIndex::new(s.game.active_player_index))
                    .flatten(),
                turn_elapsed_ms: hanabi_protocol::Milliseconds::saturating(
                    if !live || s.paused() {
                        0
                    } else {
                        now.turn_elapsed
                    },
                ),
                turn_times_ms: s
                    .game
                    .turn_times()
                    .iter()
                    .map(|&time| hanabi_protocol::Milliseconds::saturating(time))
                    .collect(),
            },
        })
    }
    /// Runs a client command. A command that waits for slow work, such as a database read or a
    /// password check, only starts here: it returns the work, which the table runs while it answers
    /// other commands, and `complete` finishes the command.
    async fn client(
        &mut self,
        session: Arc<Session>,
        blocks: &Blocks,
        command: Command,
    ) -> CommandResult<Started> {
        ensure_or_reject!(session.active(), "Stale session or unavailable authority.");
        // A game that ran out of time ends before the command runs, so the command sees the end.
        if self.table.is_live()
            && self
                .timers()
                .is_some_and(|t| t.idle_remaining == 0 || t.timed_out())
        {
            self.tick().await?;
        }
        if let Command::Client(message) = &command {
            let work = match &**message {
                // Outside of the pregame, `chat_command` refuses the search.
                ClientRequest::Chat(r) => (is_variant_discovery(&r.text)
                    && self.table.is_pregame())
                .then(|| self.start_discovery(session.clone()).map(FutureExt::boxed)),
                ClientRequest::TableJoin(r) => self
                    .start_password_check(&session, blocks, r)
                    .map(|work| Ok(work.boxed())),
                ClientRequest::TableRestart(r) => self
                    .start_restart(&session, r.start_now)
                    .transpose()
                    .map(|work| work.map(FutureExt::boxed)),
                _ => None,
            };
            if let Some(work) = work {
                return work.map(Started::Work);
            }
        }
        self.command(session, blocks, command)
            .await
            .map(Started::Done)
    }
    async fn command(
        &mut self,
        session: Arc<Session>,
        blocks: &BTreeSet<UserId>,
        command: Command,
    ) -> CommandResult<Option<ReplyData>> {
        let message = match command {
            Command::Client(message) => *message,
            Command::Reconnected => {
                self.keep_lobby_seat(session);
                return Ok(None);
            }
        };
        let Some((_, request)) = route(&message).table() else {
            bail_internal!("Unsupported table command: {}", message.name());
        };
        let done = match request {
            // A join to a table with a password starts its password check in `client` instead.
            TableRequest::TableJoin => self.join(session, blocks, None).await,
            TableRequest::TableReattend => self.reattend(session, blocks, false, None).await,
            TableRequest::TableSpectate(r) => {
                self.reattend(
                    session,
                    blocks,
                    true,
                    r.shadowing_player_index
                        .and_then(|seat| PlayerIndex::new(usize::from(seat))),
                )
                .await
            }
            TableRequest::TableUnattend => self.leave(session, false).await,
            TableRequest::TableLeave => self.leave(session, true).await,
            TableRequest::GameInitLoad => return self.info(session, GameInfo::Init).await,
            TableRequest::GameStateLoad => {
                self.info(session.clone(), GameInfo::State).await?;
                if let Some(a) = self.attendees.get_mut(&session.user) {
                    a.synced = true;
                }
                Ok(())
            }
            TableRequest::GameLoaded => {
                self.ensure_attending(&session)?;
                let mut next = self.candidate();
                let mut starts_clock = false;
                if let Phase::Live { snapshot: s, .. } = &mut next.phase
                    && s.game.end.is_none()
                    && s.players[s.game.active_player_index].is(session.user)
                {
                    starts_clock = !s.timer_started;
                    s.timer_started = true;
                }
                // Loading usually changes nothing durable; only starting the clock needs saving.
                if starts_clock {
                    self.persist(next).await?;
                } else {
                    self.apply_without_checkpoint(next)?;
                }
                if let Some(a) = self.attendees.get_mut(&session.user) {
                    a.loaded = true;
                }
                let mut e = self.effects();
                if self.table.is_live() {
                    self.add_all(
                        &mut e,
                        hanabi_protocol::event::CONNECTIONS,
                        self.connections(),
                    );
                    self.add_all(&mut e, hanabi_protocol::event::CLOCK, self.clock()?);
                }
                self.publish(e).await
            }
            TableRequest::Chat(r) => self.chat(session, &r.text).await,
            TableRequest::ChatRead => self.chat_read(&session),
            TableRequest::ChatTyping => self.chat_typing(&session).await,
            TableRequest::TableVariantPick(r) => self.pick_variant(session, r).await,
            TableRequest::TableSetOwner(r) => self.leader(session, r.user_id).await,
            // The rest depend on the table's phase.
            TableRequest::Phase(request) => match self.table.phase {
                Phase::Pregame { .. } => self.pregame_command(session, request).await,
                Phase::Live { .. } => self.live_command(session, request).await,
                Phase::Replay { .. } => self.replay_command(session, request).await,
            },
        };
        done.map(|()| None)
    }
    pub(super) async fn allocation(&self) -> CommandResult<Allocation> {
        request(&self.hub, HubCommand::Allocate).await?
    }
    /// Holds the seats of the human `players`, who move from this table to a new game, until the
    /// game's table publishes them.
    pub(super) async fn reserve_seats(&self, players: &[Player]) -> CommandResult<SeatReservation> {
        let users = players
            .iter()
            .filter(|p| !p.bot)
            .filter_map(|p| p.id)
            .collect();
        request(&self.hub, |reply| HubCommand::ReserveSeats {
            users,
            from: self.table.id,
            reply,
        })
        .await?
    }
    pub(super) async fn tick(&mut self) -> CommandResult<()> {
        self.cleanup(Instant::now()).await?;
        if self.retired {
            return Ok(());
        }
        let mut expired = vec![];
        for a in self.attendees.values_mut() {
            if a.typing_until.is_some_and(|t| Instant::now() >= t) {
                a.typing_until = None;
                expired.push((a.session.user, a.session.name.clone()));
            }
        }
        if !expired.is_empty() {
            let mut e = self.effects();
            for (id, name) in expired {
                self.typing_messages(&mut e, id, &name, false);
            }
            self.publish(e).await?;
        }
        if self.table.is_pregame() {
            return Ok(());
        }
        let timers = self
            .timers()
            .context("A game's timers were read without a game")?;
        if self.table.is_replay() {
            if timers.idle_remaining == 0 {
                return self.retire().await;
            }
            return Ok(());
        }
        if self.table.game().is_some_and(|s| s.game.end.is_some()) {
            return Ok(());
        }
        let idle = timers.idle_remaining == 0;
        // Warn the table once before the game ends for inactivity. `install` lets the warning be
        // sent again after a turn or an idle reset restarts the timer.
        if timers.idle_remaining <= IDLE_WARNING_MS
            && !idle
            // Marks the table warned, and goes on only if it was not before.
            && self
                .idle_warned()
                .is_some_and(|warned| !std::mem::replace(warned, true))
        {
            let idle_remaining_ms =
                hanabi_protocol::Milliseconds::saturating(timers.idle_remaining);
            let mut e = self.effects();
            self.add_all(
                &mut e,
                hanabi_protocol::event::IDLE_WARNING,
                IdleWarning {
                    table_id: self.table.id,
                    idle_remaining_ms,
                },
            );
            self.publish(e).await?;
        }
        let timeout = timers.timed_out();
        if idle || timeout {
            let mut next = self.candidate();
            let s = game_mut(&mut next)?;
            let active = s.game.active_player_index;
            let from = s.game.events.len();
            if timeout {
                s.clocks[active] = 0;
            }
            s.game.terminate(
                active,
                if idle {
                    EndCondition::IdleTimeout
                } else {
                    EndCondition::Timeout
                },
                (!idle).then_some(active),
                None,
                Some(s.completion_timing()?),
            )?;
            self.persist_turn(next, from).await?;
            // The game is now a replay. When no one is at the table, the time that an empty replay
            // stays open starts now. The cleanup above ran before the game ended.
            self.cleanup(Instant::now()).await?;
        }
        Ok(())
    }
    /// Removes the table. If the removal fails, the table stays as it was, and the timed work
    /// that asked for it tries again.
    pub(super) async fn retire(&mut self) -> CommandResult<()> {
        self.store
            .remove(self.table.id, self.saved.revision)
            .await?;
        // A replay that closes for being idle does not count the idle time.
        let now = Instant::now();
        let until = if self.timers().is_some_and(|t| t.idle_remaining == 0) {
            now.checked_sub(Duration::from_millis(idle_timeout_ms().unsigned_abs()))
                .unwrap_or(now)
        } else {
            now
        };
        self.restart_review(until, None);
        let mut e = self.effects();
        for a in self.audience() {
            e.leave(a.session.clone());
        }
        self.publish(e).await?;
        self.report_retired().await
    }
    /// Tells the hub that the table retired, and ends the table's loop.
    pub(super) async fn report_retired(&mut self) -> CommandResult<()> {
        self.hub.send(HubCommand::Retire(self.table.id)).await?;
        self.retired = true;
        Ok(())
    }
}
