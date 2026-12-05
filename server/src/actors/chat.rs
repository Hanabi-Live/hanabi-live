use super::{Effects, TableActor, pending::Completed, setup::options_suggestion};
use crate::errors::OrReject;
use crate::errors::{CommandError, CommandResult};
use crate::{
    lobby::{ChatCommand, CommandKind, TableChatCommand},
    model::{Phase, TableChat, TableSnapshot},
    transport::{Session, frame},
};
use anyhow::{Context, Result};
use hanabi_protocol::UserId;
use hanabi_protocol::{Chat, ChatAuthor, ChatMessage, MAX_PLAYERS, MIN_PLAYERS, TableId};
use std::{
    collections::HashSet,
    sync::Arc,
    time::{Duration, Instant},
};
use time::OffsetDateTime;

/// How long a typing indicator lasts without another keystroke.
const TYPING_TIMEOUT: Duration =
    Duration::from_millis(hanabi_protocol::TYPING_TIMEOUT_MS.unsigned_abs());
/// The fewest players for the Impostor command, which needs more than one other player.
const MIN_IMPOSTOR_PLAYERS: usize = MIN_PLAYERS + 1;
/// How many of the most played variants that a team needs `/findvariant` chooses from, once the
/// team has every curated max score and every achievement.
const POPULAR_VARIANT_CHOICES: usize = 5;

/// The end of a sentence that says that the team has every curated max score, when the team
/// needs no variant for an achievement. A team that is too small for the achievements needs none.
fn no_achievement_variant(count: usize) -> &'static str {
    if count >= usize::from(hanabi_protocol::MIN_ACHIEVEMENT_PLAYERS) {
        " and needs no variant for an achievement"
    } else {
        ""
    }
}

pub(super) fn server_chat(id: TableId, message: &str) -> Chat {
    table_chat(id, ChatMessage::server(message, chat_time()))
}
/// A message from the server to one user at the table.
pub(super) fn private_server_chat(id: TableId, recipient: &str, message: &str) -> Chat {
    table_chat(
        id,
        ChatMessage::private(message, ChatAuthor::Server {}, recipient, chat_time()),
    )
}
pub(super) fn authored_chat(id: TableId, name: &str, message: &str) -> Chat {
    table_chat(
        id,
        ChatMessage::public(
            message,
            ChatAuthor::User {
                username: name.into(),
            },
            chat_time(),
        ),
    )
}
const fn table_chat(id: TableId, message: ChatMessage) -> Chat {
    Chat {
        table_id: Some(id),
        read: false,
        message,
    }
}
pub(super) fn chat_time() -> hanabi_protocol::Timestamp {
    hanabi_protocol::Timestamp::from(OffsetDateTime::now_utc())
}

/// The most table chat messages one player can send per `TABLE_CHAT_WINDOW`.
pub(super) const TABLE_CHAT_LIMIT: usize = 30;
pub(super) const TABLE_CHAT_WINDOW: Duration = Duration::from_mins(1);
/// A table keeps only its newest chat, within these limits, so that its chat and its game fit in
/// its checkpoint. Older messages stay in `chat_log`.
pub(super) const MAX_KEPT_CHAT_MESSAGES: usize = crate::model::MAX_TABLE_CHAT / 2;
pub(super) const MAX_KEPT_CHAT_BYTES: usize = crate::state::MAX_CHECKPOINT_BYTES / 2;
/// What a table keeps when its chat goes past the limits. Dropping messages rewrites every saved
/// chat message, so a table drops many at once.
pub(super) const TRIMMED_CHAT_MESSAGES: usize = MAX_KEPT_CHAT_MESSAGES / 4 * 3;
const TRIMMED_CHAT_BYTES: usize = MAX_KEPT_CHAT_BYTES / 4 * 3;

/// The serialized size of a table's chat. Messages are only added at the end of the chat, so this
/// measures each message once, instead of the whole chat for every new message.
#[derive(Default)]
pub(super) struct ChatBytes {
    /// The messages measured so far.
    counted: usize,
    bytes: usize,
}

