//! The variants that games can use: the `variants` table, and the engine's copy of it.

use anyhow::{Context, Result, ensure};
use sqlx::PgPool;
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;

/// Adds each variant of the `variants` table to the engine, so that games and live tables can use
/// it. Returns the ID and the name of each one that it added. A variant that the engine refuses,
/// such as one whose rules a new release changed, is left out, with why, so that it does not stop
/// the server. Its games cannot be read.
pub(crate) async fn add_variants(
    database: impl sqlx::PgExecutor<'_>,
) -> Result<(Vec<i32>, Vec<String>)> {
    let rows = sqlx::query!("SELECT id, recipe FROM variants ORDER BY id")
        .fetch_all(database)
        .await
        .context("Failed to read the variants")?;
    let mut ids = Vec::with_capacity(rows.len());
    let mut names = Vec::with_capacity(rows.len());
    for row in rows {
        let added = u32::try_from(row.id)
            .map_err(anyhow::Error::from)
            .and_then(|id| {
                let generated = hanabi_engine::recipe_name(&row.recipe)?;
                // Two recipes never have the same name, unless `recipe_name` has a bug. A name must
                // name one variant, so this one takes its ID as well. The server still starts.
                let name =
                    if hanabi_engine::get_variant(&generated).is_ok_and(|other| other.id != id) {
                        tracing::error!(
                            "Variant {id} (\"{}\") has the name of another variant: {generated}",
                            row.recipe
                        );
                        format!("{generated} #{id}")
                    } else {
                        generated
                    };
                hanabi_engine::add_variant(hanabi_engine::variant_from_recipe(
                    &row.recipe,
                    id,
                    &name,
                )?)
            });
        match added {
            Ok(variant) => {
                ids.push(row.id);
                names.push(variant.name.clone());
            }
            Err(error) => crate::errors::Report::from_error(
                format!("Adding variant {} (\"{}\")", row.id, row.recipe),
                &error,
            )
            .log(),
        }
    }
    Ok((ids, names))
}

/// Adds the variants of the `variants` table to the engine (see `add_variants`), and records the
/// name that the engine gives each one. Then it creates each curated variant that the table does
/// not have.
pub(crate) async fn record_variants(primary: &PgPool) -> Result<()> {
    let (ids, names) = add_variants(primary).await?;
    // A name is unique, and the database checks that for each row that a statement changes. Thus,
    // first clear each recorded name that now names another ID.
    let mut transaction = primary.begin().await?;
    sqlx::query!(
        "UPDATE variants SET name = NULL
         WHERE name = ANY($2) AND NOT EXISTS (
             SELECT FROM UNNEST($1::integer[], $2::text[]) AS named(id, name)
             WHERE named.id = variants.id AND named.name = variants.name
         )",
        &ids,
        &names
    )
    .execute(&mut *transaction)
    .await
    .context("Failed to clear the old variant names")?;
    sqlx::query!(
        "UPDATE variants SET name = named.name
         FROM UNNEST($1::integer[], $2::text[]) AS named(id, name)
         WHERE variants.id = named.id AND variants.name IS DISTINCT FROM named.name",
        &ids,
        &names
    )
    .execute(&mut *transaction)
    .await
    .context("Failed to record the variant names")?;
    transaction.commit().await?;
    record_curated_variants(primary).await
}

