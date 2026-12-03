//! The lobby: connection status, users, settings, tables, game history, and pregame tables.

#[cfg_attr(
    not(test),
    expect(
        clippy::wildcard_imports,
        reason = "the payloads use the crate's shared constants, types, and schema helpers"
    )
)]
use super::*;

/// Sent before a graceful restart or stop closes the connection. The client plays the shutdown
/// sound and reconnects.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServerShutdown {
    /// Plain text explaining the downtime, present only when an administrator gave a reason. A
    /// newline starts a new line.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub message: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum LobbyStatus {
    Loading {},
    Error(Notice),
    Ready {},
}

/// A user's presence in the lobby's user list.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct User {
    #[serde(flatten)]
    pub user: UserRef,
    pub activity: Activity,
    pub h_group_conventions: bool,
    /// The highest H-Group level that this user wants to play at. Absent when they did not choose
    /// one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub h_group_level: Option<HGroupLevel>,
    pub bot: bool,
    pub inactive: bool,
}

/// What a user is doing, and at which table. A solo replay is private, so it does not name its
/// table.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Activity {
    Lobby {},
    Pregame { table_id: TableId },
    Playing { table_id: TableId },
    Spectating { table_id: TableId },
    SoloReplay {},
    SharedReplay { table_id: TableId },
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UserRemoved {
    pub user_id: UserId,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Friends {
    pub friends: Vec<Username>,
}

/// The users whom we have blocked. It does not include the users who have blocked us.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Blocked {
    pub blocked: Vec<Username>,
}

/// A problem that the client shows: an `error` message, after which the connection closes, a
/// recoverable `warning`, a lobby statistics failure, or the body of a JSON HTTP error response. The
/// text is plain text, which the client escapes; a newline starts a new line. A server failure
/// also names its typed cause, and its text ends with the diagnostic ID that its log entry carries.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Notice {
    #[schemars(length(min = 1))]
    pub message: String,
    /// The typed cause of a server failure.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<NoticeCode>,
    /// The server's client release, with the code `outdatedClient`, so that the client can show
    /// both releases.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub latest_version: Option<String>,
}

impl Notice {
    /// A notice that the client is from another release than `latest`.
    pub fn outdated_client(message: impl Into<String>, latest: impl Into<String>) -> Self {
        Self {
            code: Some(NoticeCode::OutdatedClient),
            latest_version: Some(latest.into()),
            ..Self::new(message)
        }
    }

    /// A notice without a typed cause, such as a refused command.
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            code: None,
            latest_version: None,
        }
    }
}