impl ChatBytes {
    /// The serialized size of `chat`. A save gives each new message an archive ID after it was
    /// measured; those few bytes are not counted.
    fn of(&mut self, chat: &[TableChat]) -> Result<usize> {
        if chat.len() < self.counted {
            *self = Self::default();
        }
        for message in &chat[self.counted..] {
            self.bytes += serde_json::to_vec(message)?.len();
        }
        self.counted = chat.len();
        Ok(self.bytes)
    }
    /// Drops the oldest messages of `chat` when it is past `MAX_KEPT_CHAT_MESSAGES` or
    /// `MAX_KEPT_CHAT_BYTES`, until it is within `TRIMMED_CHAT_MESSAGES` and `TRIMMED_CHAT_BYTES`.
    /// Keeps messages that `chat_log` does not hold yet. Returns how many messages it dropped.
    pub(super) fn trim(&mut self, chat: &mut Vec<TableChat>) -> Result<usize> {
        if chat.len() <= MAX_KEPT_CHAT_MESSAGES && self.of(chat)? <= MAX_KEPT_CHAT_BYTES {
            return Ok(0);
        }
        // The messages have their archive IDs now, so measure them again. A size from before the
        // IDs would fall with each trim.
        *self = Self::default();
        let mut bytes = self.of(chat)?;
        let mut dropped = 0;
        while chat[dropped..]
            .first()
            .is_some_and(|chat| chat.id.is_some())
            && (chat.len() - dropped > TRIMMED_CHAT_MESSAGES || bytes > TRIMMED_CHAT_BYTES)
        {
            bytes -= serde_json::to_vec(&chat[dropped])?.len();
            dropped += 1;
        }
        chat.drain(..dropped);
        *self = Self {
            counted: chat.len(),
            bytes,
        };
        Ok(dropped)
    }
}

/// Adds messages to a table's chat, each with its author. If they do not all fit in
/// `MAX_TABLE_CHAT`, adds none and rejects the command. Every addition to a table's chat goes
/// through here.
pub(super) fn push_chat(
    table: &mut TableSnapshot,
    messages: impl IntoIterator<Item = (Option<UserId>, Chat)>,
) -> CommandResult<()> {
    let messages = messages.into_iter().collect::<Vec<_>>();
    ensure_or_reject!(
        table.chat.len() + messages.len() <= crate::model::MAX_TABLE_CHAT,
        "Chat history is full."
    );
    table
        .chat
        .extend(messages.into_iter().map(|(user, message)| TableChat {
            id: None,
            user,
            message,
        }));
    Ok(())
}

/// Adds a server notice to a table's chat and returns it, unless the chat history is full. Use it
/// for a notice about a change that must happen even when the notice does not fit.
pub(super) fn table_notice(table: &mut TableSnapshot, text: &str) -> Option<Chat> {
    let message = server_chat(table.id, text);
    if push_chat(table, [(None, message.clone())]).is_err() {
        tracing::warn!("Table {} notice omitted: chat history is full.", table.id);
        return None;
    }
    Some(message)
}

/// A server notice about a change that the game screen already shows, such as a pause. It counts
/// as read for the users who had read all of the chat before it.
pub(super) struct ShownNotice {
    chat: Chat,
    /// The length of the chat before the notice.
    read_all: usize,
    /// The length of the chat with the notice.
    chat_len: usize,
    /// How many messages the saves had dropped before the notice (see `TableActor::chat_dropped`).
    dropped: usize,
}

/// Adds a `ShownNotice` to a table's chat, unless the chat history is full. `dropped` is how many
/// messages the saves had dropped so far.
pub(super) fn shown_notice(
    table: &mut TableSnapshot,
    text: &str,
    dropped: usize,
) -> Option<ShownNotice> {
    let read_all = table.chat.len();
    let chat = table_notice(table, text)?;
    Some(ShownNotice {
        chat,
        read_all,
        chat_len: table.chat.len(),
        dropped,
    })
}

