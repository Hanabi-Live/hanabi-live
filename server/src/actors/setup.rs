use super::chat::table_notice;
use crate::errors::CommandResult;
use crate::{
    game::Options,
    model::{
        ExtraOptions, FORMAT, Phase, ReplayState, Snapshot, TableSnapshot, engine_options,
        num_players, wire_options,
    },
    store::{Saved, Store},
    transport::Session,
};
use hanabi_protocol::{MAX_SEED_LENGTH, MAX_TABLE_NAME_LENGTH, Turn};
use std::{collections::BTreeMap, fmt::Write as _};
use time::OffsetDateTime;

/// The longest table password, in bytes.
const MAX_TABLE_PASSWORD_BYTES: usize = 1024;

/// The settings of a table that a player requests: its name, options, player limit, and custom
/// seed.
pub(super) struct RequestedSettings {
    pub(super) name: String,
    pub(super) options: Options,
    pub(super) max_players: usize,
    pub(super) extra: ExtraOptions,
}

impl RequestedSettings {
    /// Reads and checks the settings of a request.
    pub(super) async fn read(
        store: &Store,
        requested: &hanabi_protocol::TableSettings,
    ) -> CommandResult<Self> {
        let settings = crate::variants::requested_settings(&store.primary, requested).await?;
        let settings = Self {
            name: table_name(&settings.name)?,
            options: table_options(&settings.options)?,
            max_players: usize::from(settings.max_players),
            extra: requested_extra(&settings)?,
        };
        settings.options.variant()?;
        Ok(settings)
    }
    /// The settings that `table` has now.
    pub(super) fn of(table: &TableSnapshot) -> Self {
        Self {
            name: table.name.clone(),
            options: table.options.clone(),
            max_players: table.max_players,
            extra: table.extra.clone(),
        }
    }
    /// The settings as the lobby and the table's players see them.
    pub(super) fn wire(&self) -> hanabi_protocol::TableSettings {
        table_settings(&self.name, self.max_players, &self.options, &self.extra)
    }
}

/// Reads the options that a table requests. It rejects a deck that cannot deal to the fewest
/// players, because such a table can never start.
pub(super) fn table_options(requested: &hanabi_protocol::GameOptions) -> CommandResult<Options> {
    let options = engine_options(requested)?;
    hanabi_engine::ensure_deck_deals(&options)?;
    Ok(options)
}

/// Reads a requested table name: trimmed, cut to the longest name, and checked.
pub(super) fn table_name(requested: &str) -> CommandResult<String> {
    let name = crate::accounts::truncate_to_max_chars(requested.trim(), MAX_TABLE_NAME_LENGTH)
        .trim_end()
        .to_owned();
    ensure_or_reject!(!name.is_empty(), "Table names cannot be blank.");
    validate_table_name(&name)?;
    Ok(name)
}

/// A table name that ends with `suffix`. It cuts `base` so that the name is not too long.
pub(super) fn name_with_suffix(base: &str, suffix: &str) -> String {
    format!(
        "{}{suffix}",
        crate::accounts::truncate_to_max_chars(base, MAX_TABLE_NAME_LENGTH - suffix.len())
    )
}

fn validate_table_name(name: &str) -> CommandResult<()> {
    ensure_or_reject!(
        name.chars().all(|c| c.is_alphanumeric()
            || unicode_normalization::char::is_combining_mark(c)
            || " _!#$'()+,-.:;=?@".contains(c)),
        "Invalid table name."
    );
    ensure_or_reject!(
        crate::accounts::max_consecutive_marks(name) <= crate::accounts::MAX_CONSECUTIVE_MARKS,
        "Table names cannot contain more than {} consecutive diacritics.",
        crate::accounts::MAX_CONSECUTIVE_MARKS
    );
    Ok(())
}

/// Reads a requested seed: blank deals the next seed that none of the players have played.
pub(super) fn requested_seed(seed: Option<&str>) -> CommandResult<Option<String>> {
    let seed = seed.unwrap_or_default().trim();
    ensure_or_reject!(
        seed.chars().count() <= MAX_SEED_LENGTH,
        "Seeds cannot be longer than {MAX_SEED_LENGTH} characters."
    );
    ensure_or_reject!(
        crate::model::is_valid_seed(seed),
        "Seeds can only contain letters, numbers, and hyphens."
    );
    Ok((!seed.is_empty()).then(|| seed.into()))
}

