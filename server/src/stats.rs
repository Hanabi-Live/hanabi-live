//! Players' derived statistics.

use crate::{
    model::{Player, Snapshot},
    store::{LockSpace, advisory_lock},
    transport::Identity,
};
use anyhow::{Context, Result};
use hanabi_protocol::{PregameStats, UserId};
use sqlx::PgPool;
use std::collections::BTreeMap;

/// A pregame player with their statistics on `variant`.
pub(crate) async fn player(pool: &PgPool, identity: &Identity, variant: u32) -> Result<Player> {
    Ok(Player {
        id: Some(identity.user),
        name: identity.name.clone(),
        bot: identity.bot,
        stats: pregame_stats(pool, identity.user, variant).await?,
    })
}

/// A player's statistics on `variant`, as pregame tables show them.
pub(crate) async fn pregame_stats(pool: &PgPool, id: UserId, variant: u32) -> Result<PregameStats> {
    Ok(pregame_stats_of(pool, &[id], variant)
        .await?
        .remove(&id)
        .unwrap_or_else(zero_stats))
}

/// Sets the statistics of each pregame player on `variant`, reading all of them at once.
pub(crate) async fn refresh_players(
    pool: &PgPool,
    players: &mut [Player],
    variant: u32,
) -> Result<()> {
    let ids = players.iter().filter_map(|p| p.id).collect::<Vec<_>>();
    let mut stats = pregame_stats_of(pool, &ids, variant).await?;
    for player in players {
        player.stats = player
            .id
            .and_then(|id| stats.remove(&id))
            .unwrap_or_else(zero_stats);
    }
    Ok(())
}

/// The statistics on `variant` of the users in `ids`, as pregame tables show them.
pub(crate) async fn pregame_stats_of(
    pool: &PgPool,
    ids: &[UserId],
    variant: u32,
) -> Result<BTreeMap<UserId, PregameStats>> {
    let counts = crate::database::normal_game_counts(pool, ids).await?;
    let raw_ids = ids.iter().map(|id| id.get()).collect::<Vec<_>>();
    let rows = sqlx::query_as!(
        crate::database::UserStats,
        "SELECT user_id,variant_id,num_games,best_score2,best_score3,best_score4,best_score5,
         best_score2_game_id,best_score3_game_id,best_score4_game_id,best_score5_game_id
         FROM user_stats WHERE user_id=ANY($1) AND variant_id=$2",
        &raw_ids,
        i16::try_from(variant)?
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|row| Ok((UserId::try_from(row.user_id)?, row)))
    .collect::<Result<BTreeMap<_, _>>>()?;
    ids.iter()
        .map(|id| {
            let count = counts.get(id).copied().unwrap_or(0);
            Ok((*id, player_stats(count, rows.get(id))?))
        })
        .collect()
}