impl TableActor {
    /// Marks a saved `ShownNotice` as read for the users who had read all of the chat before it.
    /// Returns these users.
    pub(super) fn read_shown_notice(&mut self, notice: &ShownNotice) -> Vec<UserId> {
        // The save can drop the oldest messages, which moves the chat positions.
        let dropped = self.chat_dropped - notice.dropped;
        let (Some(read_all), Some(chat_len)) = (
            notice.read_all.checked_sub(dropped),
            notice.chat_len.checked_sub(dropped),
        ) else {
            return vec![];
        };
        let mut readers = vec![];
        for (user, read) in &mut self.chat_read {
            if *read == read_all {
                *read = chat_len;
                readers.push(*user);
            }
        }
        readers
    }
    /// Sends a `ShownNotice`, and tells `readers` (see `read_shown_notice`) that it is read, so
    /// that their clients do not count it as unread.
    pub(super) fn add_shown_notice(
        &self,
        e: &mut Effects,
        notice: &ShownNotice,
        readers: &[UserId],
    ) {
        let unread = frame(hanabi_protocol::event::CHAT, notice.chat.clone());
        let read = frame(
            hanabi_protocol::event::CHAT,
            Chat {
                read: true,
                ..notice.chat.clone()
            },
        );
        for a in self.audience() {
            let message = if readers.contains(&a.session.user) {
                &read
            } else {
                &unread
            };
            e.messages.push((a.session.clone(), message.clone()));
        }
    }
}

/// A command that searches the participants' scores outside the table's loop.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum DiscoveryKind {
    /// `/findvariant`: a random curated variant that they need, or else a random variant that one
    /// of them needs for an achievement, or else a random one of the most played variants that
    /// they need.
    FindVariant,
    /// `/missing`: the curated variants that they need, or else the variant that the most of them
    /// need for an achievement, or else the most played variant that they need.
    MissingScores,
}

/// The variant search that a table chat message asks for, if any, with the message as the table
/// shows it.
pub(super) fn variant_discovery(message: &str) -> Option<(DiscoveryKind, String)> {
    let text = crate::accounts::normalize_chat(message).ok()?;
    let kind = match ChatCommand::parse(&text)?.kind {
        CommandKind::Table(TableChatCommand::FindVariant) => DiscoveryKind::FindVariant,
        CommandKind::Table(TableChatCommand::MissingScores) => DiscoveryKind::MissingScores,
        _ => return None,
    };
    Some((kind, text))
}
/// A variant search: who asked and with what message, and whose scores it compares.
pub(super) struct VariantDiscovery {
    pub(super) requester: Arc<Session>,
    pub(super) command: String,
    pub(super) participants: Vec<(UserId, String)>,
}

