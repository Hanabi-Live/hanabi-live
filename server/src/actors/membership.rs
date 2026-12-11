use super::{
    Attendance, Blocks, Status, TableActor, chat::table_notice, pending::Completed,
    pregame::remove_pregame_players,
};
use crate::errors::CommandResult;
use crate::{
    model::Phase,
    transport::{Session, frame},
};
use hanabi_protocol::PlayerIndex;
use hanabi_protocol::UserId;
use hanabi_protocol::{TableJoinRequest, TableJoined, TableStage};
use std::{
    collections::{BTreeSet, HashSet},
    sync::Arc,
    time::Instant,
};

impl TableActor {
    /// Rejects a user who has blocked, or was blocked by, a player at this table or its owner.
    fn ensure_not_blocked(&self, blocks: &BTreeSet<UserId>, message: &str) -> CommandResult<()> {
        ensure_or_reject!(
            !self
                .table
                .seated_users()
                .chain([self.table.owner.user_id])
                .any(|user| blocks.contains(&user)),
            "{message}"
        );
        Ok(())
    }
    /// Checks that a user may join this table, apart from its password. Returns whether the table
    /// is full.
    fn join_allowed(&self, session: &Session, blocks: &BTreeSet<UserId>) -> CommandResult<bool> {
        let Phase::Pregame {
            players, kicked, ..
        } = &self.table.phase
        else {
            reject!("The table has started.");
        };
        ensure_or_reject!(
            !kicked.contains(&session.user),
            "You were kicked from this table."
        );
        ensure_or_reject!(
            !players.iter().any(|p| p.is(session.user)),
            "You have already joined this table."
        );
        self.ensure_not_blocked(blocks, "You cannot join this table.")?;
        Ok(players.len() >= self.table.max_players)
    }
    /// Starts the password check of a join to a table with a password, which can take seconds
    /// while other password checks run. Returns `None` for a join that needs no check, or that
    /// fails without one; `join` then answers it.
    pub(super) fn start_password_check(
        &self,
        session: &Arc<Session>,
        blocks: &Blocks,
        request: &TableJoinRequest,
    ) -> Option<impl Future<Output = Completed> + Send + 'static> {
        let hash = self.table.password_hash.clone()?;
        if !matches!(self.join_allowed(session, blocks), Ok(false)) {
            return None;
        }
        let password = request.password.clone()?;
        let (session, blocks) = (session.clone(), blocks.clone());
        Some(async move {
            let valid = crate::accounts::verify_password(&session.ip, password, hash.clone()).await;
            Completed::Password {
                session,
                blocks,
                hash,
                valid,
            }
        })
    }
    /// Finishes a join whose password check has finished.
    pub(super) async fn finish_password_check(
        &mut self,
        session: Arc<Session>,
        blocks: &BTreeSet<UserId>,
        hash: String,
        valid: anyhow::Result<bool>,
    ) -> CommandResult<()> {
        if !valid? {
            tracing::warn!(
                "Incorrect password for table {} by account {} from IP: {}",
                self.table.id,
                session.user,
                session.ip
            );
            reject!("Incorrect table password.");
        }
        ensure_or_reject!(session.active(), "Session changed during join.");
        self.join(session, blocks, Some(&hash)).await
    }
    /// Adds a user to the pregame. A table with a password needs `checked_hash`: the password hash
    /// that the user's password matched.
    pub(super) async fn join(
        &mut self,
        session: Arc<Session>,
        blocks: &BTreeSet<UserId>,
        checked_hash: Option<&str>,
    ) -> CommandResult<()> {
        if self.join_allowed(&session, blocks)? {
            return self.join_full(&session).await;
        }
        if let Some(hash) = &self.table.password_hash {
            ensure_or_reject!(checked_hash.is_some(), "Incorrect table password.");
            ensure_or_reject!(
                checked_hash == Some(hash.as_str()),
                "The table password changed. Please try again."
            );
        }
        let variant = self.table.options.variant()?;
        let player =
            crate::stats::player(&self.store.primary, &session.identity, variant.id).await?;
        ensure_or_reject!(session.active(), "Session changed during join.");
        let mut next = self.candidate();
        if let Phase::Pregame { players, .. } = &mut next.phase {
            players.push(player);
        }
        next.shadows.remove(&session.user);
        let message = if self.charge_notice(session.user) {
            table_notice(&mut next, &format!("{} joined the game.", session.name))
        } else {
            None
        };
        self.persist(next).await?;
        tracing::info!("Account {} joined the pregame.", session.user);
        self.initialize(session.clone(), vec![]).await?;
        let mut e = self.effects();
        if let Some(message) = message {
            for attendee in self.audience().filter(|a| a.session.user != session.user) {
                e.messages.push((
                    attendee.session.clone(),
                    frame(hanabi_protocol::event::CHAT, message.clone()),
                ));
            }
        }
        // A spectator who joins is no longer a spectator.
        self.spectator_messages(&mut e);
        self.publish(e).await
    }
    /// Tells a full table, once per person, that someone else wants to play, so that the players
    /// can consider splitting into two tables.
    pub(super) async fn join_full(&mut self, session: &Arc<Session>) -> CommandResult<()> {
        if self.table.password_hash.is_some()
            || self
                .full_join_notices()
                .is_none_or(|notices| notices.contains(&session.user))
        {
            reject!("This table is full.");
        }
        let mut next = self.candidate();
        let message = table_notice(
            &mut next,
            &format!("{} tried to join, but the table is full.", session.name),
        );
        self.persist(next).await?;
        // The notice is used up only when it is saved, so that a failed save lets the user try
        // again.
        if let Some(notices) = self.full_join_notices() {
            notices.insert(session.user);
        }
        let mut e = self.effects();
        if let Some(message) = message {
            for attendee in self.audience() {
                e.messages.push((
                    attendee.session.clone(),
                    frame(hanabi_protocol::event::CHAT, message.clone()),
                ));
            }
        }
        self.publish(e).await?;
        reject!("This table is full. The players were told that you want to join.");
    }
    pub(super) async fn reattend(
        &mut self,
        session: Arc<Session>,
        blocks: &BTreeSet<UserId>,
        spectating: bool,
        requested_shadow: Option<PlayerIndex>,
    ) -> CommandResult<()> {
        let replay = matches!(self.table.phase, Phase::Replay { .. });
        let seat = self.table.players().iter().position(|p| p.is(session.user));
        ensure_or_reject!(
            spectating || seat.is_some() || replay,
            "You are not a player."
        );
        ensure_or_reject!(
            !spectating || seat.is_none() || replay,
            "Players cannot spectate their own ongoing game."
        );
        ensure_or_reject!(
            !matches!(&self.table.phase, Phase::Pregame { kicked, .. } if kicked.contains(&session.user)),
            "You were kicked from this table."
        );
        // Only the owner, and those already there, can enter a solo replay.
        ensure_or_reject!(
            !replay
                || self.table.visible
                || session.user == self.table.owner.user_id
                || self.attendees.contains_key(&session.user),
            "That replay is private."
        );
        if seat.is_none() {
            self.ensure_not_blocked(
                blocks,
                if replay {
                    "You cannot join this replay."
                } else {
                    "You cannot spectate this table."
                },
            )?;
        }
        let shadow = if spectating {
            requested_shadow.filter(|seat| seat.index() < self.table.players().len())
        } else if replay {
            self.table.shadows.get(&session.user).copied().flatten()
        } else {
            None
        };
        let pregame = matches!(self.table.phase, Phase::Pregame { .. });
        // A spectator of a pregame who only changes whom they shadow stays on the pregame screen.
        let staying =
            pregame && spectating && self.attending(&session) && self.spectating(session.user);
        let mut next = self.candidate();
        next.shadows.insert(session.user, shadow);
        // The user receives the leader with the replay.
        let leader = self.present_leader(&mut next, Some(&session), Instant::now());
        // A spectator who comes back after a reconnect keeps their saved shadow, and was not
        // announced as leaving.
        let notice = if pregame
            && spectating
            && !self.table.shadows.contains_key(&session.user)
            && self.charge_notice(session.user)
        {
            table_notice(
                &mut next,
                &format!("{} joined the game (as a spectator).", session.name),
            )
        } else {
            None
        };
        self.persist(next).await?;
        if pregame
            && !spectating
            && session.active()
            && let Some(absent) = self.absent_players()
        {
            absent.remove(&session.user);
        }
        tracing::info!(
            "Account {} entered the table as {}.",
            session.user,
            if replay {
                "a replay viewer"
            } else if spectating {
                "a spectator"
            } else {
                "a player"
            }
        );
        let reviewing_since = self.reviewing_since(session.user);
        let replaced = self.attendees.insert(
            session.user,
            Attendance {
                session: session.clone(),
                loaded: false,
                synced: false,
                spectator: spectating || replay,
                shadow,
                typing_until: None,
                reviewing_since,
            },
        );
        self.wake_cleanup_for(&session);
        if let Some(absent) = self.replay_absent() {
            *absent = None;
        }
        let mut e = self.effects();
        // The new attendance does not type yet, so the others stop showing that the user types.
        if let Some(replaced) = &replaced {
            self.departed_typing_messages(&mut e, replaced);
        }
        if let Some(owner) = leader {
            self.leader_messages(&mut e, &owner, Some(session.user));
        }
        if let Some(notice) = notice {
            for attendee in self.audience().filter(|a| a.session.user != session.user) {
                e.messages.push((
                    attendee.session.clone(),
                    frame(hanabi_protocol::event::CHAT, notice.clone()),
                ));
            }
        }
        e.statuses.push((
            session.clone(),
            if replay {
                if self.table.visible {
                    Status::SharedReplay
                } else {
                    Status::Replay
                }
            } else if spectating {
                Status::Spectating
            } else if pregame {
                Status::Pregame
            } else {
                Status::Playing
            },
            Some(self.table.id),
        ));
        if pregame {
            self.pregame_messages(&mut e);
            if !staying {
                e.messages.push((
                    session.clone(),
                    frame(
                        hanabi_protocol::event::TABLE_JOINED,
                        TableJoined {
                            table_id: self.table.id,
                            stage: TableStage::Pregame,
                        },
                    ),
                ));
                self.chat_history(&mut e, &session)?;
            }
        } else {
            e.messages.push((
                session,
                frame(
                    hanabi_protocol::event::TABLE_JOINED,
                    TableJoined {
                        table_id: self.table.id,
                        stage: if replay {
                            TableStage::Replay
                        } else {
                            TableStage::Playing
                        },
                    },
                ),
            ));
        }
        self.spectator_messages(&mut e);
        self.publish(e).await
    }
    /// Keeps the seat of a pre-game player who connected again, while they stay in the lobby. A
    /// player who comes back to the pre-game attends it as well.
    pub(super) fn keep_lobby_seat(&mut self, session: Arc<Session>) {
        if matches!(self.table.phase, Phase::Pregame { .. })
            && self.table.players().iter().any(|p| p.is(session.user))
        {
            self.seated_in_lobby.insert(session.user, session);
        }
    }
    pub(super) async fn leave(&mut self, session: Arc<Session>, remove: bool) -> CommandResult<()> {
        // Players can leave a pregame that they returned to the lobby from, such as to join
        // another.
        let attending = self.attending(&session);
        // A spectator can leave while their connection is down. Their next connection does not
        // attend the table, but the table still keeps them for their return, so they can still
        // tell the table that they left.
        let returning = !attending
            && !remove
            && self.table.shadows.contains_key(&session.user)
            && (matches!(self.table.phase, Phase::Replay { .. })
                || self.table.players().iter().all(|p| !p.is(session.user)));
        ensure_or_reject!(
            attending
                || returning
                || (remove
                    && matches!(self.table.phase, Phase::Pregame { .. })
                    && self.table.players().iter().any(|p| p.is(session.user))),
            "You are not attending this table."
        );
        let mut next = self.candidate();
        let mut notices = vec![];
        next.shadows.remove(&session.user);
        // Whether the user keeps a seat while they are in the lobby. It changes only after the
        // save, so that a failed leave changes nothing.
        let mut seated_in_lobby = false;
        if matches!(next.phase, Phase::Pregame { .. }) {
            if self.spectating(session.user) || returning {
                if self.charge_notice(session.user) {
                    notices.extend(table_notice(
                        &mut next,
                        &format!("{} left the game (as a spectator).", session.name),
                    ));
                }
            } else if remove {
                let announce = self.charge_notice(session.user);
                notices =
                    remove_pregame_players(&mut next, &HashSet::from([session.user]), announce);
                if next.players().is_empty() {
                    return self.retire().await;
                }
            } else if attending && next.players().iter().any(|p| p.is(session.user)) {
                seated_in_lobby = true;
            }
        }
        // A replay's leader who leaves passes the lead to someone who stays.
        let mut successor = None;
        if matches!(next.phase, Phase::Replay { .. })
            && next.owner.user_id == session.user
            && let Some(a) = self.audience().find(|a| a.session.user != session.user)
        {
            next.owner = a.session.user_ref();
            if let Phase::Replay { replay, .. } = &mut next.phase {
                replay.set_leader(next.owner.user_id);
            }
            successor = Some(next.owner.clone());
        }
        self.persist(next).await?;
        tracing::info!(
            "Account {} left the table with {}.",
            session.user,
            if remove {
                "tableLeave"
            } else {
                "tableUnattend"
            }
        );
        if successor.is_some() {
            // The new leader is present. A deadline for the last leader to return is not theirs.
            self.leader_away_until = None;
        }
        if seated_in_lobby {
            self.seated_in_lobby.insert(session.user, session.clone());
        } else {
            self.seated_in_lobby.remove(&session.user);
        }
        let mut e = if attending {
            let departed = self.attendees.remove(&session.user);
            let mut e = self.effects();
            if let Some(a) = &departed {
                self.credit_review([a], Instant::now());
                self.departed_typing_messages(&mut e, a);
            }
            e.leave(session);
            e
        } else {
            self.effects()
        };
        if matches!(self.table.phase, Phase::Pregame { .. }) {
            self.pregame_messages(&mut e);
        }
        if attending && matches!(self.table.phase, Phase::Live { .. }) {
            self.add_all(
                &mut e,
                hanabi_protocol::event::CONNECTIONS,
                self.connections(),
            );
        }
        if let Some(owner) = &successor {
            self.leader_messages(&mut e, owner, None);
        }
        for message in notices {
            self.add_chat(&mut e, &message);
        }
        self.spectator_messages(&mut e);
        self.publish(e).await?;
        if matches!(self.table.phase, Phase::Replay { .. })
            && self.attendees.is_empty()
            && let Err(error) = self.retire().await
        {
            // The timed work retires the empty replay later.
            self.retry_timers();
            return Err(error);
        }
        Ok(())
    }
}
