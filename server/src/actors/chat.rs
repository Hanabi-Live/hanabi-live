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
use hanabi_protocol::{
    Chat, ChatAuthor, ChatMessage, MAX_PLAYERS, MIN_PLAYERS, TableId, TableVariantPickRequest,
    VariantChoice, VariantChoiceKind, VariantChoices,
};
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
/// How many of the most played variants that a team needs `/findvariant` offers, once the
/// team has every curated max score and no variant that everyone needs for an achievement.
const POPULAR_VARIANT_CHOICES: usize = 5;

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
/// its checkpoint. Older messages stay in `table_chat`.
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
    /// Keeps messages that `table_chat` does not hold yet. Returns how many messages it dropped.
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

/// Whether a table chat message asks for `/findvariant`, which offers the participants the curated
/// variants that they need, or else the variants that all of them need for an achievement, or else
/// the most played variants that they need.
pub(super) fn is_variant_discovery(message: &str) -> bool {
    crate::accounts::normalize_chat(message).is_ok_and(|text| {
        ChatCommand::parse(&text).is_some_and(|command| {
            matches!(
                command.kind,
                CommandKind::Table(TableChatCommand::FindVariant)
            )
        })
    })
}
/// A variant search: who asked, and whose scores it compares.
pub(super) struct VariantDiscovery {
    pub(super) requester: Arc<Session>,
    pub(super) participants: Vec<(UserId, String)>,
}

/// What a variant search found: the variants that it offers, or none when the participants have a
/// max score in every variant.
pub(super) type Found = Option<OfferedVariants>;

/// The variants that `/findvariant` offered to a player, who picks one of them.
pub(super) struct OfferedVariants {
    kind: VariantChoiceKind,
    /// The number of participants whose scores the search compared.
    num_players: usize,
    variants: Vec<OfferedVariant>,
}

/// A variant that `/findvariant` offered.
struct OfferedVariant {
    variant: &'static hanabi_engine::Variant,
    /// How many games of the variant the site has, for a most played variant.
    num_games: Option<hanabi_protocol::Count>,
}

impl From<&'static hanabi_engine::Variant> for OfferedVariant {
    fn from(variant: &'static hanabi_engine::Variant) -> Self {
        Self {
            variant,
            num_games: None,
        }
    }
}