/// What a variant search found.
pub(super) enum Found {
    /// For `/findvariant`: a random curated variant that the participants need, out of this many.
    RandomCurated(&'static hanabi_engine::Variant, usize),
    /// For `/findvariant`: the participants have every curated max score, and this is a random
    /// variant that some of them need for an achievement, out of this many.
    RandomAchievement(&'static hanabi_engine::Variant, usize),
    /// For `/missing`: the participants have every curated max score, and this is the variant
    /// that the most of them need for an achievement, with how many need it.
    MostNeededForAchievements(&'static hanabi_engine::Variant, usize),
    /// For `/findvariant`: the participants have every curated max score and every achievement,
    /// and this is a random one of the most played variants that they need, out of this many.
    RandomPopular(&'static hanabi_engine::Variant, usize),
    /// For `/missing`: the participants need a curated variant, which the shared missing scores
    /// page lists.
    CuratedMissing,
    /// For `/missing`: the participants have every curated max score and every achievement, and
    /// this is the most played variant that they need.
    MostPlayed(&'static hanabi_engine::Variant),
    /// The participants have a max score in every variant.
    AllMaxed,
}

impl TableActor {
    /// Charges a player for a message that they cause in the table's chat. Every message rewrites
    /// the table's checkpoint, so its cost grows with the chat.
    pub(super) fn charge_chat(&mut self, user: UserId) -> CommandResult<()> {
        if let Err(wait) = self.chat_limit.charge(user.get(), Instant::now()) {
            reject!("{}", crate::lobby::too_quickly(wait));
        }
        Ok(())
    }
    /// Charges a player for a notice that they cause in the table's chat, as for a message. Returns
    /// false when they caused too many, so that the change happens without its notice.
    pub(super) fn charge_notice(&mut self, user: UserId) -> bool {
        self.chat_limit.charge(user.get(), Instant::now()).is_ok()
    }
    /// The reply to `/seed` or `/id`.
    fn game_detail(&self, command: TableChatCommand) -> String {
        let Some(game) = self.table.game() else {
            return "The game has not started yet.".into();
        };
        let live = matches!(self.table.phase, Phase::Live { .. });
        if command == TableChatCommand::Seed {
            // The seed finds other games on the same deck, so a live game keeps it hidden.
            if live {
                return "This game shows its seed when it ends.".into();
            }
            return game.seed.as_ref().map_or_else(
                || "This game has no seed, because it has a custom deck.".into(),
                |seed| format!("Seed: {seed}"),
            );
        }
        if live {
            return "This game gets an ID when it ends.".into();
        }
        game.game_id.map_or_else(
            || "This game has no ID, because it is not in the database.".into(),
            |id| format!("Game ID: {id}"),
        )
    }
    /// The users whose scores the score commands compare: everyone watching a replay, or the
    /// table's players.
    fn score_participants(&self) -> CommandResult<Vec<(UserId, String)>> {
        let participants = if matches!(self.table.phase, Phase::Replay { .. }) {
            self.audience()
                .map(|a| (a.session.user, a.session.name.clone()))
                .collect::<Vec<_>>()
        } else {
            self.table
                .players()
                .iter()
                .filter_map(|p| Some((p.id?, p.name.clone())))
                .collect()
        };
        ensure_or_reject!(
            hanabi_protocol::is_player_count(participants.len()),
            "This command requires {MIN_PLAYERS} to {MAX_PLAYERS} participants."
        );
        Ok(participants)
    }
    /// The address of the shared missing scores page of the participants.
    fn missing_scores_link(&self, participants: &[(UserId, String)]) -> String {
        format!(
            "{}/shared-missing-scores/{}/{}",
            self.info.public_url(""),
            participants.len(),
            participants
                .iter()
                .map(|(_, n)| url::form_urlencoded::byte_serialize(n.as_bytes())
                    .collect::<String>()
                    .replace('+', "%20"))
                .collect::<Vec<_>>()
                .join("/")
        )
    }
    /// Starts a variant search. Returns the query that picks the variant; `finish_discovery`
    /// posts its result.
    pub(super) fn start_discovery(
        &mut self,
        requester: Arc<Session>,
        kind: DiscoveryKind,
        command: String,
    ) -> CommandResult<impl Future<Output = Completed> + Send + 'static> {
        ensure_or_reject!(
            !self.discovering,
            "A variant search is already pending at this table."
        );
        ensure_or_reject!(
            self.attending(&requester),
            "You are not at an available table."
        );
        let participants = self.score_participants()?;
        self.charge_chat(requester.user)?;
        let count = participants.len();
        let ids = participants
            .iter()
            .map(|(id, _)| id.get())
            .collect::<Vec<_>>();
        let store = self.store.clone();
        let query = async move {
            let rows = sqlx::query!(
                r#"SELECT variant_id,CASE $2::smallint WHEN 2 THEN best_score2 WHEN 3 THEN best_score3
                   WHEN 4 THEN best_score4 ELSE best_score5 END AS score,
                   CASE $2::smallint WHEN 2 THEN best_score2_mod WHEN 3 THEN best_score3_mod
                   WHEN 4 THEN best_score4_mod ELSE best_score5_mod END
                   AS modifier FROM user_stats WHERE user_id=ANY($1)"#,
                &ids,
                i16::try_from(count)?,
            )
            .fetch_all(&store.primary)
            .await?;
            let mut completed = HashSet::new();
            for row in rows {
                let id = u32::try_from(row.variant_id)?;
                // A score with an option that makes the game easier is not a max score.
                if row.score.map(i32::from) == Some(hanabi_engine::get_variant_by_id(id)?.max_score)
                    && row.modifier == Some(0)
                {
                    completed.insert(id);
                }
            }
            let curated: Vec<_> = crate::public_http::curated_variants()?
                .into_iter()
                .filter(|variant| !completed.contains(&variant.id))
                .collect();
            if !curated.is_empty() {
                return Ok(match kind {
                    DiscoveryKind::MissingScores => Found::CuratedMissing,
                    DiscoveryKind::FindVariant => Found::RandomCurated(
                        curated[rand::random_range(0..curated.len())],
                        curated.len(),
                    ),
                });
            }
            // Each player's count of games in a variant adds up to how much it is played.
            let played = sqlx::query_scalar!(
                r#"SELECT variant_id AS "variant_id!" FROM user_stats
                   GROUP BY variant_id ORDER BY sum(num_games) DESC, variant_id"#
            )
            .fetch_all(&store.primary)
            .await?;
            // A game with fewer players does not count toward the achievements.
            if count >= usize::from(hanabi_protocol::MIN_ACHIEVEMENT_PLAYERS) {
                let wanted = crate::achievements::needed_variants(&store.primary, &ids).await?;
                if !wanted.is_empty() {
                    return Ok(match kind {
                        DiscoveryKind::FindVariant => {
                            let mut choices: Vec<_> = wanted.keys().copied().collect();
                            choices.sort_unstable();
                            let id = choices[rand::random_range(0..choices.len())];
                            Found::RandomAchievement(
                                hanabi_engine::get_variant_by_id(id)?,
                                choices.len(),
                            )
                        }
                        DiscoveryKind::MissingScores => {
                            // The variant that the most players need, and of those, the most
                            // played one.
                            let most = wanted.values().copied().max().unwrap_or_default();
                            let mut best: Vec<_> = wanted
                                .iter()
                                .filter(|&(_, &players)| players == most)
                                .map(|(&id, _)| id)
                                .collect();
                            best.sort_unstable();
                            let id = played
                                .iter()
                                .filter_map(|&id| u32::try_from(id).ok())
                                .find(|id| best.contains(id))
                                .unwrap_or(best[0]);
                            Found::MostNeededForAchievements(
                                hanabi_engine::get_variant_by_id(id)?,
                                most,
                            )
                        }
                    });
                }
            }
            let choices = match kind {
                DiscoveryKind::FindVariant => POPULAR_VARIANT_CHOICES,
                DiscoveryKind::MissingScores => 1,
            };
            let mut needed = Vec::new();
            for id in played {
                if needed.len() == choices {
                    break;
                }
                let Ok(variant) = hanabi_engine::get_variant_by_id(u32::try_from(id)?) else {
                    continue;
                };
                if !completed.contains(&variant.id) {
                    needed.push(variant);
                }
            }
            Ok(match kind {
                _ if needed.is_empty() => Found::AllMaxed,
                DiscoveryKind::FindVariant => {
                    let count = needed.len();
                    Found::RandomPopular(needed.swap_remove(rand::random_range(0..count)), count)
                }
                DiscoveryKind::MissingScores => Found::MostPlayed(needed.swap_remove(0)),
            })
        };
        self.discovering = true;
        let discovery = VariantDiscovery {
            requester,
            command,
            participants,
        };
        Ok(async move {
            Completed::Discovery {
                discovery,
                selected: query.await,
            }
        })
    }
    /// Tells the table which achievements its game unlocked, in a chat message for each, and
    /// tells each player who is still at the table about theirs.
    pub(super) async fn announce_achievements(
        &mut self,
        unlocked: &[crate::achievements::Unlocked],
        names: &std::collections::HashMap<i32, String>,
    ) -> CommandResult<()> {
        if unlocked.is_empty() {
            return Ok(());
        }
        let messages: Vec<_> = unlocked
            .iter()
            .filter_map(|u| {
                let name = names.get(&u.user)?;
                Some(server_chat(
                    self.table.id,
                    &format!("{name} unlocked an achievement: {}", u.achievement.name),
                ))
            })
            .collect();
        let mut next = self.candidate();
        push_chat(&mut next, messages.iter().map(|m| (None, m.clone())))?;
        self.persist(next).await?;
        let mut e = self.effects();
        for message in &messages {
            self.add_chat(&mut e, message);
        }
        for u in unlocked {
            let Some(attendee) = UserId::new(u.user).and_then(|user| self.attendees.get(&user))
            else {
                continue;
            };
            e.messages.push((
                attendee.session.clone(),
                frame(
                    hanabi_protocol::event::ACHIEVEMENT_UNLOCKED,
                    hanabi_protocol::AchievementUnlocked {
                        id: u.achievement.id,
                        name: u.achievement.name.into(),
                        description: u.achievement.description(),
                    },
                ),
            ));
        }
        self.publish(e).await
    }
    pub(super) async fn finish_discovery(
        &mut self,
        query: VariantDiscovery,
        found: Result<Found>,
    ) -> CommandResult<()> {
        ensure_or_reject!(
            self.attending(&query.requester),
            "Variant requester is no longer at this table."
        );
        let count = query.participants.len();
        let (text, selected) = match found? {
            Found::RandomCurated(variant, choices) => (
                if choices == 1 {
                    format!(
                        "There is only one variant left that everyone needs the {count}-player max score in: {}",
                        variant.name
                    )
                } else {
                    format!(
                        "Here is a random variant (of {choices} total) that everyone needs the {count}-player max score in: {}",
                        variant.name
                    )
                },
                Some(variant.id),
            ),
            Found::RandomPopular(variant, choices) => (
                format!(
                    "This team has the {count}-player max score in every curated variant{}. Here is {} that no one here has the {count}-player max score in: {}",
                    no_achievement_variant(count),
                    if choices == 1 {
                        "the most played variant".to_owned()
                    } else {
                        format!("a random variant out of the {choices} most played")
                    },
                    variant.name
                ),
                Some(variant.id),
            ),
            Found::RandomAchievement(variant, choices) => (
                format!(
                    "This team has the {count}-player max score in every curated variant. Here is a random variant (of {choices} total) that someone here needs for an achievement: {}",
                    variant.name
                ),
                Some(variant.id),
            ),
            Found::MostNeededForAchievements(variant, players) => (
                format!(
                    "This team has the {count}-player max score in every curated variant. The variant that the most players here need for an achievement ({players} of {count}): {}",
                    variant.name
                ),
                Some(variant.id),
            ),
            Found::CuratedMissing => (self.missing_scores_link(&query.participants), None),
            Found::MostPlayed(variant) => (
                format!(
                    "This team has the {count}-player max score in every curated variant{}. The most played variant that no one here has the {count}-player max score in: {}",
                    no_achievement_variant(count),
                    variant.name
                ),
                Some(variant.id),
            ),
            Found::AllMaxed => (
                format!(
                    "This team has the {count}-player max score in every variant. Create a new variant!"
                ),
                None,
            ),
        };
        // The command shows who asked for the result.
        let command = authored_chat(self.table.id, &query.requester.name, &query.command);
        let message = server_chat(self.table.id, &text);
        let mut next = self.candidate();
        push_chat(
            &mut next,
            [
                (Some(query.requester.user), command.clone()),
                (None, message.clone()),
            ],
        )?;
        self.persist(next).await?;
        let mut effects = self.effects();
        self.add_chat(&mut effects, &command);
        self.add_chat(&mut effects, &message);
        if let Some(variant) = selected
            && matches!(self.table.phase, Phase::Pregame { .. })
            && self.table.players().len() == query.participants.len()
            && self
                .table
                .players()
                .iter()
                .all(|player| query.participants.iter().any(|(id, _)| player.is(*id)))
            && let Some(owner) = self
                .attendees
                .get(&self.table.owner.user_id)
                .filter(|a| self.attending(&a.session))
        {
            let mut options = self.table.options.clone();
            options.variant_id = variant;
            let proposal = options_suggestion(
                self.table.id,
                &options,
                &self.table.name,
                self.table.max_players,
                &self.table.extra,
            );
            effects.messages.push((
                owner.session.clone(),
                frame(hanabi_protocol::event::TABLE_SETTINGS_SUGGESTION, proposal),
            ));
        }
        self.publish(effects).await
    }
    pub(super) async fn chat_presence(
        &mut self,
        session: Arc<Session>,
        typing: bool,
    ) -> CommandResult<()> {
        let a = self.attendance_mut(&session).or_reject("Not attending.")?;
        let notify = typing && a.typing_until.is_none();
        if typing {
            a.typing_until = Some(Instant::now() + TYPING_TIMEOUT);
        } else {
            self.chat_read.insert(session.user, self.table.chat.len());
        }
        if notify {
            let mut e = self.effects();
            self.typing_messages(&mut e, session.user, &session.name, true);
            self.publish(e).await?;
        }
        Ok(())
    }
    pub(super) async fn chat(&mut self, session: Arc<Session>, msg: &str) -> CommandResult<()> {
        ensure_or_reject!(self.attending(&session), "Not attending.");
        let text = crate::accounts::normalize_chat(msg).map_err(CommandError::rejected)?;
        self.charge_chat(session.user)?;
        let command = ChatCommand::parse(&text);
        if let Some(response) = command.as_ref().and_then(ChatCommand::general_response) {
            let responses = match response {
                crate::lobby::GeneralResponse::Private(response) => {
                    let mut e = self.effects();
                    let message = private_server_chat(self.table.id, &session.name, &response);
                    e.messages
                        .push((session, frame(hanabi_protocol::event::CHAT, message)));
                    return self.publish(e).await;
                }
                crate::lobby::GeneralResponse::Public(response) => vec![response],
                crate::lobby::GeneralResponse::Runtime { command, args } => {
                    self.info.runtime_response(command, &args)
                }
            };
            let mut messages = vec![authored_chat(self.table.id, &session.name, &text)];
            messages.extend(
                responses
                    .iter()
                    .map(|response| server_chat(self.table.id, response)),
            );
            let mut next = self.candidate();
            push_chat(
                &mut next,
                messages.iter().enumerate().map(|(index, message)| {
                    let author = (index == 0).then_some(session.user);
                    (author, message.clone())
                }),
            )?;
            self.persist(next).await?;
            let mut e = self.effects();
            for message in messages {
                self.add_chat(&mut e, &message);
            }
            self.stop_typing(&mut e, &session);
            return self.publish(e).await;
        }
        if let Some(ChatCommand {
            kind: CommandKind::Table(table_command),
            args,
            ..
        }) = &command
        {
            return self
                .chat_command(session, &text, *table_command, args)
                .await;
        }
        // Only its sender sees an unknown command. Bots read commands that start with another
        // character, such as "!setall".
        if let Some(command) = command
            .as_ref()
            .filter(|command| matches!(command.kind, CommandKind::Unknown))
        {
            let message =
                private_server_chat(self.table.id, &session.name, &command.invalid_response());
            let mut e = self.effects();
            e.messages
                .push((session, frame(hanabi_protocol::event::CHAT, message)));
            return self.publish(e).await;
        }
        let message = authored_chat(self.table.id, &session.name, &text);
        let mut next = self.candidate();
        push_chat(&mut next, [(Some(session.user), message.clone())])?;
        self.persist(next).await?;
        let mut e = self.effects();
        self.add_chat(&mut e, &message);
        self.stop_typing(&mut e, &session);
        self.publish(e).await
    }
    /// The author of a message that everyone sees no longer types. The clients take the author off
    /// their lists when they get the message, so the server must forget too. Otherwise, it does
    /// not announce the next time that the author types.
    fn stop_typing(&mut self, e: &mut Effects, session: &Session) {
        let typing = self
            .attendees
            .get_mut(&session.user)
            .is_some_and(|a| a.typing_until.take().is_some());
        if typing {
            self.typing_messages(e, session.user, &session.name, false);
        }
    }
    pub(super) async fn chat_command(
        &mut self,
        session: Arc<Session>,
        text: &str,
        command: TableChatCommand,
        args: &[&str],
    ) -> CommandResult<()> {
        if matches!(command, TableChatCommand::Seed | TableChatCommand::Id) {
            let reply = self.game_detail(command);
            let message = private_server_chat(self.table.id, &session.name, &reply);
            let mut e = self.effects();
            e.messages
                .push((session, frame(hanabi_protocol::event::CHAT, message)));
            return self.publish(e).await;
        }
        let mut next = self.candidate();
        if command == TableChatCommand::Tags {
            let messages = if matches!(self.table.phase, Phase::Replay { .. }) {
                let id = self
                    .table
                    .game()
                    .context("A replay command ran without a game")?
                    .game_id;
                // A replay of uploaded JSON has no game in the database, so it has no tags.
                let tags = match id {
                    Some(id) => crate::archive::tags(&self.store.primary, id)
                        .await?
                        .unwrap_or_default(),
                    None => vec![],
                };
                let tags = tags
                    .into_iter()
                    .map(|t| t.tag)
                    .collect::<std::collections::BTreeSet<_>>();
                if tags.is_empty() {
                    vec!["There are not yet any tags for this game.".to_owned()]
                } else {
                    let mut lines =
                        vec!["The list of tags for this game is as follows:".to_owned()];
                    lines.extend(
                        tags.iter()
                            .enumerate()
                            .map(|(index, tag)| format!("{}) {}", index + 1, tag)),
                    );
                    lines
                }
            } else {
                vec!["You can only perform this command while in a replay.".to_owned()]
            };
            ensure_or_reject!(
                self.attending(&session),
                "Tag reader is no longer at this table."
            );
            let command = authored_chat(self.table.id, &session.name, text);
            let messages = messages
                .iter()
                .map(|text| server_chat(self.table.id, text))
                .collect::<Vec<_>>();
            push_chat(
                &mut next,
                std::iter::once((Some(session.user), command.clone()))
                    .chain(messages.iter().map(|message| (None, message.clone()))),
            )?;
            self.persist(next).await?;
            let mut e = self.effects();
            for message in std::iter::once(command).chain(messages) {
                self.add_chat(&mut e, &message);
            }
            self.stop_typing(&mut e, &session);
            return self.publish(e).await;
        }
        if let TableChatCommand::Split { automatic } = command {
            return self.split(session, args, automatic).await;
        }
        ensure_or_reject!(
            session.user == self.table.owner.user_id,
            "Only the table owner can use that command."
        );
        let Phase::Pregame {
            players, kicked, ..
        } = &mut next.phase
        else {
            reject!("This command requires a pregame table.");
        };
        let (notice, kicked_user) = match command {
            TableChatCommand::Kick => {
                ensure_or_reject!(args.len() == 1, "Expected /kick [username].");
                let index = players
                    .iter()
                    .position(|p| {
                        crate::accounts::normalize_string(&p.name)
                            == crate::accounts::normalize_string(args[0])
                    })
                    .or_reject("Player not found.")?;
                ensure_or_reject!(
                    !players[index].is(session.user),
                    "You cannot kick yourself."
                );
                let player = players.remove(index);
                let user = player.user()?;
                kicked.push(user);
                // Otherwise, the table would restore them as a spectator when they reconnect.
                next.shadows.remove(&user);
                (
                    format!("Successfully kicked \"{}\" from the game.", player.name),
                    user,
                )
            }
            TableChatCommand::Impostor => {
                ensure_or_reject!(
                    players.len() >= MIN_IMPOSTOR_PLAYERS,
                    "Impostor requires at least {MIN_IMPOSTOR_PLAYERS} players."
                );
                let chosen = rand::random_range(0..players.len());
                let mut e = self.effects();
                for (i, p) in players.iter().enumerate() {
                    if let Some(a) = p.id.and_then(|id| self.attendees.get(&id)) {
                        let message = private_server_chat(
                            self.table.id,
                            &a.session.name,
                            if i == chosen {
                                "You are an IMPOSTOR."
                            } else {
                                "You are a CREWMATE."
                            },
                        );
                        e.messages.push((
                            a.session.clone(),
                            frame(hanabi_protocol::event::CHAT, message),
                        ));
                    }
                }
                return self.publish(e).await;
            }
            // The table runs the variant search before its chat.
            _ => bail_internal!("The table chat got an unexpected command: {command:?}"),
        };
        let authored = authored_chat(self.table.id, &session.name, text);
        let notice = server_chat(self.table.id, &notice);
        push_chat(
            &mut next,
            [
                (Some(session.user), authored.clone()),
                (None, notice.clone()),
            ],
        )?;
        self.persist(next).await?;
        let mut e = self.effects();
        if let Some(a) = self.attendees.remove(&kicked_user) {
            self.credit_review([&a], Instant::now());
            self.departed_typing_messages(&mut e, &a);
            e.leave(a.session);
        }
        self.pregame_messages(&mut e);
        self.add_chat(&mut e, &authored);
        self.add_chat(&mut e, &notice);
        self.stop_typing(&mut e, &session);
        self.publish(e).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use anyhow::ensure;

    #[test]
    fn a_trim_counts_the_chat_that_it_keeps() -> Result<()> {
        let message = |text: &str| TableChat {
            id: None,
            user: None,
            message: server_chat(TableId::new(1).unwrap(), text),
        };
        let mut chat: Vec<_> = (0..MAX_KEPT_CHAT_MESSAGES)
            .map(|_| message("Saved"))
            .collect();
        let mut bytes = ChatBytes::default();
        ensure!(
            bytes.trim(&mut chat)? == 0,
            "A chat within the limits lost messages"
        );
        // A save gives each message its archive ID after the trim measured it.
        for (saved, id) in chat.iter_mut().zip(1_000_000..) {
            saved.id = Some(id);
        }
        chat.push(message("New"));
        ensure!(
            bytes.trim(&mut chat)? > 0,
            "A chat past the limits kept every message"
        );
        let mut size = 0;
        for kept in &chat {
            size += serde_json::to_vec(kept)?.len();
        }
        let counted = bytes.of(&chat)?;
        ensure!(
            counted == size,
            "The chat takes {size} bytes, but the table counts {counted}"
        );
        Ok(())
    }
}
