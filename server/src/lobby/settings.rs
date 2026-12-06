use anyhow::{Result, ensure};
use hanabi_protocol::UserId;
use serde_json::Value;
use sqlx::PgPool;

/// A user's preferences, using the client-facing names. The database stores only the values a
/// user changed; everything else comes from `Default`.
pub use hanabi_protocol::Settings;
use hanabi_protocol::{OptionalSetting, SettingsChange};

/// Every setting with its default value, keyed by its client-facing name.
pub(super) fn defaults() -> serde_json::Map<String, Value> {
    match serde_json::to_value(Settings::default()) {
        Ok(Value::Object(map)) => map,
        _ => unreachable!("settings serialize to an object"),
    }
}

pub async fn get_settings(pool: &PgPool, id: UserId) -> Result<Settings> {
    let stored = sqlx::query_scalar!("SELECT settings FROM users WHERE id=$1", id.get())
        .fetch_optional(pool)
        .await?
        .unwrap_or_else(|| Value::Object(serde_json::Map::new()));
    // A change that removes a setting or makes a value invalid also migrates the stored settings.
    hanabi_protocol::validate::<Settings>(&stored)?;
    Ok(serde_json::from_value(stored)?)
}

/// The user's last games in which [`recent_variants`] looks for variants. The limit keeps the query
/// fast for a user who played thousands of games.
const RECENT_VARIANT_GAMES: i64 = 200;

/// The recipes of the variants of the user's last games, as `Welcome::recent_variants` describes
/// them.
pub async fn recent_variants(pool: &PgPool, id: UserId) -> Result<Vec<String>> {
    let basic: Vec<String> = hanabi_protocol::BASIC_VARIANT_RECIPES
        .iter()
        .map(|&recipe| recipe.to_owned())
        .collect();
    Ok(sqlx::query_scalar!(
        "SELECT variants.recipe
         FROM (
             SELECT games.variant_id, MAX(games.id) AS last_game_id
             FROM (
                 SELECT game_id FROM game_participants
                 WHERE user_id=$1 ORDER BY game_id DESC LIMIT $2
             ) AS recent
             JOIN games ON games.id=recent.game_id
             GROUP BY games.variant_id
         ) AS played
         JOIN variants ON variants.id=played.variant_id
         WHERE variants.recipe <> ALL($3)
         ORDER BY played.last_game_id DESC
         LIMIT $4",
        id.get(),
        RECENT_VARIANT_GAMES,
        &basic,
        i64::try_from(hanabi_protocol::MAX_RECENT_VARIANTS)?
    )
    .fetch_all(pool)
    .await?)
}

/// Stores a change to a user's settings in one statement. A setting changed to its default, and an
/// optional setting that is cleared, are removed, so that changing a default later reaches everyone
/// who never chose it.
pub async fn set_settings(
    pool: &PgPool,
    id: UserId,
    change: &SettingsChange,
    cleared: &[OptionalSetting],
) -> Result<()> {
    let defaults = defaults();
    let Value::Object(changes) = serde_json::to_value(change)? else {
        unreachable!("a settings change serializes to an object")
    };
    let mut removed: Vec<String> = cleared
        .iter()
        .map(|setting| setting.name().to_owned())
        .collect();
    let mut stored = serde_json::Map::new();
    for (name, value) in changes {
        if defaults.get(&name) == Some(&value) {
            removed.push(name);
        } else {
            stored.insert(name, value);
        }
    }
    let updated = sqlx::query!(
        "UPDATE users SET settings = (settings || $2::jsonb) - $3::text[] WHERE id=$1",
        id.get(),
        Value::Object(stored),
        &removed
    )
    .execute(pool)
    .await?;
    ensure!(updated.rows_affected() == 1, "The user does not exist.");
    Ok(())
}
