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