/// Deletes each variant that has no games, is not curated, and that no live table uses, such as one
/// that a pregame chose and then left. Its statistics go with it, so that a new variant can take
/// its ID without them. `in_use` holds the variant IDs of the live tables.
pub(crate) async fn delete_unused_variants(primary: &PgPool, in_use: &[u32]) -> Result<()> {
    let in_use = in_use
        .iter()
        .map(|&id| i32::try_from(id))
        .collect::<Result<Vec<_>, _>>()?;
    let curated: Vec<String> = curated_recipes().cloned().collect();
    let mut transaction = primary.begin().await?;
    sqlx::query!("LOCK TABLE variants IN EXCLUSIVE MODE")
        .execute(&mut *transaction)
        .await?;
    let unused = sqlx::query_scalar!(
        "SELECT id FROM variants
         WHERE id <> ALL($1) AND recipe <> ALL($2)
             AND NOT EXISTS (SELECT FROM games WHERE games.variant_id = variants.id)",
        &in_use,
        &curated
    )
    .fetch_all(&mut *transaction)
    .await
    .context("Failed to find the unused variants")?;
    if unused.is_empty() {
        return Ok(());
    }
    // Deleting a variant deletes its statistics.
    sqlx::query!("DELETE FROM variants WHERE id = ANY($1)", &unused)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    tracing::info!("Deleted {} unused variants: {unused:?}", unused.len());
    Ok(())
}

/// Creates each curated variant that the `variants` table does not have, so that every curated
/// variant has an ID before a table uses it.
async fn record_curated_variants(primary: &PgPool) -> Result<()> {
    let recipes: Vec<String> = curated_recipes().cloned().collect();
    let missing = sqlx::query_scalar!(
        r#"SELECT recipe AS "recipe!" FROM UNNEST($1::text[]) WITH ORDINALITY AS curated(recipe, n)
           WHERE NOT EXISTS (SELECT FROM variants WHERE variants.recipe = curated.recipe)
           ORDER BY n"#,
        &recipes
    )
    .fetch_all(primary)
    .await
    .context("Failed to read the curated variants")?;
    for recipe in missing {
        ensure!(
            hanabi_engine::canonical_recipe(&recipe)? == recipe,
            "The suits of the curated recipe \"{recipe}\" are not in the canonical order"
        );
        // A test checks that each curated recipe is the most canonical one of its game, so it needs
        // no search, which would make the startup slow.
        add_variant(primary, &recipe)
            .await
            .with_context(|| format!("Failed to create the curated variant \"{recipe}\""))?;
    }
    Ok(())
}

/// Held while the server creates a variant, so that the next one sees its ID in the engine. Tests
/// share the engine between databases.
static CREATING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// The variant of a recipe for a new table: the variant of `table_recipe`, which the server creates
/// and names if no variant has it. A recipe whose parts do not work together is refused.
pub(crate) async fn variant_for_recipe(
    primary: &PgPool,
    recipe: &str,
) -> crate::errors::CommandResult<&'static hanabi_engine::Variant> {
    let recipe = table_recipe(recipe, &CancellationToken::new()).await?;
    Ok(add_variant(primary, &recipe).await?)
}

/// The variant that a new table with this recipe gets, as its name and recipe, without creating
/// it. A recipe whose parts do not work together is refused. A cancelled search is refused
/// silently, since a newer request or the end of the connection replaced it.
pub(crate) async fn table_variant(
    recipe: &str,
    cancel: &CancellationToken,
) -> crate::errors::CommandResult<hanabi_protocol::VariantListEntry> {
    let recipe = table_recipe(recipe, cancel).await?;
    let name = match hanabi_engine::find_variant_by_recipe(&recipe)? {
        Some(variant) => variant.name.clone(),
        None => hanabi_engine::recipe_name(&recipe)?,
    };
    Ok(hanabi_protocol::VariantListEntry { name, recipe })
}

/// The recipe of the variant that a new table with this recipe gets: the most canonical recipe
/// that plays the same game (see `hanabi_engine::most_canonical_recipe`).
async fn table_recipe(
    recipe: &str,
    cancel: &CancellationToken,
) -> crate::errors::CommandResult<String> {
    use crate::errors::CommandError;
    let rejected = |error: anyhow::Error| CommandError::rejected(format!("{error:#}"));
    let recipe = hanabi_engine::canonical_recipe(recipe).map_err(rejected)?;
    // The variants that the server adds have the most canonical recipe of their game, so the search
    // can only find the same variant.
    if let Some(variant) = hanabi_engine::find_variant_by_recipe(&recipe).map_err(rejected)?
        && hanabi_engine::find_variant_that_plays_like(variant)?
            .is_some_and(|best| best.id == variant.id)
    {
        return Ok(recipe);
    }
    let requested = hanabi_engine::variant_from_recipe(&recipe, 0, &recipe).map_err(rejected)?;
    most_canonical_recipe(requested, cancel)
        .await?
        .ok_or_else(|| CommandError::Rejected {
            message: "A newer request replaced this search.".to_owned(),
            silent: true,
        })
}