/// Defines `Settings`, with each setting's default, and `SettingsChange`, which changes some of
/// them. An optional setting has no default: a user can leave it unset.
macro_rules! settings {
    (
        required {
            $($(#[$attr:meta])* $field:ident: $ty:ty = $default:expr,)+
        }
        optional {
            $($(#[$optional_attr:meta])* $optional:ident: $optional_ty:ty,)+
        }
    ) => {
        /// A user's preferences. Missing fields take their default, so stored settings only need
        /// the values a user changed.
        #[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
        #[serde(default, rename_all = "camelCase", deny_unknown_fields)]
        pub struct Settings {
            $($(#[$attr])* pub $field: $ty,)+
            $(
                $(#[$optional_attr])*
                #[serde(skip_serializing_if = "Option::is_none")]
                pub $optional: Option<$optional_ty>,
            )+
        }

        impl Default for Settings {
            fn default() -> Self {
                Self {
                    $($field: $default,)+
                    $($optional: None,)+
                }
            }
        }

        /// New values for some of a user's settings. An absent setting stays as it is.
        #[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        pub struct SettingsChange {
            $(
                $(#[$attr])*
                #[serde(skip_serializing_if = "Option::is_none")]
                pub $field: Option<$ty>,
            )+
            $(
                $(#[$optional_attr])*
                #[serde(skip_serializing_if = "Option::is_none")]
                pub $optional: Option<$optional_ty>,
            )+
        }
    };
}

settings! {
    required {
        desktop_notification: bool = false,
        sound_move: SoundMove = SoundMove::All,
        sound_timer: bool = true,
        /// Shows the dark theme outside of a game instead of the light one.
        dark_mode: bool = false,
        keldon_mode: bool = false,
        /// Shows games in the redesigned game screen, which is in testing. Players opt in.
        new_ui: bool = false,
        colorblind_mode: bool = false,
        real_life_mode: bool = false,
        reverse_hands: bool = false,
        style_numbers: bool = false,
        show_timer_in_untimed: bool = false,
        /// Leaves out the animations that only decorate the game.
        reduced_motion: bool = false,
        volume: Volume = Volume(DEFAULT_VOLUME),
        /// Lets a player choose a play or a discard before their turn comes.
        preplay: bool = false,
        /// Uses the speedrun controls: a click on a card makes a move at once.
        speedrun_features: bool = false,
        h_group_conventions: bool = false,
        create_table: CreateTableSettings = CreateTableSettings::default(),
    }
    optional {
        /// The highest H-Group level that this user wants to play at. Absent when they did not
        /// choose one; `SettingsRequest::cleared` removes it.
        h_group_level: HGroupLevel,
    }
}

/// The table that the "Create Game" form starts from: the last one that the user created. Missing
/// fields take their defaults.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateTableSettings {
    pub max_players: NumPlayers,
    /// The options of that table, exactly as it had them: without a clock when it was untimed.
    pub options: GameOptions,
}

/// The first message after connecting.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Welcome {
    #[serde(flatten)]
    pub user: UserRef,
    pub muted: bool,
    pub first_time_user: bool,
    pub settings: Settings,
    pub friends: Vec<Username>,
    /// The users whom we have blocked, as in [`Blocked`].
    pub blocked: Vec<Username>,
    /// Ongoing games the user is a player in.
    pub playing_at_tables: Vec<TableId>,
    /// The tables that the user spectated and did not leave, newest table first, each with the seat
    /// they shadowed there, if any. A user who closes the page while spectating stays at that table,
    /// so this can list more than one. The client sends one back as a `tableSpectate` request to
    /// return to it.
    pub spectating_at_tables: Vec<TableSpectateRequest>,
    /// The users who are online. The `user` and `userRemoved` events change the list.
    pub users: Vec<User>,
    /// The tables in the lobby. The `table` and `tableRemoved` events change the list.
    pub tables: Vec<Table>,
}

/// The variant that a `variantPreview` request names.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VariantPreview {
    /// Absent for a recipe that no variant has yet. The server creates its variant when a table
    /// first uses it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variant_id: Option<VariantId>,
    #[schemars(length(min = 1))]
    pub name: String,
    #[schemars(length(min = 1))]
    pub recipe: String,
    pub max_score: Score,
}

/// A game's options. Missing fields take their defaults. The player count is not an option: a game
/// has one player name for each seat, and a table counts the players who join it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct GameOptions {
    pub variant_id: VariantId,
    /// The clock of a timed game. Absent when the game is untimed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_control: Option<TimeControl>,
    pub deck_plays: bool,
    pub empty_clues: bool,
    pub one_extra_card: bool,
    pub one_less_card: bool,
    pub all_or_nothing: bool,
}

/// A game's options without its variant, for the payloads that name the variant by its recipe:
/// the replay format and the table requests. Missing fields take their defaults.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct OptionsWithoutVariant {
    /// The clock of a timed game. Absent when the game is untimed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_control: Option<TimeControl>,
    pub deck_plays: bool,
    pub empty_clues: bool,
    pub one_extra_card: bool,
    pub one_less_card: bool,
    pub all_or_nothing: bool,
}

impl OptionsWithoutVariant {
    /// The options of a game of this variant.
    #[must_use]
    pub fn with_variant(&self, variant_id: VariantId) -> GameOptions {
        GameOptions {
            variant_id,
            time_control: self.time_control,
            deck_plays: self.deck_plays,
            empty_clues: self.empty_clues,
            one_extra_card: self.one_extra_card,
            one_less_card: self.one_less_card,
            all_or_nothing: self.all_or_nothing,
        }
    }
}

/// Must match `hanabi_engine::Options::default()`; a server test checks this.
impl Default for GameOptions {
    fn default() -> Self {
        Self {
            variant_id: DEFAULT_VARIANT_ID,
            time_control: None,
            deck_plays: false,
            empty_clues: false,
            one_extra_card: false,
            one_less_card: false,
            all_or_nothing: false,
        }
    }
}

/// The clock of a timed game.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimeControl {
    pub base_seconds: BaseSeconds,
    pub per_turn_seconds: PerTurnSeconds,
}

/// A table's name, player limit, options, and seed, as its owner sets them and as tables report
/// them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableSettings {
    pub name: String,
    pub max_players: NumPlayers,
    pub options: GameOptions,
    /// The end of the seed that the table chooses: "123" in a 3-player game of No Variant deals
    /// `p3v0s123`. Absent when the server deals the next seed that none of the players have played.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub seed_suffix: Option<String>,
}

/// The recipe of a variant that a payload does not name: No Variant.
pub(crate) fn default_variant() -> String {
    DEFAULT_VARIANT_RECIPE.to_owned()
}

pub(crate) fn is_default_variant(recipe: &str) -> bool {
    recipe == DEFAULT_VARIANT_RECIPE
}

/// A table's settings in `tableCreate`, `tableUpdate`, and `tableSettingsSuggestion`:
/// `TableSettings` with the variant named by its recipe.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableSettingsRequest {
    pub name: String,
    pub max_players: NumPlayers,
    /// The recipe of the table's variant. The server uses the variant of the recipe, or of the same
    /// suits in another order, or creates it. Absent for No Variant.
    #[serde(
        default = "default_variant",
        skip_serializing_if = "is_default_variant"
    )]
    #[schemars(length(min = 1))]
    pub variant: String,
    #[serde(default)]
    pub options: OptionsWithoutVariant,
    /// See `TableSettings`.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(length(min = 1))]
    pub seed_suffix: Option<String>,
}

