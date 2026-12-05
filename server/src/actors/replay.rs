use super::request;
use super::table::wrong_phase;
use super::{
    HubCommand, Status, TableActor,
    chat::{private_server_chat, table_notice},
    pending::Completed,
    setup::next_requested_seed,
};
use crate::errors::OrReject;
use crate::errors::{CommandError, CommandResult};
use crate::routing::{PhaseRequest, TagChange};
use crate::{
    model::{ExtraOptions, PendingTag, Phase, Player, Tag, TagEdit, idle_timeout_ms},
    transport::{Outgoing, Session, frame},
};
use anyhow::Context;
use hanabi_protocol::MAX_TABLE_NAME_LENGTH;
use hanabi_protocol::{HypotheticalEvent, MIN_PLAYERS, PregameStats, UserId};
use std::{
    collections::{BTreeMap, HashSet},
    sync::Arc,
};
use time::OffsetDateTime;

/// Removes the moves of a hypothetical's last turn, the way clients go back. Morphs stay, since
/// clients keep them when going back.
pub(super) fn undo_hypothetical_turn(actions: &mut Vec<HypotheticalEvent>) {
    let is_turn = |action: &HypotheticalEvent| matches!(action, HypotheticalEvent::Turn { .. });
    let Some(last_turn) = actions.iter().rposition(is_turn) else {
        return;
    };
    let start = actions[..last_turn]
        .iter()
        .rposition(is_turn)
        .map_or(0, |i| i + 1);
    let mut index = 0;
    actions.retain(|action| {
        let keep = !(start..=last_turn).contains(&index)
            || matches!(
                action,
                HypotheticalEvent::Morph { .. } | HypotheticalEvent::Unmorph { .. }
            );
        index += 1;
        keep
    });
}

