//! The requests that clients send.
//!
//! Text that a person types has no length bounds here: the server trims it, checks it, and answers
//! a bad value with a warning that states the limit. The schemas bound only the structure, such as
//! an optional text that cannot be empty, since only its absence means that there is none.

#[cfg_attr(
    not(test),
    expect(
        clippy::wildcard_imports,
        reason = "the payloads use the crate's shared constants, types, and schema helpers"
    )
)]
use super::*;

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatRequest {
    pub text: String,
    /// The table whose chat the message is for. Absent means the lobby.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table_id: Option<TableId>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatPmRequest {
    pub text: String,
    pub recipient: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatPmHistoryRequest {
    pub limit: PageLimit,
    /// The other user in the conversation. Absent shows the messages with everyone.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub recipient: Option<String>,
}

/// Adds a user to, or removes them from, the sender's friends, links, or blocked users.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RelationshipRequest {
    pub username: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableJoinRequest {
    pub table_id: TableId,
    /// Absent when the user gives no password.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub password: Option<String>,
}

/// The owner handing the table, and the lead of its shared replay, to another user at it.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableSetOwnerRequest {
    pub table_id: TableId,
    pub user_id: UserId,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableStartRequest {
    pub table_id: TableId,
    /// The players that the owner saw seated. The server ignores a start from an outdated view.
    #[schemars(length(max = MAX_PLAYERS))]
    pub intended_player_ids: Vec<UserId>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableRestartRequest {
    pub table_id: TableId,
    /// Starts the new game at once with the same players. Otherwise, the new table waits in its
    /// pregame, so that people can join or leave first.
    pub start_now: bool,
}

/// A player in a shared replay saying whether they will play again if the leader restarts.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableRestartDeclineRequest {
    pub table_id: TableId,
    pub declined: bool,
}

/// A table to spectate, and the seat to shadow there, if any.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableSpectateRequest {
    pub table_id: TableId,
    /// The seat to shadow, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadowing_player_index: Option<PlayerIndex>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SettingsRequest {
    pub settings: SettingsChange,
    /// The optional settings to leave unset.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cleared: Vec<OptionalSetting>,
}

named_enum! {
    /// A setting that a user can leave unset, by its name in `Settings`.
    pub enum OptionalSetting {
        HGroupLevel => "hGroupLevel",
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UserInactiveRequest {
    pub inactive: bool,
}

/// An error that the website did not catch. The server logs it and alerts its developers.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClientErrorRequest {
    /// At most `MAX_CLIENT_ERROR_MESSAGE_LENGTH` characters.
    pub message: String,
    /// The stack trace, which names the script, line, and column of each call. At most
    /// `MAX_CLIENT_ERROR_STACK_LENGTH` characters.
    pub stack: String,
    /// Whether a translator, such as the browser's, changed the page's text. It replaces nodes
    /// that React manages, which can break React.
    pub translated: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TagSearchRequest {
    /// At most `MAX_TAG_LENGTH` characters. The server answers a longer or blank tag with a
    /// warning.
    pub tag: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableCreateRequest {
    pub settings: TableSettings,
    /// The recipe of the table's variant, in place of `settings.options.variantId`. The server
    /// uses the variant of the recipe, or of the same suits in another order, or creates it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub variant_recipe: Option<String>,
    /// Absent for a table without a password.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub password: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableUpdateRequest {
    pub table_id: TableId,
    pub settings: TableSettings,
    /// The recipe of the table's variant, in place of `settings.options.variantId`. The server
    /// uses the variant of the recipe, or of the same suits in another order, or creates it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub variant_recipe: Option<String>,
}

/// Who watches a replay: its creator alone, or anyone who joins it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ReplayVisibility {
    Solo {},
    Shared {
        /// For a saved game, spectate an existing shared replay of the same game instead of
        /// creating another one, if there is one.
        join_existing: bool,
        /// Hide what happens later in the game: the turn slider, jumping to the end, and future
        /// strikes.
        spoiler_free: bool,
    },
}

/// A request to watch a finished game.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReplayCreateRequest {
    pub source: ReplaySource,
    pub visibility: ReplayVisibility,
}

/// Asks which variant a recipe, an ID, or a name is. It creates no variant.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum VariantPreviewRequest {
    /// A recipe, or one with the same suits in another order.
    Recipe {
        #[schemars(length(min = 1))]
        recipe: String,
    },
    Id {
        variant_id: VariantId,
    },
    /// A name in any case, or the start of one, such as "rainbow (6".
    Name {
        #[schemars(length(min = 1))]
        name: String,
    },
}

/// The finished game that a replay shows: one from the database, or one imported in the replay
/// format.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ReplaySource {
    Saved { game_id: GameId },
    Imported { game: Box<ReplayGame> },
}

/// A turn in an ongoing game.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerActionRequest {
    pub table_id: TableId,
    pub action: PlayerAction,
}

/// Casts or takes back the sender's vote to end the game.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableTerminateVoteRequest {
    pub table_id: TableId,
    pub voted: bool,
}

/// Pauses or unpauses a timed game.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PauseRequest {
    pub table_id: TableId,
    pub paused: bool,
}

/// Asks to pause a timed game when the sender's turn comes, or withdraws that request. If it is
/// already their turn, a request to pause pauses the game at once.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PauseQueueRequest {
    pub table_id: TableId,
    pub queued: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NoteRequest {
    pub table_id: TableId,
    pub order: CardOrder,
    /// The server keeps at most `MAX_NOTE_LENGTH` characters of it.
    pub text: String,
}

/// Adds or removes one tag on the table's game.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TagRequest {
    pub table_id: TableId,
    /// At most `MAX_TAG_LENGTH` characters. The server answers a longer or blank tag with a
    /// warning.
    pub tag: String,
}

/// A shared-replay leader's action. The leader sends it, and the server applies it and relays it to
/// everyone watching.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReplayAction {
    pub table_id: TableId,
    pub action: ReplayLeaderAction,
}

/// What a shared-replay leader does.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum ReplayLeaderAction {
    /// Moves everyone to a turn.
    Turn {
        turn: Turn,
    },
    /// Points at a card, a player's name, or a part of the board.
    Arrow {
        /// Absent to clear the arrow.
        #[serde(skip_serializing_if = "Option::is_none")]
        target: Option<ReplayArrowTarget>,
    },
    Sound {
        sound: ReplaySoundEffect,
    },
    /// Moves the count of cards that the efficiency uses.
    Efficiency {
        modifier: EfficiencyModifier,
    },
    Hypothetical {
        control: HypotheticalControl,
    },
}

/// How a shared-replay leader changes the hypothetical.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum HypotheticalControl {
    Start {},
    End {},
    /// Adds the events of one move to the hypothetical, such as a play, the draw after it, and the
    /// next turn, or one changed card. Clients apply them together, as one move.
    Events {
        #[schemars(length(min = 1))]
        events: Vec<HypotheticalEvent>,
    },
    /// Undoes the hypothetical's last turn.
    Back {},
    /// Shows or hides the identities of cards drawn during the hypothetical.
    ShowDrawnCards {
        show: bool,
    },
    /// Shows a place on the hypothetical's timeline to everyone who follows the leader, without
    /// changing the hypothetical. Absent shows its newest move, the only place where the leader
    /// can make moves.
    Show {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        position: Option<HypotheticalPosition>,
    },
}