impl TableSettingsRequest {
    /// The settings of a table of this variant.
    #[must_use]
    pub fn with_variant(&self, variant_id: VariantId) -> TableSettings {
        TableSettings {
            name: self.name.clone(),
            max_players: self.max_players,
            options: self.options.with_variant(variant_id),
            seed_suffix: self.seed_suffix.clone(),
        }
    }
}

impl GameOptions {
    /// These options without the variant.
    #[must_use]
    pub const fn without_variant(&self) -> OptionsWithoutVariant {
        OptionsWithoutVariant {
            time_control: self.time_control,
            deck_plays: self.deck_plays,
            empty_clues: self.empty_clues,
            one_extra_card: self.one_extra_card,
            one_less_card: self.one_less_card,
            all_or_nothing: self.all_or_nothing,
        }
    }
}

impl TableSettings {
    /// These settings, with the variant named by this recipe.
    #[must_use]
    pub fn request(&self, recipe: &str) -> TableSettingsRequest {
        TableSettingsRequest {
            name: self.name.clone(),
            max_players: self.max_players,
            variant: recipe.to_owned(),
            options: self.options.without_variant(),
            seed_suffix: self.seed_suffix.clone(),
        }
    }

    /// A table with this name and the default settings.
    pub fn named(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            max_players: NumPlayers::default(),
            options: GameOptions::default(),
            seed_suffix: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Spectator {
    #[serde(flatten)]
    pub user: UserRef,
    /// The seat being shadowed, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadowing_player_index: Option<PlayerIndex>,
}

// Send a `UserRef` when the client sends the user back in a request or acts on the account, such
// as a table's owner or a spectator who can take the lead. Send the ID with the name, not alone, so
// that the client does not have to find the name. Otherwise, send a `Username`. This is a plain
// comment because the types that flatten `UserRef` take its doc comment as their description.
/// A user, by ID and by name. A successful `/login` and `/api/v1/identity` answer with the account.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UserRef {
    pub user_id: UserId,
    pub username: Username,
}

/// A table's new owner, who also leads its shared replay. The server sends it to everyone at the
/// table when the owner changes.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableOwner {
    pub table_id: TableId,
    pub owner: UserRef,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Spectators {
    pub table_id: TableId,
    pub spectators: Vec<Spectator>,
}

/// A table in the lobby's table list.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Table {
    pub table_id: TableId,
    pub settings: TableSettings,
    /// The name of the variant of `settings`, which a client does not know for a variant that the
    /// server created.
    #[schemars(length(min = 1))]
    pub variant_name: String,
    pub owner: UserRef,
    pub password_protected: bool,
    #[schemars(length(max = MAX_PLAYERS))]
    pub player_names: Vec<Username>,
    pub phase: TablePhase,
    pub spectators: Vec<Spectator>,
}

