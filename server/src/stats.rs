//! Players' derived statistics.

use crate::{
    model::{Player, Snapshot},
    store::{LockSpace, advisory_lock},
    transport::Identity,
};
use anyhow::{Context, Result};
use hanabi_protocol::{PregameStats, UserId};
use sqlx::PgPool;
use std::collections::{BTreeMap, HashSet};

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
    let rows = crate::database::user_stats(pool, &raw_ids, Some(i32::try_from(variant)?))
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

/// Updates the best scores with a finished game, and records the game that set a best score. A game
/// with a bot sets no best score. Running it again for the same game changes nothing. The game
/// counts are updated when the game is saved (`archive::insert`).
pub(crate) async fn refresh(pool: &PgPool, s: &Snapshot) -> Result<()> {
    if s.has_bot() {
        return Ok(());
    }
    let variant = s.game.options.variant()?;
    let v = i32::try_from(variant.id)?;
    let players = i16::try_from(s.players.len())?;
    let mut tx = pool.begin().await?;
    advisory_lock(&mut tx, LockSpace::VariantStats, v).await?;
    // Rows are locked in the same order as when the game is saved: players by ID.
    let mut users = s
        .players
        .iter()
        .map(|p| p.user().map(UserId::get))
        .collect::<Result<Vec<_>>>()?;
    users.sort_unstable();
    for user in users {
        // A later game with the same score keeps the first game.
        sqlx::query!(
            "INSERT INTO user_stats(user_id,variant_id,num_players,best_score,best_game_id)
             VALUES($1,$2,$3,$4,$5)
             ON CONFLICT(user_id,variant_id,num_players) DO UPDATE
             SET best_score=excluded.best_score,best_game_id=excluded.best_game_id
             WHERE user_stats.best_score IS NULL OR excluded.best_score>user_stats.best_score",
            user,
            v,
            players,
            i16::try_from(s.game.score)?,
            s.game_id.context("A saved game has an ID")?.get(),
        )
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// The variants, by ID, in which one of `users` has the max score with `num_players` players.
pub(crate) async fn maxed_variants(
    pool: &PgPool,
    users: &[i32],
    num_players: usize,
) -> Result<HashSet<u32>> {
    let rows = sqlx::query!(
        r#"SELECT variant_id,best_score AS "score!" FROM user_stats
                 WHERE user_id=ANY($1) AND num_players=$2 AND best_score IS NOT NULL"#,
        users,
        i16::try_from(num_players)?,
    )
    .fetch_all(pool)
    .await?;
    let mut maxed = HashSet::new();
    for row in rows {
        let id = u32::try_from(row.variant_id)?;
        if i32::from(row.score) == hanabi_engine::get_variant_by_id(id)?.max_score {
            maxed.insert(id);
        }
    }
    Ok(maxed)
}

/// Every variant that has games, by ID, with how many games the site has of it, the most played
/// first. It reads all of `user_stats`.
pub(crate) async fn most_played_variants(pool: &PgPool) -> Result<Vec<(u32, i64)>> {
    // Each player of a game with a number of players counts the game once, so the counts of the
    // players with that number add up to that many times the variant's games.
    sqlx::query!(
        r#"SELECT variant_id AS "variant_id!",
                     round(sum(games))::bigint AS "num_games!"
                   FROM (SELECT variant_id, sum(num_games)::numeric / num_players AS games
                         FROM user_stats GROUP BY variant_id, num_players) AS counts
                   GROUP BY variant_id ORDER BY sum(games) DESC, variant_id"#
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|row| Ok((u32::try_from(row.variant_id)?, row.num_games)))
    .collect()
}

/// A pregame player's statistics as their table's checkpoint stores them: all of their games, and
/// their games and best scores on the table's variant, from `user_stats` if they have played it.
fn player_stats(num_games: i64, row: Option<&crate::database::UserStats>) -> Result<PregameStats> {
    let (variant_games, best_scores) =
        row.map_or((0, [None; crate::database::PLAYER_COUNTS]), |row| {
            (
                i64::from(row.num_games),
                row.best_scores.map(|best| best.map(|best| best.score)),
            )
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
    use crate::database::BestScore;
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
            best_scores: [
                Some(BestScore {
                    score: 25,
                    game_id: 1,
                }),
                Some(BestScore {
                    score: 24,
                    game_id: 2,
                }),
                None,
                Some(BestScore {
                    score: 0,
                    game_id: 3,
                }),
            ],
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