/// The seed after a requested one, counting up its trailing number: "game-9" becomes "game-10",
/// "007" becomes "008", and "game" becomes "game1". No requested seed stays none.
///
/// The next seed is never longer than `MAX_SEED_LENGTH`. A seed that has no room for another
/// digit loses the end of its text. A seed of only nines at that length starts again at zero.
pub(super) fn next_requested_seed(seed: Option<&str>) -> Option<String> {
    let seed = seed?;
    let split = seed
        .rfind(|c: char| !c.is_ascii_digit())
        .map_or(0, |i| i + 1);
    let (prefix, number) = seed.split_at(split);
    // Count up the digits as text, so that a number of any length works.
    let mut digits = number.as_bytes().to_vec();
    let counted = digits.iter().rposition(|digit| *digit != b'9');
    for digit in &mut digits[counted.map_or(0, |i| i + 1)..] {
        *digit = b'0';
    }
    match counted {
        Some(i) => digits[i] += 1,
        None if digits.len() < MAX_SEED_LENGTH => digits.insert(0, b'1'),
        None => {}
    }
    let room = MAX_SEED_LENGTH.saturating_sub(digits.len());
    let mut next = crate::accounts::truncate_to_max_chars(prefix, room).to_owned();
    next.extend(digits.into_iter().map(char::from));
    Some(next)
}