/// The variant of a recipe, which must be canonical and valid: the one that the engine has, or a
/// new one that the server creates and names.
async fn add_variant(primary: &PgPool, recipe: &str) -> Result<&'static hanabi_engine::Variant> {
    if let Some(variant) = record_known(primary, recipe).await? {
        return Ok(variant);
    }
    let generated = hanabi_engine::recipe_name(recipe)?;
    let variant = hanabi_engine::variant_from_recipe(recipe, 0, &generated)?;
    let _creating = CREATING.lock().await;
    if let Some(variant) = record_known(primary, recipe).await? {
        return Ok(variant);
    }
    let (id, name) = record_variant(primary, recipe, &generated, None).await?;
    let id = u32::try_from(id)?;
    hanabi_engine::add_variant(hanabi_engine::Variant {
        id,
        name,
        ..variant
    })
}

/// The engine's variant of the recipe, if it has one, after recording it in the database.
async fn record_known(
    primary: &PgPool,
    recipe: &str,
) -> Result<Option<&'static hanabi_engine::Variant>> {
    let Some(variant) = hanabi_engine::find_variant_by_recipe(recipe)? else {
        return Ok(None);
    };
    let generated = hanabi_engine::recipe_name(&variant.recipe)?;
    record_variant(primary, &variant.recipe, &generated, Some(variant)).await?;
    Ok(Some(variant))
}

/// The most canonical recipe that plays the same game as `variant`, or `None` if `cancel` was
/// cancelled first. The search can take seconds, so it runs on a blocking thread, and the server
/// keeps its result for each game. Only one search runs at a time, so that searches cannot take up
/// every core of the server.
async fn most_canonical_recipe(
    variant: hanabi_engine::Variant,
    cancel: &CancellationToken,
) -> Result<Option<String>> {
    static FOUND: std::sync::LazyLock<
        std::sync::Mutex<std::collections::HashMap<hanabi_engine::GameKey, String>>,
    > = std::sync::LazyLock::new(Default::default);
    static SEARCH: Semaphore = Semaphore::const_new(1);
    let poisoned = |_| anyhow::anyhow!("The variant search is poisoned");
    let key = hanabi_engine::game_key(&variant);
    let found =
        || -> Result<Option<String>> { Ok(FOUND.lock().map_err(poisoned)?.get(&key).cloned()) };
    if let Some(recipe) = found()? {
        return Ok(Some(recipe));
    }
    let _search = tokio::select! {
        () = cancel.cancelled() => return Ok(None),
        permit = SEARCH.acquire() => permit?,
    };
    // The search before this one could have found the same game.
    if let Some(recipe) = found()? {
        return Ok(Some(recipe));
    }
    let cancel = cancel.clone();
    let recipe = tokio::task::spawn_blocking(move || {
        hanabi_engine::most_canonical_recipe(&variant, || cancel.is_cancelled())
    })
    .await??;
    if let Some(recipe) = &recipe {
        FOUND.lock().map_err(poisoned)?.insert(key, recipe.clone());
    }
    Ok(recipe)
}

/// The settings that a table request asks for, with the recipe of the variant that its recipe names
/// (see `variant_for_recipe`).
pub(crate) async fn requested_settings(
    primary: &PgPool,
    settings: &hanabi_protocol::TableSettings,
) -> crate::errors::CommandResult<hanabi_protocol::TableSettings> {
    let variant = variant_for_recipe(primary, &settings.options.variant_recipe).await?;
    let mut settings = settings.clone();
    settings.options.variant_recipe.clone_from(&variant.recipe);
    Ok(settings)
}