/// Updates the seed count and the best scores with a finished game, and records the game that set a
/// best score. A game with a bot sets no best score. Running it again for the same game changes
/// nothing. The game counts are updated when the game is saved (`archive::insert`).
pub(crate) async fn refresh(pool: &PgPool, s: &Snapshot) -> Result<()> {
    let variant = s.game.options.variant()?;
    let v = i16::try_from(variant.id)?;
    let players = i32::try_from(s.players.len())?;
    let mut tx = pool.begin().await?;
    advisory_lock(&mut tx, LockSpace::VariantStats, i32::from(v)).await?;
    let seed = s.seed.as_ref().context("A saved game has a seed")?;
    sqlx::query!("INSERT INTO seeds(seed,num_games) VALUES($1,(SELECT count(*) FROM games WHERE seed=$1)) ON CONFLICT(seed) DO UPDATE SET num_games=excluded.num_games", seed).execute(&mut *tx).await?;
    if s.has_bot() {
        return Ok(tx.commit().await?);
    }
    // Rows are locked in the same order as when the game is saved: players by ID.
    let mut users = s
        .players
        .iter()
        .map(|p| p.user().map(UserId::get))
        .collect::<Result<Vec<_>>>()?;
    users.sort_unstable();
    for user in users {
        sqlx::query!(
            "INSERT INTO user_stats(user_id,variant_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
            user,
            v
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            "UPDATE user_stats SET best_score2=CASE WHEN $4=2 THEN GREATEST(best_score2,$3) ELSE best_score2 END,best_score2_game_id=CASE WHEN $4=2 AND (best_score2 IS NULL OR $3>best_score2) THEN $5 ELSE best_score2_game_id END,
             best_score3=CASE WHEN $4=3 THEN GREATEST(best_score3,$3) ELSE best_score3 END,best_score3_game_id=CASE WHEN $4=3 AND (best_score3 IS NULL OR $3>best_score3) THEN $5 ELSE best_score3_game_id END,
             best_score4=CASE WHEN $4=4 THEN GREATEST(best_score4,$3) ELSE best_score4 END,best_score4_game_id=CASE WHEN $4=4 AND (best_score4 IS NULL OR $3>best_score4) THEN $5 ELSE best_score4_game_id END,
             best_score5=CASE WHEN $4=5 THEN GREATEST(best_score5,$3) ELSE best_score5 END,best_score5_game_id=CASE WHEN $4=5 AND (best_score5 IS NULL OR $3>best_score5) THEN $5 ELSE best_score5_game_id END
             WHERE user_id=$1 AND variant_id=$2",
            user,
            v,
            i16::try_from(s.game.score)?,
            players,
            s.game_id.context("A saved game has an ID")?.get(),
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// A pregame player's statistics as their table's checkpoint stores them: all of their games, and
/// their games and best scores on the table's variant, from `user_stats` if they have played it.
fn player_stats(num_games: i64, row: Option<&crate::database::UserStats>) -> Result<PregameStats> {
    let (variant_games, best_scores) = row
        .map_or((0, [None; crate::database::PLAYER_COUNTS]), |row| {
            (i64::from(row.num_games), row.best_scores())
        });
    Ok(PregameStats {
        num_games: hanabi_protocol::Count::try_from(num_games)?,
        variant: hanabi_protocol::PregameVariantStats {
            num_games: hanabi_protocol::Count::try_from(variant_games)?,
            best_scores: (hanabi_protocol::MIN_PLAYERS..=hanabi_protocol::MAX_PLAYERS)
                .zip(best_scores)
                .filter_map(|(num_players, best)| {
                    Some(hanabi_protocol::Score::try_from(best?).map(|score| {
                        hanabi_protocol::PregameBestScore {
                            num_players: crate::model::num_players(num_players),
                            score,
                        }
                    }))
                })
                .collect::<Result<_, _>>()?,
        },
    })
}
pub fn zero_stats() -> PregameStats {
    player_stats(0, None).expect("zero is a count")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn pregame_statistics_list_only_the_player_counts_with_a_game() {
        assert_eq!(
            serde_json::to_value(zero_stats()).unwrap(),
            json!({"numGames":0,"variant":{"numGames":0,"bestScores":[]}})
        );

        let row = crate::database::UserStats {
            user_id: 1,
            variant_id: 0,
            num_games: 7,
            best_score2: Some(25),
            best_score3: Some(24),
            best_score4: None,
            best_score5: Some(0),
            best_score2_game_id: Some(1),
            best_score3_game_id: Some(2),
            best_score4_game_id: None,
            best_score5_game_id: Some(3),
        };
        let stats = serde_json::to_value(player_stats(12, Some(&row)).unwrap()).unwrap();
        hanabi_protocol::validate::<PregameStats>(&stats).unwrap();
        assert_eq!(stats["numGames"], 12);
        assert_eq!(stats["variant"]["numGames"], 7);
        assert_eq!(
            stats["variant"]["bestScores"],
            json!([
                {"numPlayers":2,"score":25},
                {"numPlayers":3,"score":24},
                {"numPlayers":5,"score":0},
            ])
        );
    }
}