impl OfferedVariants {
    /// How a chat message names a random variant of these, such as "a random curated variant (of
    /// 12) that no one here has the 3-player max score in".
    fn random_description(&self) -> String {
        let count = self.num_players;
        let choices = self.variants.len();
        match (self.kind, choices) {
            (VariantChoiceKind::Curated, 1) => format!(
                "the only curated variant that no one here has the {count}-player max score in"
            ),
            (VariantChoiceKind::Curated, _) => format!(
                "a random curated variant (of {choices}) that no one here has the {count}-player max score in"
            ),
            (VariantChoiceKind::Achievement, 1) => {
                "the only variant that everyone here needs for an achievement".into()
            }
            (VariantChoiceKind::Achievement, _) => format!(
                "a random variant (of {choices}) that everyone here needs for an achievement"
            ),
            (VariantChoiceKind::Popular, 1) => format!(
                "the most played variant that no one here has the {count}-player max score in"
            ),
            (VariantChoiceKind::Popular, _) => format!(
                "a random variant (of the {choices} most played) that no one here has the {count}-player max score in"
            ),
        }
    }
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
    /// The players of the pregame, whose scores `/findvariant` compares.
    fn score_participants(&self) -> CommandResult<Vec<(UserId, String)>> {
        let participants: Vec<_> = self
            .table
            .players()
            .iter()
            .filter_map(|p| Some((p.id?, p.name.clone())))
            .collect();
        ensure_or_reject!(
            hanabi_protocol::is_player_count(participants.len()),
            "This command requires {MIN_PLAYERS} to {MAX_PLAYERS} participants."
        );
        Ok(participants)
    }
    /// Starts a variant search. Returns the query that picks the variant; `finish_discovery`
    /// posts its result.
    pub(super) fn start_discovery(
        &mut self,
        requester: Arc<Session>,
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
                r#"SELECT variant_id,best_score AS "score!" FROM user_stats
                 WHERE user_id=ANY($1) AND num_players=$2 AND best_score IS NOT NULL"#,
                &ids,
                i16::try_from(count)?,
            )
            .fetch_all(&store.primary)
            .await?;
            let mut completed = HashSet::new();
            for row in rows {
                let id = u32::try_from(row.variant_id)?;
                if i32::from(row.score) == hanabi_engine::get_variant_by_id(id)?.max_score {
                    completed.insert(id);
                }
            }
            let curated: Vec<_> = crate::public_http::curated_variants()?
                .into_iter()
                .filter(|variant| !completed.contains(&variant.id))
                .map(OfferedVariant::from)
                .collect();
            let offer = |kind, variants| {
                Ok(Some(OfferedVariants {
                    kind,
                    num_players: count,
                    variants,
                }))
            };
            if !curated.is_empty() {
                return offer(VariantChoiceKind::Curated, curated);
            }
            // A game with fewer players does not count toward the achievements.
            if count >= usize::from(hanabi_protocol::MIN_ACHIEVEMENT_PLAYERS) {
                let mut wanted: Vec<_> = crate::achievements::needed_variants(&store.primary, &ids)
                    .await?
                    .into_iter()
                    .filter(|&(_, players)| players == ids.len())
                    .map(|(id, _)| id)
                    .collect();
                if !wanted.is_empty() {
                    wanted.sort_unstable();
                    let variants = wanted
                        .into_iter()
                        .map(|id| hanabi_engine::get_variant_by_id(id).map(OfferedVariant::from))
                        .collect::<Result<_>>()?;
                    return offer(VariantChoiceKind::Achievement, variants);
                }
            }
            // Each player of a game with a number of players counts the game once, so the counts of
            // the players with that number add up to that many times the variant's games.
            let played = sqlx::query!(
                r#"SELECT variant_id AS "variant_id!",
                     round(sum(games))::bigint AS "num_games!"
                   FROM (SELECT variant_id, sum(num_games)::numeric / num_players AS games
                         FROM user_stats GROUP BY variant_id, num_players) AS counts
                   GROUP BY variant_id ORDER BY sum(games) DESC, variant_id"#
            )
            .fetch_all(&store.primary)
            .await?;
            let mut needed = Vec::new();
            for row in played {
                if needed.len() == POPULAR_VARIANT_CHOICES {
                    break;
                }
                let Ok(variant) = hanabi_engine::get_variant_by_id(u32::try_from(row.variant_id)?)
                else {
                    continue;
                };
                if !completed.contains(&variant.id) {
                    needed.push(OfferedVariant {
                        variant,
                        num_games: Some(hanabi_protocol::Count::try_from(row.num_games)?),
                    });
                }
            }
            if needed.is_empty() {
                return Ok(None);
            }
            offer(VariantChoiceKind::Popular, needed)
        };
        self.discovering = true;
        let discovery = VariantDiscovery {
            requester,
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
    /// Whether a pick of `/findvariant` by `session` sets the table's variant, rather than suggests
    /// it.
    fn pick_selects(&self, session: &Session) -> bool {
        session.user == self.table.owner.user_id
    }
    /// Sends the variants that a search found to the player who asked for them.
    pub(super) async fn finish_discovery(
        &mut self,
        query: VariantDiscovery,
        found: Result<Found>,
    ) -> CommandResult<()> {
        let requester = query.requester;
        ensure_or_reject!(
            self.attending(&requester),
            "Variant requester is no longer at this table."
        );
        let mut e = self.effects();
        let Some(offered) = found? else {
            let message = private_server_chat(
                self.table.id,
                &requester.name,
                &format!(
                    "This team has the {}-player max score in every variant. Create a new variant!",
                    query.participants.len()
                ),
            );
            e.messages
                .push((requester, frame(hanabi_protocol::event::CHAT, message)));
            return self.publish(e).await;
        };
        let choices = VariantChoices {
            table_id: self.table.id,
            kind: offered.kind,
            num_players: hanabi_protocol::NumPlayers::try_from(offered.num_players)?,
            selects: self.pick_selects(&requester),
            variants: offered
                .variants
                .iter()
                .map(|offered| VariantChoice {
                    name: offered.variant.name.clone(),
                    recipe: offered.variant.recipe.clone(),
                    num_games: offered.num_games,
                })
                .collect(),
        };
        e.messages.push((
            requester.clone(),
            frame(hanabi_protocol::event::VARIANT_CHOICES, choices),
        ));
        self.offered_variants.insert(requester.user, offered);
        self.publish(e).await
    }
    /// Picks one of the variants that `/findvariant` offered, or a random one, before the game
    /// starts. The owner sets the table's variant. Anyone else suggests the variant in the chat,
    /// and the owner gets a button that sets it.
    pub(super) async fn pick_variant(
        &mut self,
        session: Arc<Session>,
        request: &TableVariantPickRequest,
    ) -> CommandResult<()> {
        ensure_or_reject!(self.attending(&session), "Not attending.");
        ensure_or_reject!(
            matches!(self.table.phase, Phase::Pregame { .. }),
            "You can only pick a variant before the game starts."
        );
        let offered = self
            .offered_variants
            .get(&session.user)
            .or_reject("Use /findvariant first.")?;
        let (variant, described) = match &request.recipe {
            Some(recipe) => (
                offered
                    .variants
                    .iter()
                    .find(|offered| offered.variant.recipe == *recipe)
                    .or_reject("/findvariant did not offer this variant.")?
                    .variant,
                "the variant".to_owned(),
            ),
            None => (
                offered.variants[rand::random_range(0..offered.variants.len())].variant,
                offered.random_description(),
            ),
        };
        let mut options = self.table.options.clone();
        options.variant_id = variant.id;
        hanabi_engine::ensure_deck_deals(&options)?;
        if self.pick_selects(&session) {
            let notice = format!("{} selects {described}: {}", session.name, variant.name);
            let (name, max_players, extra) = (
                self.table.name.clone(),
                self.table.max_players,
                self.table.extra.clone(),
            );
            return self
                .apply_settings(&session, options, name, max_players, extra, &notice)
                .await;
        }
        // A suggestion is a message in the table's chat, which a muted user cannot write to.
        ensure_or_reject!(
            !crate::accounts::is_muted(&self.store.primary, &session.ip).await?,
            "{}",
            super::MUTED
        );
        self.charge_chat(session.user)?;
        let message = server_chat(
            self.table.id,
            &format!("{} suggests {described}: {}", session.name, variant.name),
        );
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
            let suggestion = options_suggestion(
                self.table.id,
                &options,
                &self.table.name,
                self.table.max_players,
                &self.table.extra,
            );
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
        if matches!(
            command,
            TableChatCommand::Seed | TableChatCommand::Id | TableChatCommand::FindVariant
        ) {
            // A search in the pregame starts in the table's `client` instead.
            let reply = if command == TableChatCommand::FindVariant {
                "You can only find a variant before the game starts.".to_owned()
            } else {
                self.game_detail(command)
            };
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
        tracing::info!("Account {} kicked account {kicked_user}.", session.user);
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