impl TableActor {
    /// Runs a command that only a replay accepts.
    pub(super) async fn replay_command(
        &mut self,
        session: Arc<Session>,
        request: PhaseRequest<'_>,
    ) -> CommandResult<()> {
        use PhaseRequest as P;
        match request {
            P::ReplayAction(r) => self.replay_action(session, r).await,
            // A restart starts in `client`, through `start_restart`.
            P::TableRestart => {
                bail_internal!("A restart ran without its statistics.")
            }
            P::TableRestartDecline(r) => self.decline_restart(session, r.declined).await,
            P::Tag(change) => self.tag_message(session, change).await,
            P::IdleReset => self.solo_activity(&session),
            P::TableStart(_)
            | P::TableUpdate(_)
            | P::TableTerminate
            | P::TableTerminateVote(_)
            | P::PlayerAction(_)
            | P::Pause(_)
            | P::PauseQueue(_)
            | P::Note(_) => Err(wrong_phase(request)),
        }
    }
    /// The viewer of a solo replay did something, which restarts its idle timer. Going to another
    /// turn of a solo replay sends the server nothing, so the client reports that the viewer is
    /// there. In a shared replay, only chat and the leader's actions restart the timer.
    fn solo_activity(&mut self, session: &Session) -> CommandResult<()> {
        ensure_or_reject!(
            self.attending(session) && !self.table.visible,
            "You are not in a solo replay."
        );
        let mut next = self.candidate();
        next.game_mut().context("Missing game")?.idle_remaining = idle_timeout_ms();
        // Like arrows and sounds, this only restarts the idle timer, so it skips the durable write.
        self.apply_without_checkpoint(next)
    }
    /// Runs a tag command, which games in progress and replays accept.
    pub(super) async fn tag_message(
        &mut self,
        session: Arc<Session>,
        change: TagChange<'_>,
    ) -> CommandResult<()> {
        let edit = match change {
            TagChange::Add(r) => {
                TagEdit::Add(crate::model::normalize_tag(&r.tag).map_err(CommandError::rejected)?)
            }
            TagChange::Remove(r) => TagEdit::Delete(
                crate::model::normalize_tag(&r.tag).map_err(CommandError::rejected)?,
            ),
        };
        self.tag(session, edit).await
    }
    async fn tag(&mut self, session: Arc<Session>, edit: TagEdit) -> CommandResult<()> {
        ensure_or_reject!(self.attending(&session), "Not attending.");
        let mut next = self.candidate();
        let replay = matches!(next.phase, Phase::Replay { .. });
        let s = next.game_mut().or_reject("No game.")?;
        if replay {
            let game = s
                .game_id
                .or_reject("JSON replays do not have a database game to tag.")?;
            s.tags = crate::archive::tags(&self.store.primary, game)
                .await?
                .or_reject("That game no longer exists in the database.")?;
            ensure_or_reject!(
                self.attending(&session),
                "Tag author is no longer at this table."
            );
        }
        let exists =
            |tags: &[Tag], tag: &str| tags.iter().any(|t| t.user == session.user && t.tag == tag);
        match &edit {
            TagEdit::Add(tag) => {
                ensure_or_reject!(
                    !replay || !exists(&s.tags, tag),
                    "You have already tagged this game with \"{}\".",
                    tag
                );
                // In a live game, a user who adds a tag again keeps one copy of it.
                if !replay {
                    s.tags.retain(|t| t.tag != *tag || t.user != session.user);
                }
                // Spectators can tag a live game too, so a cap keeps tags from filling its
                // checkpoint.
                ensure_or_reject!(
                    s.tags.iter().filter(|t| t.user == session.user).count()
                        < hanabi_protocol::MAX_TAGS_PER_PLAYER,
                    "You cannot add more than {} tags to a game.",
                    hanabi_protocol::MAX_TAGS_PER_PLAYER
                );
                s.tags.push(Tag {
                    user: session.user,
                    tag: tag.clone(),
                });
            }
            TagEdit::Delete(tag) => {
                ensure_or_reject!(
                    exists(&s.tags, tag),
                    "The tag of \"{}\" does not exist on this game yet.",
                    tag
                );
                s.tags.retain(|t| t.tag != *tag || t.user != session.user);
            }
        }
        let name = &session.name;
        let text = match (&edit, replay) {
            (TagEdit::Add(tag), true) => format!("{name} has added a game tag of \"{tag}\"."),
            (TagEdit::Delete(tag), true) => {
                format!("{name} has deleted a game tag of \"{tag}\".")
            }
            (TagEdit::Add(tag), false) => format!("Successfully added a tag of \"{tag}\"."),
            (TagEdit::Delete(tag), false) => {
                format!("Successfully deleted the tag of \"{tag}\".")
            }
        };
        let edit = if replay {
            Some(PendingTag {
                game_id: s
                    .game_id
                    .or_reject("JSON replays cannot be tagged in the database.")?,
                user_id: session.user,
                edit,
            })
        } else {
            None
        };
        // A replay posts the tag to its chat, so tagging is charged like a message. The tag is
        // still saved when its notice does not fit.
        let message = if replay {
            self.charge_chat(session.user)?;
            table_notice(&mut next, &text)
        } else {
            Some(private_server_chat(self.table.id, &session.name, &text))
        };
        self.persist_with(
            next,
            crate::store::Commit {
                tag: edit.as_ref(),
                ..crate::store::Commit::default()
            },
        )
        .await?;
        let mut e = self.effects();
        match message {
            Some(message) if replay => self.add_chat(&mut e, &message),
            Some(message) => e
                .messages
                .push((session, frame(hanabi_protocol::event::CHAT, message))),
            None => {}
        }
        self.publish(e).await
    }
    pub(super) async fn leader(
        &mut self,
        session: Arc<Session>,
        user: UserId,
    ) -> CommandResult<()> {
        ensure_or_reject!(self.attending(&session), "Not attending.");
        // Anyone at a shared replay can take the lead. Elsewhere, only the owner can pass it on.
        let shared_replay = matches!(self.table.phase, Phase::Replay { .. }) && self.table.visible;
        ensure_or_reject!(
            shared_replay || session.user == self.table.owner.user_id,
            "Only the table owner can change the leader."
        );
        let target = if matches!(self.table.phase, Phase::Replay { .. }) {
            self.audience()
                .find(|a| a.session.user == user)
                .map(|a| (a.session.user, a.session.name.clone()))
        } else {
            self.table
                .players()
                .iter()
                .find(|p| p.is(user))
                .and_then(|p| Some((p.id?, p.name.clone())))
        }
        .or_reject("That player is not at this table.")?;
        ensure_or_reject!(
            target.0 != self.table.owner.user_id,
            "That player is already the leader."
        );
        ensure_or_reject!(
            !matches!(self.table.phase, Phase::Replay { .. }) || self.table.visible,
            "A solo replay cannot change its leader."
        );
        let owner = hanabi_protocol::UserRef {
            user_id: target.0,
            username: target.1.as_str().into(),
        };
        let mut next = self.candidate();
        next.owner = owner.clone();
        if let Phase::Pregame { players, .. } = &mut next.phase {
            let seat = players
                .iter()
                .position(|player| player.is(target.0))
                .context("New leader is missing from pregame players")?;
            players.swap(0, seat);
        }
        if let Phase::Replay { replay, .. } = &mut next.phase {
            replay.set_leader(target.0);
        }
        let notice = if target.0 == session.user {
            format!("{} has taken table ownership.", session.name)
        } else {
            format!(
                "{} has passed table ownership to: {}",
                session.name, target.1
            )
        };
        let message = if self.charge_notice(session.user) {
            table_notice(&mut next, &notice)
        } else {
            None
        };
        self.persist(next).await?;
        // The new leader is present. A deadline for the last leader to return is not theirs.
        self.leader_away_until = None;
        let mut e = self.effects();
        if let Some(message) = message {
            self.add_chat(&mut e, &message);
        }
        self.add_all(
            &mut e,
            hanabi_protocol::event::TABLE_OWNER,
            hanabi_protocol::TableOwner {
                table_id: self.table.id,
                owner,
            },
        );
        if matches!(self.table.phase, Phase::Pregame { .. }) {
            self.pregame_messages(&mut e);
        }
        self.publish(e).await
    }
    async fn replay_action(
        &mut self,
        session: Arc<Session>,
        r: &hanabi_protocol::ReplayAction,
    ) -> CommandResult<()> {
        use hanabi_protocol::{HypotheticalControl as H, ReplayLeaderAction as R};

        ensure_or_reject!(
            self.attending(&session)
                && session.user == self.table.owner.user_id
                && self.table.visible,
            "You must lead this shared replay."
        );
        let mut next = self.candidate();
        let Phase::Replay {
            snapshot, replay, ..
        } = &mut next.phase
        else {
            bail_internal!("A replay command ran outside a replay.");
        };
        // The leader can undo a turn, show the drawn cards, or show another place on the timeline
        // just after the hypothetical ends, before the end reaches them. There is nothing to
        // change, and the clients have no hypothetical to change, so the server ignores it.
        if let R::Hypothetical {
            control: H::Back {} | H::ShowDrawnCards { .. } | H::Show { .. },
        } = &r.action
            && !replay.hypothetical
        {
            return Ok(());
        }
        // Arrows and sounds only reset the idle timer, so they skip the durable write.
        let checkpoint = !matches!(r.action, R::Arrow { .. } | R::Sound { .. });
        match &r.action {
            R::Turn { turn } => replay.segment = *turn,
            R::Arrow { .. } | R::Sound { .. } => {}
            R::Efficiency { modifier } => replay.efficiency_modifier = *modifier,
            R::Hypothetical { control } => match control {
                H::Start {} => {
                    ensure_or_reject!(!replay.hypothetical, "Already hypothetical.");
                    replay.hypothetical = true;
                    replay.show_drawn_cards = false;
                    replay.hypothetical_position = None;
                }
                H::End {} => {
                    ensure_or_reject!(replay.hypothetical, "Not hypothetical.");
                    replay.hypothetical = false;
                    replay.hypothetical_actions.clear();
                    replay.hypothetical_position = None;
                }
                H::Events { events } => {
                    ensure_or_reject!(replay.hypothetical, "Not hypothetical.");
                    ensure_or_reject!(!events.is_empty(), "No hypothetical actions.");
                    let mut added = 0;
                    for event in events {
                        added += serde_json::to_string(event)?.len();
                    }
                    ensure_or_reject!(
                        replay.hypothetical_actions.len() + events.len()
                            <= crate::model::MAX_HYPOTHETICAL_ACTIONS
                            && crate::model::hypothetical_bytes(&replay.hypothetical_actions)?
                                + added
                                <= crate::model::MAX_HYPOTHETICAL_BYTES,
                        "Too many hypothetical actions."
                    );
                    replay.hypothetical_actions.extend(events.iter().cloned());
                    // The leader moves only from the newest move, which everyone sees again.
                    replay.hypothetical_position = None;
                }
                H::Back {} => {
                    undo_hypothetical_turn(&mut replay.hypothetical_actions);
                    replay.hypothetical_position = None;
                }
                H::ShowDrawnCards { show } => replay.show_drawn_cards = *show,
                H::Show { position } => replay.hypothetical_position = *position,
            },
        }
        let message = Outgoing::new(hanabi_protocol::event::REPLAY_ACTION, r.clone());
        snapshot.idle_remaining = idle_timeout_ms();
        if checkpoint {
            self.persist(next).await?;
        } else {
            self.apply_without_checkpoint(next)?;
        }
        let mut e = self.effects();
        self.add_outgoing(&mut e, &message);
        self.publish(e).await
    }
    /// The players who play again if the leader in `session` restarts the shared replay, with the
    /// pregame hidden if `hide`.
    fn restart_players(&self, session: &Session, hide: bool) -> CommandResult<Vec<Player>> {
        let Phase::Replay { replay, .. } = &self.table.phase else {
            reject!("Only the shared replay leader can restart.");
        };
        ensure_or_reject!(
            self.attending(session)
                && session.user == self.table.owner.user_id
                && self.table.visible,
            "Only the shared replay leader can restart."
        );
        self.seat(session)?;
        let players = self
            .table
            .players()
            .iter()
            .filter(|p| {
                // Restarting means the leader is playing again. A seat without a user cannot play.
                p.id.is_some_and(|id| {
                    (id == session.user || !replay.restart_declined.contains(&id))
                        && self.attendees.get(&id).is_some_and(|a| a.session.active())
                })
            })
            .cloned()
            .collect::<Vec<_>>();
        if players.len() < MIN_PLAYERS || (hide && players.len() < self.table.players().len()) {
            let missing = self
                .table
                .players()
                .iter()
                .filter(|p| p.id.is_none_or(|id| !players.iter().any(|q| q.is(id))))
                .map(|p| p.name.as_str())
                .collect::<Vec<_>>()
                .join(", ");
            reject!("The original players must attend to restart. Missing: {missing}");
        }
        Ok(players)
    }
    /// Starts a restart of a shared replay. Saving the finished game's statistics and reading the
    /// players' statistics can take a while, so the table keeps answering other commands while
    /// they run; `finish_restart` does the rest. Returns `None` for a restart outside a replay,
    /// which the command of the table's phase then refuses.
    pub(super) fn start_restart(
        &self,
        session: &Arc<Session>,
        hide: bool,
    ) -> Option<CommandResult<impl Future<Output = Completed> + Send + 'static>> {
        if !matches!(self.table.phase, Phase::Replay { .. }) {
            return None;
        }
        Some(self.prepare_restart(session, hide))
    }
    fn prepare_restart(
        &self,
        session: &Arc<Session>,
        hide: bool,
    ) -> CommandResult<impl Future<Output = Completed> + Send + 'static> {
        self.restart_players(session, hide)?;
        let snapshot = self.table.game().context("Missing completed game")?;
        // The replay may be visible before its background statistics finish.
        let finished = (snapshot.game_id.is_some() && !self.table.extra.no_write_to_database)
            .then(|| snapshot.clone());
        let variant = self.table.options.variant()?.id;
        let users = self.table.seated_users().collect::<Vec<_>>();
        let pool = self.store.primary.clone();
        let session = session.clone();
        Ok(async move {
            let stats = async {
                if let Some(finished) = finished {
                    crate::stats::refresh(&pool, &finished).await?;
                }
                crate::stats::pregame_stats_of(&pool, &users, variant).await
            }
            .await;
            Completed::Restart {
                session,
                hide,
                stats,
            }
        })
    }
    /// Finishes a restart once its statistics are saved and read. `stats` holds each original
    /// player's statistics on the variant.
    pub(super) async fn finish_restart(
        &mut self,
        session: Arc<Session>,
        hide: bool,
        stats: anyhow::Result<BTreeMap<UserId, PregameStats>>,
    ) -> CommandResult<()> {
        let mut stats = stats?;
        ensure_or_reject!(
            session.active(),
            "Session changed while refreshing restart statistics."
        );
        // The table kept running while the statistics were saved, so check the restart again.
        let mut players = self.restart_players(&session, hide)?;
        // The owner of a pregame sits first, as the game's seats are shuffled only when it starts.
        let leader_seat = players
            .iter()
            .position(|p| p.is(session.user))
            .context("The restart leader is missing from the players")?;
        players[..=leader_seat].rotate_right(1);
        for player in &mut players {
            player.stats = stats
                .remove(&player.user()?)
                .unwrap_or_else(crate::stats::zero_stats);
        }
        let humans = players
            .iter()
            .filter(|p| !p.bot)
            .filter_map(|p| p.id)
            .collect::<Vec<_>>();
        // Players in a replay are not seated, so they could have joined another table meanwhile.
        // The reservation lasts until the table publishes its new players.
        let reservation = request(&self.hub, |reply| HubCommand::ReserveSeats {
            users: humans,
            from: self.table.id,
            reply,
        })
        .await??;
        let seated = players.iter().filter_map(|p| p.id).collect::<HashSet<_>>();
        let mut next = self.candidate();
        // The table keeps its ID and audience, but plays a new game, which its name counts.
        next.created = OffsetDateTime::now_utc();
        next.name = {
            // A count too large for a number counts as a part of the name.
            let counted = regex!(r"^(.*) \(#([0-9]+)\)$")
                .captures(&self.table.name)
                .and_then(|m| {
                    let count = m[2].parse::<u64>().ok()?.checked_add(1)?;
                    Some((m[1].to_owned(), count))
                });
            let (base, count) = counted.unwrap_or_else(|| (self.table.name.clone(), 2));
            let suffix = format!(" (#{count})");
            format!(
                "{}{suffix}",
                crate::accounts::truncate_to_max_chars(&base, MAX_TABLE_NAME_LENGTH - suffix.len())
            )
        };
        // A table that requested a seed moves on to the one after it.
        next.extra = ExtraOptions {
            set_seed_suffix: next_requested_seed(self.table.extra.set_seed_suffix.as_deref()),
            ..ExtraOptions::default()
        };
        // The viewers who are not seated stay as spectators, so that they come back as spectators
        // after a reconnect.
        next.shadows = self
            .attendees
            .keys()
            .filter(|user| !seated.contains(user))
            .map(|user| (*user, None))
            .collect();
        next.phase = Phase::Pregame {
            players,
            kicked: vec![],
            runtime: crate::model::PregameRuntime::default(),
        };
        // Hiding the pregame starts the next game at once: every original player is here.
        let mut notice = None;
        if hide {
            (next, notice) = self.started(next, &session).await?;
        }
        self.persist(next).await?;
        self.read_start_notice(notice.as_ref());
        for a in self.attendees.values_mut() {
            a.spectator = !seated.contains(&a.session.user);
            a.shadow = None;
            a.loaded = false;
            a.synced = false;
        }
        // Everyone moves from the replay to the next game or its pregame at the same table. They
        // do not leave the table first, or their clients would show the lobby in between.
        let mut e = self.effects();
        if hide {
            self.start_messages(&mut e);
        } else {
            for a in self.audience() {
                e.statuses.push((
                    a.session.clone(),
                    if a.spectator {
                        Status::Spectating
                    } else {
                        Status::Pregame
                    },
                    Some(self.table.id),
                ));
            }
            self.pregame_messages(&mut e);
            let joined = frame(
                hanabi_protocol::event::TABLE_JOINED,
                hanabi_protocol::TableJoined {
                    table_id: self.table.id,
                    stage: hanabi_protocol::TableStage::Pregame,
                },
            );
            let audience = self
                .audience()
                .map(|a| a.session.clone())
                .collect::<Vec<_>>();
            for session in audience {
                e.messages.push((session.clone(), joined.clone()));
                self.chat_history(&mut e, &session)?;
            }
        }
        self.spectator_messages(&mut e);
        self.publish(e).await?;
        drop(reservation);
        Ok(())
    }
    async fn decline_restart(
        &mut self,
        session: Arc<Session>,
        declined: bool,
    ) -> CommandResult<()> {
        ensure_or_reject!(
            self.attending(&session) && self.table.visible,
            "Not a shared replay."
        );
        self.seat(&session)?;
        let mut next = self.candidate();
        let Phase::Replay { replay, .. } = &mut next.phase else {
            bail_internal!("A replay command ran outside a replay.");
        };
        if replay.restart_declined.contains(&session.user) == declined {
            return Ok(());
        }
        if declined {
            replay.restart_declined.push(session.user);
        } else {
            replay.restart_declined.retain(|&id| id != session.user);
        }
        self.persist(next).await?;
        let mut e = self.effects();
        self.add_all(
            &mut e,
            hanabi_protocol::event::TABLE_RESTART_DECLINERS,
            hanabi_protocol::TableRestartDecliners {
                table_id: self.table.id,
                restart_decliners: self.restart_decliners(),
            },
        );
        self.publish(e).await
    }
    /// The seats of the players who will not play again if the leader restarts, in seat order.
    pub(super) fn restart_decliners(&self) -> Vec<hanabi_protocol::PlayerIndex> {
        let Phase::Replay { replay, .. } = &self.table.phase else {
            return vec![];
        };
        self.table
            .players()
            .iter()
            .enumerate()
            .filter(|(_, p)| p.id.is_some_and(|id| replay.restart_declined.contains(&id)))
            .filter_map(|(seat, _)| hanabi_protocol::PlayerIndex::new(seat))
            .collect()
    }
}