/// What a listed table is doing: waiting for its game to start, playing it, or showing a finished
/// game in a shared replay. The lobby does not list solo replays.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum TablePhase {
    Pregame {},
    Playing {
        /// The game's score, as a percentage of the maximum score.
        progress: Progress,
    },
    SharedReplay {
        /// The game that the replay shows. Absent when the game is not saved, such as an imported
        /// one.
        #[serde(skip_serializing_if = "Option::is_none")]
        game_id: Option<GameId>,
        /// The replay's turn, as a percentage of the game's turns.
        progress: Progress,
    },
}

/// A saved game, as the lists of games show it: a player's history, the games on a seed, and the
/// public lists.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameSummary {
    pub game_id: GameId,
    pub options: GameOptions,
    /// The name of the variant of `options`.
    #[schemars(length(min = 1))]
    pub variant_name: String,
    /// The max score of the variant of `options`.
    pub max_score: Score,
    pub seed: Seed,
    pub score: Score,
    pub num_turns: Turn,
    pub end_condition: EndCondition,
    pub started_at: Timestamp,
    pub finished_at: Timestamp,
    /// How many games used this seed.
    pub num_games_on_seed: Count,
    /// In seat order.
    #[schemars(length(min = MIN_PLAYERS, max = MAX_PLAYERS))]
    pub player_names: Vec<Username>,
    /// The game's tags, in alphabetical order.
    pub tags: Vec<String>,
}

/// A page of a list of games: a player's own history, the games on a seed, or a public list.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GamePage {
    pub games: Vec<GameSummary>,
    /// How many games the list has on all of its pages.
    pub total: Count,
}

/// A player's best score on a variant at one player count.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PregameBestScore {
    pub num_players: NumPlayers,
    pub score: Score,
    /// Whether the game used an option that keeps its score from counting as a normal one, such as
    /// "One Extra Card".
    pub modified: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PregameVariantStats {
    pub num_games: Count,
    /// The best score at each player count that has a game, by player count.
    #[schemars(length(max = MAX_PLAYERS - MIN_PLAYERS + 1))]
    pub best_scores: Vec<PregameBestScore>,
}

/// A pregame player's statistics: all of their games, and their games on the table's variant.
#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PregameStats {
    pub num_games: Count,
    pub variant: PregameVariantStats,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PregamePlayer {
    #[serde(flatten)]
    pub user: UserRef,
    /// Whether this player is connected and at the table.
    pub present: bool,
    pub stats: PregameStats,
}

/// A pregame's state, sent to the people at the table.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Pregame {
    pub table_id: TableId,
    pub settings: TableSettings,
    /// The rules of the variant of `settings`, as `GameInit` sends them.
    pub variant: VariantRules,
    pub owner: UserRef,
    #[schemars(length(max = MAX_PLAYERS))]
    pub players: Vec<PregamePlayer>,
    pub password_protected: bool,
}

/// Which moves play a sound: every move, only the moves that start the player's turn, or none.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum SoundMove {
    All,
    OnlyOwn,
    None,
}

