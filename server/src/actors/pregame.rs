use super::request;
use super::table::wrong_phase;
use super::{
    Allocation, Effects, HubCommand, Status, TableActor,
    chat::{ShownNotice, push_chat, server_chat, shown_notice, table_notice},
    setup::{option_changes, options_suggestion, requested_extra, table_name, table_options},
};
use crate::errors::CommandResult;
use crate::errors::OrReject;
use crate::routing::PhaseRequest;
use crate::{
    game::{Game, Options},
    model::{ExtraOptions, MS_PER_SECOND, Phase, Player, Snapshot, TableSnapshot},
    transport::{Session, frame},
};
use anyhow::Context;
use hanabi_engine::{GameSetup, Interpretation};
use hanabi_protocol::PlayerIndex;
use hanabi_protocol::UserId;
use hanabi_protocol::{Chat, MAX_TABLE_NAME_LENGTH, MIN_PLAYERS, TableJoined, TableStage};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
};
use time::OffsetDateTime;

/// Appended to the name of a table that a split creates.
const SPLIT_SUFFIX: &str = " (split)";
/// The number of groups that the split command divides a pregame into: the players who stay and
/// those who move to a new table.
const SPLIT_GROUPS: usize = 2;

/// Posts that a pregame has a new owner.
pub(super) fn new_owner_notice(table: &mut TableSnapshot, name: &str) -> Option<Chat> {
    table_notice(table, &format!("{name} is the new table owner."))
}

/// Removes players from a pregame. With `announce`, posts that they left, and who the new owner is.
pub(super) fn remove_pregame_players(
    table: &mut TableSnapshot,
    removed: &HashSet<UserId>,
    announce: bool,
) -> Vec<Chat> {
    let Phase::Pregame { players, .. } = &mut table.phase else {
        return vec![];
    };
    let names = players
        .iter()
        .filter(|p| p.id.is_some_and(|id| removed.contains(&id)))
        .map(|p| p.name.clone())
        .collect::<Vec<_>>();
    if names.is_empty() {
        return vec![];
    }
    players.retain(|p| !p.id.is_some_and(|id| removed.contains(&id)));
    let Some(first) = players.first() else {
        return vec![];
    };
    let new_owner = (!players.iter().any(|p| p.is(table.owner.user_id))).then(|| first.clone());
    if let Some(owner) = new_owner.as_ref().and_then(|owner| owner.user_ref().ok()) {
        table.owner = owner;
    }
    for id in removed {
        table.shadows.remove(id);
    }
    if !announce {
        return vec![];
    }
    let mut notices = names
        .into_iter()
        .filter_map(|name| table_notice(table, &format!("{name} left the game.")))
        .collect::<Vec<_>>();
    if let Some(owner) = new_owner {
        notices.extend(new_owner_notice(table, &owner.name));
    }
    notices
}