/// Reads the custom seed that a table requests.
fn requested_extra(request: &hanabi_protocol::TableSettings) -> CommandResult<ExtraOptions> {
    Ok(ExtraOptions {
        set_seed_suffix: requested_seed(request.seed_suffix.as_deref())?,
        ..ExtraOptions::default()
    })
}
/// A table's settings as the lobby and its players see them, with its custom seed.
pub(super) fn table_settings(
    name: &str,
    max_players: usize,
    options: &Options,
    extra: &ExtraOptions,
) -> hanabi_protocol::TableSettings {
    hanabi_protocol::TableSettings {
        name: name.into(),
        max_players: num_players(max_players),
        options: wire_options(options),
        seed_suffix: extra.set_seed_suffix.clone(),
    }
}
/// The lines of a chat message that list how `settings` differ from the settings of `table`.
pub(super) fn option_changes(table: &TableSnapshot, settings: &RequestedSettings) -> String {
    let RequestedSettings {
        name,
        options,
        max_players,
        extra,
    } = settings;
    let max_players = *max_players;
    let current = &table.options;
    let mut changes = String::new();
    // Each change is on its own line.
    let mut add = |label: &str, value: &str| {
        write!(changes, "\n{label}: {value}").expect("writing to a string cannot fail");
    };
    if *name != table.name {
        add("Table Name", name);
    }
    if options.variant_id != current.variant_id {
        add(
            "Variant",
            &options
                .variant()
                .expect("the server holds only options whose variant the engine has")
                .name,
        );
    }
    if options.time_control != current.time_control {
        match options.time_control {
            Some(time) => add(
                "Timed",
                &format!("{} / {}", time.base_seconds, time.per_turn_seconds),
            ),
            None => add("Timed", "No"),
        }
    }
    let seed = &extra.set_seed_suffix;
    if *seed != table.extra.set_seed_suffix {
        add("Seed", seed.as_deref().unwrap_or("Any"));
    }
    if max_players != table.max_players {
        add("Max Players", &max_players.to_string());
        if max_players < table.players().len() {
            add("Warning", "Players above the new limit will be removed.");
        }
    }
    changes
}
pub(super) fn replay_table(
    mut snapshot: Snapshot,
    shared: bool,
    spoiler_free: bool,
    owner: hanabi_protocol::UserRef,
) -> TableSnapshot {
    let id = snapshot.table_id;
    let owner_id = owner.user_id;
    let options = snapshot.game.options.clone();
    for player in &mut snapshot.players {
        player.id = None;
    }
    let name = format!(
        "{} replay for {}",
        if shared { "Shared" } else { "Solo" },
        snapshot.game_id.map_or_else(
            || {
                let owner_name = owner.username.as_str();
                format!(
                    "{owner_name}{} JSON game",
                    if owner_name.ends_with('s') { "'" } else { "'s" }
                )
            },
            |id| format!("game #{id}")
        )
    );
    TableSnapshot {
        format: FORMAT.into(),
        id,
        name,
        owner,
        visible: shared,
        max_players: snapshot.players.len(),
        password_hash: None,
        extra: ExtraOptions {
            no_write_to_database: true,
            custom_seed: snapshot.seed.clone(),
            ..ExtraOptions::default()
        },
        created: OffsetDateTime::now_utc(),
        options,
        phase: Phase::Replay {
            snapshot: Box::new(snapshot),
            replay: ReplayState {
                leader: owner_id,
                segment: Turn::default(),
                efficiency_modifier: hanabi_protocol::EfficiencyModifier::default(),
                hypothetical: false,
                hypothetical_actions: vec![],
                show_drawn_cards: false,
                hypothetical_position: None,
                spoiler_free,
                restart_declined: vec![],
            },
            runtime: crate::model::ReplayRuntime::default(),
        },
        chat: vec![],
        shadows: BTreeMap::new(),
    }
}
/// A request to create a table or a replay, decoded from its wire contract.
pub(super) enum Creation {
    Table(hanabi_protocol::TableCreateRequest),
    Replay(hanabi_protocol::ReplayCreateRequest),
}
pub(super) async fn prepare_table(
    store: &Store,
    session: &Session,
    creation: Creation,
) -> CommandResult<(TableSnapshot, Saved, Vec<String>)> {
    ensure_or_reject!(session.active(), "Stale session.");
    let id = store.allocate_table().await?;
    let result = async {
        let r = match creation {
            Creation::Table(r) => r,
            Creation::Replay(r) => {
                let (shared, spoiler_free) = match r.visibility {
                    hanabi_protocol::ReplayVisibility::Solo {} => (false, false),
                    hanabi_protocol::ReplayVisibility::Shared { spoiler_free, .. } => {
                        (true, spoiler_free)
                    }
                };
                let mut warnings = vec![];
                let mut custom_seed = None;
                let snapshot = match &r.source {
                    hanabi_protocol::ReplaySource::Imported { game } => {
                        crate::variants::variant_for_recipe(
                            &store.primary,
                            &game.options.variant_recipe,
                        )
                        .await?;
                        let imported = super::replay_helpers::parse(game)?;
                        warnings.clone_from(&imported.warnings);
                        custom_seed = Some(imported.custom_seed.clone());
                        super::replay_helpers::snapshot(imported, id, session.user)
                    }
                    hanabi_protocol::ReplaySource::Saved { game_id } => {
                        crate::archive::replay(&store.primary, *game_id, id, session.user).await?
                    }
                };
                let mut table = replay_table(snapshot, shared, spoiler_free, session.user_ref());
                if let Some(seed) = custom_seed {
                    table.extra.custom_seed = seed;
                }
                let mut saved = Saved::default();
                store.save(&mut table, &mut saved).await?;
                // Temporary: measures how often spoiler-free reviews are used, to decide whether
                // to remove them.
                tracing::info_span!("table", id = %id).in_scope(|| {
                    tracing::info!(
                        "Created a {} replay (spoiler-free: {}) for user: {}",
                        if shared { "shared" } else { "solo" },
                        spoiler_free,
                        session.user,
                    );
                });
                return Ok((table, saved, warnings));
            }
        };
        let RequestedSettings {
            name,
            options,
            max_players,
            extra,
        } = RequestedSettings::read(store, &r.settings).await?;
        let variant = options.variant()?;
        let player = crate::stats::player(&store.primary, &session.identity, variant.id).await?;
        let password_hash = match r.password {
            Some(password) => {
                ensure_or_reject!(
                    password.len() <= MAX_TABLE_PASSWORD_BYTES,
                    "Passwords cannot be longer than {MAX_TABLE_PASSWORD_BYTES} bytes."
                );
                Some(crate::accounts::hash_password(&session.ip, password).await?)
            }
            None => None,
        };
        ensure_or_reject!(session.active(), "Creator disconnected during preparation.");
        let mut table = TableSnapshot {
            format: FORMAT.into(),
            id,
            name,
            owner: session.user_ref(),
            visible: true,
            options,
            max_players,
            password_hash,
            extra,
            created: OffsetDateTime::now_utc(),
            phase: Phase::Pregame {
                players: vec![player],
                kicked: vec![],
                runtime: crate::model::PregameRuntime::default(),
            },
            chat: vec![],
            shadows: BTreeMap::new(),
        };
        // Records when the table was created, for players who join later.
        table_notice(&mut table, &format!("{} created the table.", session.name));
        let mut saved = Saved::default();
        store.save(&mut table, &mut saved).await?;
        tracing::info_span!("table", id = %id).in_scope(|| {
            tracing::info!("Account {} created the table.", session.user);
        });
        Ok((table, saved, vec![]))
    }
    .await;
    if result.is_err() {
        let _ = store.remove(id, 0).await;
    }
    result
}