/// Records a variant with this recipe, which must be canonical and valid, in the `variants` table,
/// unless the table has one. A variant that the engine has keeps its ID. A new one takes the lowest
/// ID that neither the table nor the engine has. A new one takes the name `generated`, which
/// `recipe_name` gives the recipe. Returns its ID and name.
async fn record_variant(
    primary: &PgPool,
    recipe: &str,
    generated: &str,
    known: Option<&hanabi_engine::Variant>,
) -> Result<(i32, String)> {
    let recorded = |row: Option<(i32, Option<String>)>| -> Result<Option<(i32, String)>> {
        let Some((id, name)) = row else {
            return Ok(None);
        };
        if let Some(known) = known {
            ensure!(
                u32::try_from(id)? == known.id,
                "The database records the recipe \"{recipe}\" as variant {id}, but the engine has it as variant {}",
                known.id
            );
        }
        Ok(Some((id, name.unwrap_or_else(|| generated.to_owned()))))
    };
    let row = sqlx::query!("SELECT id, name FROM variants WHERE recipe = $1", recipe)
        .fetch_optional(primary)
        .await?;
    if let Some(found) = recorded(row.map(|row| (row.id, row.name)))? {
        return Ok(found);
    }
    // One creation at a time, so that two new variants never take the same ID. Plain reads of the
    // table go on meanwhile.
    let mut transaction = primary.begin().await?;
    sqlx::query!("LOCK TABLE variants IN EXCLUSIVE MODE")
        .execute(&mut *transaction)
        .await?;
    let row = sqlx::query!("SELECT id, name FROM variants WHERE recipe = $1", recipe)
        .fetch_optional(&mut *transaction)
        .await?;
    // Another request can have created it since the first read.
    let (id, name) = if let Some(found) = recorded(row.map(|row| (row.id, row.name)))? {
        found
    } else {
        let id = if let Some(known) = known {
            i32::try_from(known.id)?
        } else {
            let mut taken: std::collections::HashSet<i32> =
                sqlx::query_scalar!("SELECT id FROM variants")
                    .fetch_all(&mut *transaction)
                    .await?
                    .into_iter()
                    .collect();
            for variant in hanabi_engine::every_variant()? {
                taken.insert(i32::try_from(variant.id)?);
            }
            (0..=i32::MAX)
                .find(|id| !taken.contains(id))
                .context("Every variant ID is taken")?
        };
        // Two recipes never have the same name, unless `recipe_name` has a bug. The fault posts an
        // alert, so that the bug is fixed.
        let taken = sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT FROM variants WHERE name = $1) AS "taken!""#,
            generated
        )
        .fetch_one(&mut *transaction)
        .await?;
        if taken {
            return Err(crate::errors::Fault::new(
                hanabi_protocol::NoticeCode::ServerDataInvalid,
                format!(
                    "The new variant \"{recipe}\" has the name of another variant: {generated}"
                ),
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            )
            .into());
        }
        let name = generated.to_owned();
        sqlx::query!(
            "INSERT INTO variants (id, recipe, name) VALUES ($1, $2, $3)",
            id,
            recipe,
            name
        )
        .execute(&mut *transaction)
        .await?;
        (id, name)
    };
    transaction.commit().await?;
    Ok((id, name))
}

/// The groups of curated variants. See `CuratedVariantGroup`.
fn curated_variant_groups() -> &'static [hanabi_protocol::CuratedVariantGroup] {
    static GROUPS: std::sync::OnceLock<Vec<hanabi_protocol::CuratedVariantGroup>> =
        std::sync::OnceLock::new();
    GROUPS.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../packages/data/src/json/curatedVariants.json"
        ))
        .expect("curatedVariants.json is valid")
    })
}

/// The recipes of the curated variants, in the order of `curatedVariants.json`.
pub(crate) fn curated_recipes() -> impl Iterator<Item = &'static String> {
    curated_variant_groups()
        .iter()
        .flat_map(|group| &group.recipes)
}