named_enum! {
    /// The typed cause of a failure that a notice reports. The clients' schema cannot describe each
    /// code, so their descriptions are comments.
    pub enum NoticeCode {
        // A command that failed for a reason the server did not anticipate. Its report keeps the
        // server's own description, so the player can pass it on with the reference.
        CommandFailed => "commandFailed",
        // A command that no longer applies, such as one for a table that has ended. The client
        // shows nothing.
        CommandIgnored => "commandIgnored",
        ConnectionLimit => "connectionLimit",
        DatabaseConnectionFailed => "databaseConnectionFailed",
        DatabaseConstraintFailed => "databaseConstraintFailed",
        DatabaseDuplicate => "databaseDuplicate",
        DatabaseError => "databaseError",
        DatabaseLockTimeout => "databaseLockTimeout",
        DatabasePoolTimeout => "databasePoolTimeout",
        DatabaseQueryCancelled => "databaseQueryCancelled",
        DatabaseQueryTimeout => "databaseQueryTimeout",
        DatabaseReferenceConflict => "databaseReferenceConflict",
        DatabaseResultInvalid => "databaseResultInvalid",
        DatabaseTransactionConflict => "databaseTransactionConflict",
        DatabaseUnavailable => "databaseUnavailable",
        DiscordAnnouncementTimeout => "discordAnnouncementTimeout",
        DiscordChannelInvalid => "discordChannelInvalid",
        DiscordConfiguration => "discordConfiguration",
        // A failure that the report does not recognize.
        InternalOperationFailed => "internalOperationFailed",
        LiveStateUnavailable => "liveStateUnavailable",
        LobbyLoadTimeout => "lobbyLoadTimeout",
        LobbyQueueFull => "lobbyQueueFull",
        // The server stopped without a planned restart, after it saved the games. The client keeps
        // trying to connect, and reloads the page when the server is back.
        Maintenance => "maintenance",
        // A login for a username that has no account, when the client did not ask to create one. The
        // client asks the player to confirm before it creates the account.
        NoAccount => "noAccount",
        OperationTimeout => "operationTimeout",
        // A login or connection from a client of a different release. The client reloads the page.
        OutdatedClient => "outdatedClient",
        PasswordProcessingBusy => "passwordProcessingBusy",
        PasswordProcessingFailed => "passwordProcessingFailed",
        // A password check that waits for earlier ones from the same address.
        PasswordRateLimited => "passwordRateLimited",
        // A login to an account without a password. The client links to the password reset
        // instructions.
        PasswordResetRequired => "passwordResetRequired",
        PersistenceUncertain => "persistenceUncertain",
        RecordNotFound => "recordNotFound",
        SavedGameInconsistentPlayers => "savedGameInconsistentPlayers",
        SavedGameInvalidAction => "savedGameInvalidAction",
        SavedGameInvalidSeed => "savedGameInvalidSeed",
        SavedGameUnknownVariant => "savedGameUnknownVariant",
        ServerDataInvalid => "serverDataInvalid",
        // A command or request that arrives while the server starts or drains.
        ServerDraining => "serverDraining",
        ServerIoError => "serverIoError",
        ServerUnavailable => "serverUnavailable",
        SessionGenerationExhausted => "sessionGenerationExhausted",
        // A website connection without a valid session, such as with an expired cookie or after a
        // password change. The client shows the sign-in form.
        SignInRequired => "signInRequired",
        // The same account connected somewhere else.
        SessionReplaced => "sessionReplaced",
        TableFailed => "tableFailed",
        TableUnreadable => "tableUnreadable",
        UpstreamConnectionFailed => "upstreamConnectionFailed",
        UpstreamHttpError => "upstreamHttpError",
        UpstreamRequestInvalid => "upstreamRequestInvalid",
        UpstreamResponseInvalid => "upstreamResponseInvalid",
        UpstreamTimeout => "upstreamTimeout",
        UpstreamUnauthorized => "upstreamUnauthorized",
        WorkerFailed => "workerFailed",
    }
}

impl std::fmt::Display for NoticeCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.name())
    }
}