impl TableActor {
    /// Runs a command that only a pregame accepts.
    pub(super) async fn pregame_command(
        &mut self,
        session: Arc<Session>,
        request: PhaseRequest<'_>,
    ) -> CommandResult<()> {
        use PhaseRequest as P;
        match request {
            P::TableStart(r) => {
                let players = self.table.players();
                // A start based on a stale view of the table does nothing.
                let ids = &r.intended_player_ids;
                if ids.len() != players.len()
                    || players
                        .iter()
                        .any(|p| !p.id.is_some_and(|id| ids.contains(&id)))
                {
                    return Ok(());
                }
                self.start(session).await
            }
            P::TableUpdate(r) => self.update(session, r).await,
            P::TableTerminate => {
                ensure_or_reject!(
                    self.attending(&session) && session.user == self.table.owner.user_id,
                    "Only the owner can terminate."
                );
                self.retire().await
            }
            P::TableTerminateVote(_)
            | P::PlayerAction(_)
            | P::Pause(_)
            | P::PauseQueue(_)
            | P::IdleReset
            | P::Note(_)
            | P::Tag(_)
            | P::ReplayAction(_)
            | P::TableRestart
            | P::TableRestartDecline(_) => Err(wrong_phase(request)),
        }
    }
    async fn update(
        &mut self,
        session: Arc<Session>,
        request: &hanabi_protocol::TableUpdateRequest,
    ) -> CommandResult<()> {
        ensure_or_reject!(self.attending(&session), "You must attend this table.");
        self.seat(&session)?;
        let settings =
            crate::variants::requested_settings(&self.store.primary, &request.settings).await?;
        let options = table_options(&settings.options)?;
        let name = table_name(&settings.name)?;
        let max_players = usize::from(settings.max_players);
        let extra = requested_extra(&settings)?;
        options.variant()?;
        let changes = option_changes(&self.table, &options, &name, max_players, &extra);
        if session.user != self.table.owner.user_id {
            ensure_or_reject!(!changes.is_empty(), "There are no new options proposed.");
            let notice = format!("{} proposes the following options:{changes}", session.name);
            return self
                .suggest_settings(&session, &notice, &options, &name, max_players, &extra)
                .await;
        }
        // The owner submitted the dialog without changing anything.
        if changes.is_empty() {
            return Ok(());
        }
        let notice = format!("{} has changed game options.", session.name);
        self.apply_settings(&session, options, name, max_players, extra, &notice)
            .await
    }
    /// Posts `notice` in the chat for `session`, which is not the table's owner and wants these
    /// settings. The owner gets the settings, so that the client can offer to apply them.
    pub(super) async fn suggest_settings(
        &mut self,
        session: &Session,
        notice: &str,
        options: &Options,
        name: &str,
        max_players: usize,
        extra: &ExtraOptions,
    ) -> CommandResult<()> {
        // A suggestion is a message in the table's chat, which a muted user cannot write to.
        ensure_or_reject!(
            !crate::accounts::is_muted(&self.store.primary, &session.ip).await?,
            "{}",
            super::MUTED
        );
        // A suggestion is a message from its player, so it counts like one.
        self.charge_chat(session.user)?;
        let message = server_chat(self.table.id, notice);
        let mut next = self.candidate();
        push_chat(&mut next, [(None, message.clone())])?;
        self.persist(next).await?;
        let mut e = self.effects();
        self.add_chat(&mut e, &message);
        if let Some(owner) = self
            .attendees
            .get(&self.table.owner.user_id)
            .filter(|a| self.attending(&a.session))
        {
            let suggestion = options_suggestion(self.table.id, options, name, max_players, extra);
            e.messages.push((
                owner.session.clone(),
                frame(
                    hanabi_protocol::event::TABLE_SETTINGS_SUGGESTION,
                    suggestion,
                ),
            ));
        }
        self.publish(e).await
    }
    /// Sets the table's settings, which its owner `session` changes, and posts `notice` in the
    /// chat. The players past the new limit leave.
    pub(super) async fn apply_settings(
        &mut self,
        session: &Session,
        options: Options,
        name: String,
        max_players: usize,
        extra: ExtraOptions,
        notice: &str,
    ) -> CommandResult<()> {
        let variant = options.variant()?;
        let announce = self.charge_notice(session.user);
        let mut next = self.candidate();
        next.name = name;
        next.options = options;
        next.max_players = max_players;
        next.extra = extra;
        let message = if announce {
            table_notice(&mut next, notice)
        } else {
            None
        };
        // The owner sits first, so the players past the new limit never include them.
        let removed = next
            .players()
            .iter()
            .skip(max_players)
            .filter_map(|p| p.id)
            .collect::<HashSet<_>>();
        let notices = remove_pregame_players(&mut next, &removed, announce);
        let Phase::Pregame { players, .. } = &mut next.phase else {
            bail_internal!("A pregame command ran outside a pregame.");
        };
        crate::stats::refresh_players(&self.store.primary, players, variant.id).await?;
        ensure_or_reject!(
            session.active(),
            "Session changed while refreshing table options."
        );
        self.persist(next).await?;
        let mut e = self.effects();
        for id in &removed {
            if let Some(a) = self.attendees.remove(id) {
                self.departed_typing_messages(&mut e, &a);
                e.leave(a.session);
            }
        }
        self.pregame_messages(&mut e);
        for notice in message.iter().chain(&notices) {
            self.add_chat(&mut e, notice);
        }
        self.publish(e).await
    }
    pub(super) async fn start(&mut self, session: Arc<Session>) -> CommandResult<()> {
        ensure_or_reject!(
            self.attending(&session) && session.user == self.table.owner.user_id,
            "Only the attended owner can start."
        );
        let (next, notice) = self.started(self.candidate(), &session).await?;
        self.persist(next).await?;
        self.read_start_notice(notice.as_ref());
        let mut e = self.effects();
        self.start_messages(&mut e);
        self.publish(e).await
    }
    /// Starts the game of pregame table `next`, which `session`, its owner, starts. Returns the
    /// table with its game, for the caller to save, and the notice that it posted in the chat,
    /// which gives the time of the start.
    pub(super) async fn started(
        &self,
        mut next: TableSnapshot,
        session: &Session,
    ) -> CommandResult<(TableSnapshot, Option<ShownNotice>)> {
        let players = next.players();
        ensure_or_reject!(
            hanabi_protocol::is_player_count(players.len()),
            "You need at least {MIN_PLAYERS} players."
        );
        let mut players = players.to_vec();
        let variant = next.options.variant()?;
        let prefix = crate::game::seed_prefix(players.len(), variant.id);
        let seed = match &next.extra.set_seed_suffix {
            None => self.store.next_seed(&players, prefix).await?,
            Some(suffix) => prefix + suffix,
        };
        let game_id = self.store.reserve().await?;
        let deck = hanabi_engine::prepare_deck_and_players(variant, &seed, &mut players);
        ensure_or_reject!(session.active(), "Owner disconnected during start.");
        let mut options = next.options.clone();
        options.num_players = players.len();
        let game = Game::replay(
            GameSetup {
                options: options.clone(),
                player_names: players.iter().map(|p| p.name.clone()).collect(),
                seed: Some(seed),
                deck: Some(deck),
                interpretation: Interpretation::Live,
            },
            &[],
        )?;
        let n = players.len();
        let snapshot = Snapshot {
            created: next.created,
            clocks: vec![
                options
                    .time_control
                    .map_or(0, |time| time.base_seconds.get() * MS_PER_SECOND);
                n
            ],
            ..Snapshot::new(
                next.id,
                Some(game_id),
                next.owner.user_id,
                next.name.clone(),
                players,
                game,
            )
        };
        next.options = options;
        next.phase = Phase::Live {
            snapshot: Box::new(snapshot),
            runtime: crate::model::LiveRuntime::default(),
        };
        let notice = shown_notice(
            &mut next,
            &format!("{} started the game.", session.name),
            self.chat_dropped,
        );
        Ok((next, notice))
    }
    /// Marks a saved start notice as read for the users who had read all of the chat before it.
    /// The audience loads the game again, with its chat, so they need no chat message.
    pub(super) fn read_start_notice(&mut self, notice: Option<&ShownNotice>) {
        if let Some(notice) = notice {
            self.read_shown_notice(notice);
        }
    }
    /// Tells the audience that the game started. Each attendee loads it again.
    pub(super) fn start_messages(&mut self, e: &mut Effects) {
        for a in self.attendees.values_mut() {
            a.loaded = false;
            a.synced = false;
        }
        for a in self.audience() {
            e.statuses.push((
                a.session.clone(),
                if a.spectator {
                    Status::Spectating
                } else {
                    Status::Playing
                },
                Some(self.table.id),
            ));
            e.messages.push((
                a.session.clone(),
                frame(
                    hanabi_protocol::event::TABLE_JOINED,
                    TableJoined {
                        table_id: self.table.id,
                        stage: TableStage::JustStarted,
                    },
                ),
            ));
        }
    }
    pub(super) async fn transfer(
        &mut self,
        source: TableSnapshot,
        destination: TableSnapshot,
        mut allocation: Allocation,
        moving: Vec<(Arc<Session>, bool, Option<PlayerIndex>)>,
        retire: bool,
        notices: Vec<Chat>,
    ) -> CommandResult<()> {
        let humans = destination
            .players()
            .iter()
            .filter(|p| !p.bot)
            .filter_map(|p| p.id)
            .collect::<Vec<_>>();
        let reservation = request(&self.hub, |reply| HubCommand::ReserveSeats {
            users: humans,
            from: self.table.id,
            reply,
        })
        .await??;
        allocation.reservation = Some(reservation);
        // The source and its new table change in one commit.
        let destination_saved = self
            .persist_with(
                source,
                crate::store::Commit {
                    retire,
                    spawn: Some(&destination),
                    ..crate::store::Commit::default()
                },
            )
            .await?
            .spawn
            .context("Missing the split table's revision")?;
        allocation.revision = destination_saved.revision;
        allocation.preserve();
        let mut effects = self.effects();
        let departed = moving
            .iter()
            .filter_map(|(session, _, _)| self.attendees.remove(&session.user))
            .collect::<Vec<_>>();
        for a in departed {
            self.departed_typing_messages(&mut effects, &a);
            effects.leave(a.session);
        }
        // The players who returned to the lobby keep their seats at the new table.
        let seated = destination.players();
        let seated_in_lobby = self
            .seated_in_lobby
            .iter()
            .filter(|(id, _)| seated.iter().any(|p| p.is(**id)))
            .map(|(id, session)| (*id, session.clone()))
            .collect::<HashMap<_, _>>();
        self.seated_in_lobby
            .retain(|id, _| !seated_in_lobby.contains_key(id));
        if retire {
            // No one is left to play, so the spectators leave too.
            for a in self.attendees.drain() {
                effects.leave(a.1.session);
            }
        }
        self.pregame_messages(&mut effects);
        for notice in &notices {
            self.add_chat(&mut effects, notice);
        }
        self.publish(effects).await?;
        if retire {
            self.hub.send(HubCommand::Retire(self.table.id)).await?;
            self.retired = true;
        }
        self.hub
            .send(HubCommand::Spawn {
                table: Box::new(destination),
                saved: destination_saved,
                allocation,
                attendees: moving,
                seated_in_lobby,
            })
            .await?;
        Ok(())
    }
    pub(super) async fn split(
        &mut self,
        session: Arc<Session>,
        args: &[&str],
        automatic: bool,
    ) -> CommandResult<()> {
        ensure_or_reject!(
            self.attending(&session) && session.user == self.table.owner.user_id,
            "Only the owner can split."
        );
        let Phase::Pregame { players, .. } = &self.table.phase else {
            reject!("Split requires a pregame.");
        };
        let selected = if automatic {
            ensure_or_reject!(
                players.len() >= SPLIT_GROUPS,
                "At least {SPLIT_GROUPS} players required."
            );
            let mut sorted = players.clone();
            sorted.sort_by_key(|p| std::cmp::Reverse(p.stats.num_games));
            let mid = sorted.len() / SPLIT_GROUPS;
            if sorted[..mid].iter().any(|p| p.is(self.table.owner.user_id)) {
                sorted[mid..].to_vec()
            } else {
                sorted[..mid].to_vec()
            }
        } else {
            ensure_or_reject!(!args.is_empty(), "Expected /split [username] ...");
            let mut selected = vec![];
            for name in args {
                let player = players
                    .iter()
                    .find(|p| {
                        crate::accounts::normalize_string(&p.name)
                            == crate::accounts::normalize_string(name)
                    })
                    .or_reject("Unknown split player.")?;
                ensure_or_reject!(
                    !selected.iter().any(|p: &Player| p.id == player.id),
                    "Duplicate split player."
                );
                selected.push(player.clone());
            }
            selected
        };
        ensure_or_reject!(
            !selected.is_empty() && selected.len() <= self.table.max_players,
            "Invalid split size."
        );
        let selected_ids = selected.iter().filter_map(|p| p.id).collect::<HashSet<_>>();
        let allocation = self.allocation().await?;
        ensure_or_reject!(session.active(), "Owner changed while splitting.");
        let mut source = self.candidate();
        let Phase::Pregame { players, .. } = &mut source.phase else {
            bail_internal!("A pregame command ran outside a pregame.");
        };
        players.retain(|p| !p.id.is_some_and(|id| selected_ids.contains(&id)));
        let new_owner = players
            .first()
            .filter(|_| selected_ids.contains(&source.owner.user_id))
            .cloned();
        let retire = players.is_empty();
        if let Some(owner) = &new_owner {
            source.owner = owner.user_ref()?;
        }
        for id in &selected_ids {
            source.shadows.remove(id);
        }
        let names = join_names(&selected.iter().map(|p| p.name.as_str()).collect::<Vec<_>>());
        let mut notices = vec![];
        if !retire {
            notices.extend(table_notice(
                &mut source,
                &format!("{} split {names} into a new lobby.", session.name),
            ));
            if let Some(owner) = new_owner {
                notices.extend(new_owner_notice(&mut source, &owner.name));
            }
        }
        let mut destination = self.table.clone();
        destination.id = allocation.id;
        destination.name = format!(
            "{}{SPLIT_SUFFIX}",
            crate::accounts::truncate_to_max_chars(
                self.table.name.trim(),
                MAX_TABLE_NAME_LENGTH - SPLIT_SUFFIX.len()
            )
        );
        destination.owner = selected[0].user_ref()?;
        destination.created = OffsetDateTime::now_utc();
        destination.phase = Phase::Pregame {
            players: selected,
            kicked: vec![],
            runtime: crate::model::PregameRuntime::default(),
        };
        destination.chat.clear();
        destination.shadows.clear();
        table_notice(
            &mut destination,
            &format!("This lobby was split from: {}", self.table.name),
        );
        let moving = self
            .audience()
            .filter(|a| selected_ids.contains(&a.session.user))
            .map(|a| (a.session.clone(), false, None))
            .collect();
        self.transfer(source, destination, allocation, moving, retire, notices)
            .await
    }
}

/// Joins names into a list for a sentence.
pub(super) fn join_names(names: &[&str]) -> String {
    match names {
        [] => String::new(),
        [name] => (*name).to_owned(),
        [first, second] => format!("{first} and {second}"),
        [rest @ .., last] => format!("{}, and {last}", rest.join(", ")),
    }
}

#[cfg(test)]
mod join_names_tests {
    use super::join_names;

    #[test]
    fn joins_names_with_and() {
        assert_eq!(join_names(&["Bob"]), "Bob");
        assert_eq!(join_names(&["Bob", "Carol"]), "Bob and Carol");
        assert_eq!(
            join_names(&["Bob", "Carol", "Dave"]),
            "Bob, Carol, and Dave"
        );
    }
}