/// The curated variants, in the order of `curatedVariants.json`. The server creates each one at
/// startup.
pub(crate) fn curated_variants() -> Result<Vec<&'static hanabi_engine::Variant>> {
    curated_recipes()
        .map(|recipe| {
            hanabi_engine::find_variant_by_recipe(recipe)?
                .with_context(|| format!("The curated variant \"{recipe}\" was not created"))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::accounts::test_support::TestDb;

    #[tokio::test]
    async fn startup_records_the_name_of_each_variant() -> Result<()> {
        let Some(db) = TestDb::create().await else {
            return Ok(());
        };
        let ids = sqlx::query_scalar!("SELECT id FROM variants WHERE id > 0 ORDER BY id")
            .fetch_all(&db.pool)
            .await?;
        let [first, second, third, ..] = ids[..] else {
            anyhow::bail!("The test database has only {} variants", ids.len());
        };
        // A database from before names, a name that changed since, and a name that now names
        // another variant.
        sqlx::query!(
            "UPDATE variants SET name = NULL WHERE id <> $1 AND id <> $2",
            first,
            second
        )
        .execute(&db.pool)
        .await?;
        sqlx::query!(
            "UPDATE variants SET name = 'Six Suits' WHERE id = $1",
            first
        )
        .execute(&db.pool)
        .await?;
        let third_name = hanabi_engine::get_variant_by_id(u32::try_from(third)?)?
            .name
            .clone();
        sqlx::query!(
            "UPDATE variants SET name = $1 WHERE id = $2",
            third_name,
            second
        )
        .execute(&db.pool)
        .await?;
        record_variants(&db.pool).await?;
        for row in sqlx::query!("SELECT id, name FROM variants")
            .fetch_all(&db.pool)
            .await?
        {
            let variant = hanabi_engine::get_variant_by_id(u32::try_from(row.id)?)?;
            ensure!(
                row.name.as_ref() == Some(&variant.name),
                "Variant {} was recorded as {:?}, not {}",
                row.id,
                row.name,
                variant.name
            );
        }
        Ok(())
    }
    #[tokio::test]
    async fn startup_adds_the_variants_of_the_database() -> Result<()> {
        let Some(db) = TestDb::create().await else {
            return Ok(());
        };
        // Far above the IDs that the other tests create.
        let id: i32 = 30_000;
        let recipe = "r-y-g-b-ra-wh_2crit_alt";
        let name = hanabi_engine::recipe_name(recipe)?;
        sqlx::query!(
            "INSERT INTO variants (id, recipe, name) VALUES ($1, $2, $3)",
            id,
            recipe,
            name
        )
        .execute(&db.pool)
        .await?;
        record_variants(&db.pool).await?;
        let variant = hanabi_engine::get_variant_by_id(u32::try_from(id)?)?;
        ensure!(variant.name == name && variant.recipe == recipe);
        Ok(())
    }
    #[tokio::test]
    async fn a_new_variant_takes_the_lowest_id_that_no_variant_has() -> Result<()> {
        let Some(db) = TestDb::create().await else {
            return Ok(());
        };
        // A variant far above the others leaves a gap below it.
        let high: i32 = 29_000;
        sqlx::query!(
            "INSERT INTO variants (id, recipe) VALUES ($1, 'r-y-g-b-ra-wh_2crit_nb')",
            high
        )
        .execute(&db.pool)
        .await?;
        let created = variant_for_recipe(&db.pool, "r-y-g-b-bk-wh_4crit_alt").await?;
        let id = i32::try_from(created.id)?;
        ensure!(id < high, "The new variant took ID {id}, above the gap");
        // Every lower ID is taken, in this database or by a variant of another test's database.
        let recorded: std::collections::HashSet<i32> =
            sqlx::query_scalar!("SELECT id FROM variants")
                .fetch_all(&db.pool)
                .await?
                .into_iter()
                .collect();
        for lower in 0..id {
            ensure!(
                recorded.contains(&lower)
                    || hanabi_engine::get_variant_by_id(u32::try_from(lower)?).is_ok(),
                "ID {lower} is free"
            );
        }
        Ok(())
    }
    #[tokio::test]
    async fn a_table_with_a_new_recipe_creates_its_variant_once() -> Result<()> {
        let Some(db) = TestDb::create().await else {
            return Ok(());
        };
        let recipe = "r-y-g-b-bk-wh_3crit_alt";
        let created = variant_for_recipe(&db.pool, recipe).await?;
        ensure!(created.name == hanabi_engine::recipe_name(recipe)?);
        // The same recipe, and the same suits in another order, use it.
        ensure!(variant_for_recipe(&db.pool, recipe).await?.id == created.id);
        ensure!(
            variant_for_recipe(&db.pool, "bk-r-y-g-b-wh_3crit_alt")
                .await?
                .id
                == created.id
        );
        let rows = sqlx::query_scalar!(
            r#"SELECT COUNT(*) AS "count!" FROM variants WHERE recipe = $1"#,
            recipe
        )
        .fetch_one(&db.pool)
        .await?;
        ensure!(rows == 1, "{rows} variants were created");
        // Suits that differ only in their colors play the same game, so they use the variant of
        // its most canonical recipe, which takes the first colors and suits of the catalog.
        let cardinal = variant_for_recipe(&db.pool, "r-y-g-b-cobalt-wh_3crit_alt").await?;
        ensure!(
            cardinal.recipe == "r-y-g-b-cardinal-wh_3crit_alt",
            "{}",
            cardinal.recipe
        );
        ensure!(
            variant_for_recipe(&db.pool, "r-y-g-b-indigo-wh_3crit_alt")
                .await?
                .id
                == cardinal.id
        );
        ensure!(
            variant_for_recipe(&db.pool, "r-y-g-b-magenta-wh_3crit_alt")
                .await?
                .id
                != cardinal.id
        );
        ensure!(
            variant_for_recipe(&db.pool, "r-y-g-b-p_cm_nm")
                .await
                .is_err(),
            "A recipe whose parts conflict was accepted"
        );
        Ok(())
    }
    #[tokio::test]
    async fn a_new_variant_with_the_name_of_another_fails() -> Result<()> {
        let Some(db) = TestDb::create().await else {
            return Ok(());
        };
        let pool = db.pool.clone();
        let recipe = table_recipe("r-y-g-b-bk-wh_3crit_nb", &CancellationToken::new())
            .await
            .map_err(|_| anyhow::anyhow!("The recipe was refused"))?;
        let name = hanabi_engine::recipe_name(&recipe)?;
        sqlx::query!(
            "INSERT INTO variants (id, recipe, name) VALUES ($1, 'other', $2)",
            i32::MAX,
            name
        )
        .execute(&pool)
        .await?;
        let failure = variant_for_recipe(&pool, &recipe).await.err();
        ensure!(
            matches!(
                &failure,
                Some(crate::errors::CommandError::Unavailable(fault))
                    if fault.code == hanabi_protocol::NoticeCode::ServerDataInvalid
            ),
            "The variant was created: {failure:?}"
        );
        Ok(())
    }
    #[tokio::test]
    async fn two_games_that_differ_in_their_normal_suits_both_get_variants() -> Result<()> {
        let Some(db) = TestDb::create().await else {
            return Ok(());
        };
        // Each is the most canonical recipe of its game, and only their normal suits differ.
        let with_blue = variant_for_recipe(&db.pool, "r-y-g-b-jade-pr").await?;
        let with_purple = variant_for_recipe(&db.pool, "r-y-g-p-jade-pr").await?;
        ensure!(
            with_blue.recipe == "r-y-g-b-jade-pr",
            "{}",
            with_blue.recipe
        );
        ensure!(
            with_purple.recipe == "r-y-g-p-jade-pr",
            "{}",
            with_purple.recipe
        );
        ensure!(
            with_blue.name != with_purple.name,
            "Both are named {}",
            with_blue.name
        );
        Ok(())
    }
}
