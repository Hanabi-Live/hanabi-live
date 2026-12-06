use anyhow::{Context, Result};
use hanabi_protocol::UserId;
use sqlx::{PgPool, Postgres, Transaction};
use std::collections::{BTreeMap, BTreeSet};

/// The counts of games that ended normally, as pregame statistics show them.
pub(crate) async fn normal_game_counts(
    pool: &PgPool,
    ids: &[UserId],
) -> Result<BTreeMap<UserId, i64>> {
    let ids = ids.iter().map(|id| id.get()).collect::<Vec<_>>();
    let rows = sqlx::query!(
        "SELECT id AS user_id, num_normal_games::bigint AS \"count!\" FROM users WHERE id=ANY($1)",
        &ids,
    )
    .fetch_all(pool)
    .await?;
    rows.into_iter()
        .map(|row| Ok((UserId::try_from(row.user_id)?, row.count)))
        .collect()
}

/// The count of all of a player's games, however each one ended, which tests check the stored count
/// with.
#[cfg(test)]
pub(crate) async fn game_count(pool: &PgPool, id: UserId) -> Result<i64> {
    Ok(sqlx::query_scalar!(
        "SELECT num_games::bigint AS \"count!\" FROM users WHERE id=$1",
        id.get()
    )
    .fetch_optional(pool)
    .await?
    .unwrap_or(0))
}

/// The number of player counts that a variant has a best score for.
pub(crate) const PLAYER_COUNTS: usize =
    hanabi_protocol::MAX_PLAYERS - hanabi_protocol::MIN_PLAYERS + 1;

/// A user's best score with a number of players, and the game that set it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct BestScore {
    pub score: i16,
    pub game_id: i32,
}

/// A user's statistics on a variant.
pub(crate) struct UserStats {
    pub user_id: i32,
    pub variant_id: i16,
    pub num_games: i32,
    /// The best score for each player count, from the fewest players to the most. `None` for a
    /// player count that the user has no game at.
    pub best_scores: [Option<BestScore>; PLAYER_COUNTS],
}

/// The statistics of the users in `users`, on `variant` or, without one, on every variant.
pub(crate) async fn user_stats(
    pool: &PgPool,
    users: &[i32],
    variant: Option<i16>,
) -> Result<Vec<UserStats>> {
    let mut stats = sqlx::query!(
        "SELECT user_id,variant_id,num_games FROM user_stats
         WHERE user_id=ANY($1) AND ($2::smallint IS NULL OR variant_id=$2)",
        users,
        variant
    )
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|row| {
        (
            (row.user_id, row.variant_id),
            UserStats {
                user_id: row.user_id,
                variant_id: row.variant_id,
                num_games: row.num_games,
                best_scores: [None; PLAYER_COUNTS],
            },
        )
    })
    .collect::<BTreeMap<_, _>>();
    let best = sqlx::query!(
        "SELECT user_id,variant_id,num_players,score,game_id FROM user_best_scores
         WHERE user_id=ANY($1) AND ($2::smallint IS NULL OR variant_id=$2)",
        users,
        variant
    )
    .fetch_all(pool)
    .await?;
    for row in best {
        let index = usize::try_from(row.num_players)?
            .checked_sub(hanabi_protocol::MIN_PLAYERS)
            .filter(|index| *index < PLAYER_COUNTS)
            .with_context(|| format!("Invalid player count: {}", row.num_players))?;
        let user = stats
            .get_mut(&(row.user_id, row.variant_id))
            .context("A best score has its statistics")?;
        user.best_scores[index] = Some(BestScore {
            score: row.score,
            game_id: row.game_id,
        });
    }
    Ok(stats.into_values().collect())
}

/// Deletes the games in `ids`, and takes them out of the counts and the best scores of their
/// players and out of the counts of their seeds. The counts are cached in `users`, `user_stats`,
/// `user_best_scores`, and `seeds`, and only this function and `archive::insert` change them.
pub(crate) async fn delete_games(
    tx: &mut Transaction<'static, Postgres>,
    ids: &[i32],
) -> Result<()> {
    let played = sqlx::query!(
        "SELECT DISTINCT p.user_id,g.variant_id,g.num_players FROM games g
         JOIN game_participants p ON p.game_id=g.id WHERE g.id=ANY($1)",
        ids
    )
    .fetch_all(&mut **tx)
    .await?;
    let seeds = sqlx::query_scalar!("SELECT DISTINCT seed FROM games WHERE id=ANY($1)", ids)
        .fetch_all(&mut **tx)
        .await?;
    let variants = played
        .iter()
        .map(|row| row.variant_id)
        .collect::<BTreeSet<_>>();
    let users = played
        .iter()
        .map(|row| row.user_id)
        .collect::<BTreeSet<_>>();
    // Locks in the same order as `stats::refresh` and `archive::insert`: variants, then players by
    // ID.
    for variant in &variants {
        crate::store::advisory_lock(
            tx,
            crate::store::LockSpace::VariantStats,
            i32::from(*variant),
        )
        .await?;
    }
    let users = users.into_iter().collect::<Vec<_>>();
    for user in &users {
        sqlx::query!("SELECT id FROM users WHERE id=$1 FOR UPDATE", user)
            .fetch_optional(&mut **tx)
            .await?;
    }
    sqlx::query!("DELETE FROM games WHERE id=ANY($1)", ids)
        .execute(&mut **tx)
        .await?;

    recount_users(tx, &users).await?;
    let normal = crate::archive::end_condition_to_db(hanabi_protocol::EndCondition::Normal);
    let (stat_users, stat_variants, stat_players): (Vec<i32>, Vec<i16>, Vec<i16>) = played
        .iter()
        .map(|row| (row.user_id, row.variant_id, row.num_players))
        .collect();
    sqlx::query!(
        "UPDATE user_stats s SET num_games=(SELECT count(*) FROM game_participants p
           JOIN games g ON g.id=p.game_id
           WHERE p.user_id=s.user_id AND g.variant_id=s.variant_id
             AND g.end_condition=$3 AND NOT g.has_bot)
         FROM UNNEST($1::integer[],$2::smallint[]) AS a(user_id,variant_id)
         WHERE s.user_id=a.user_id AND s.variant_id=a.variant_id",
        &stat_users,
        &stat_variants,
        normal
    )
    .execute(&mut **tx)
    .await?;
    // A best score goes to the player's best game that is left, as `stats::refresh` picks it: the
    // highest score, then the first game. Without such a game, the best score is removed.
    sqlx::query!(
        "DELETE FROM user_best_scores b
         USING UNNEST($1::integer[],$2::smallint[],$3::smallint[]) AS a(user_id,variant_id,num_players)
         WHERE b.user_id=a.user_id AND b.variant_id=a.variant_id AND b.num_players=a.num_players",
        &stat_users,
        &stat_variants,
        &stat_players
    )
    .execute(&mut **tx)
    .await?;
    sqlx::query!(
        "INSERT INTO user_best_scores(user_id,variant_id,num_players,score,game_id)
         SELECT DISTINCT ON (a.user_id,a.variant_id,a.num_players)
           a.user_id,a.variant_id,a.num_players,g.score,g.id
         FROM UNNEST($1::integer[],$2::smallint[],$3::smallint[]) AS a(user_id,variant_id,num_players)
         JOIN user_stats s ON s.user_id=a.user_id AND s.variant_id=a.variant_id
         JOIN game_participants p ON p.user_id=a.user_id
         JOIN games g ON g.id=p.game_id AND g.variant_id=a.variant_id
           AND g.num_players=a.num_players AND NOT g.has_bot
         ORDER BY a.user_id,a.variant_id,a.num_players,g.score DESC,g.datetime_finished,g.id",
        &stat_users,
        &stat_variants,
        &stat_players
    )
    .execute(&mut **tx)
    .await?;
    sqlx::query!(
        "UPDATE seeds SET num_games=(SELECT count(*) FROM games g WHERE g.seed=seeds.seed)
         WHERE seed=ANY($1)",
        &seeds
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Counts the games of the users in `users` again, into `users.num_games` and
/// `users.num_normal_games`.
pub(crate) async fn recount_users(
    tx: &mut Transaction<'static, Postgres>,
    users: &[i32],
) -> Result<()> {
    sqlx::query!(
        "UPDATE users u SET
           num_games=(SELECT count(*) FROM game_participants p WHERE p.user_id=u.id),
           num_normal_games=(SELECT count(*) FROM game_participants p
             JOIN games g ON g.id=p.game_id
             WHERE p.user_id=u.id AND g.end_condition=$2 AND NOT g.has_bot)
         WHERE u.id=ANY($1)",
        users,
        crate::archive::end_condition_to_db(hanabi_protocol::EndCondition::Normal)
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Deletes a user and every game that they played, which the other players of those games lose
/// too. Returns the number of games, or `None` when there is no such user.
pub(crate) async fn delete_user(pool: &PgPool, id: i32) -> Result<Option<usize>> {
    let mut tx = pool.begin().await?;
    let games = sqlx::query_scalar!("SELECT game_id FROM game_participants WHERE user_id=$1", id)
        .fetch_all(&mut *tx)
        .await?;
    delete_games(&mut tx, &games).await?;
    let deleted = sqlx::query!("DELETE FROM users WHERE id=$1", id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if deleted == 0 {
        return Ok(None);
    }
    tx.commit().await?;
    Ok(Some(games.len()))
}

#[cfg(test)]
mod tests {
    use super::{UserId, delete_games, delete_user, game_count, normal_game_counts};
    use crate::accounts::test_support::TestDb;

    async fn game(db: &TestDb, end_condition: i16, players: &[i32]) -> i32 {
        game_with_bot(db, end_condition, players, false).await
    }

    async fn game_with_bot(db: &TestDb, end_condition: i16, players: &[i32], has_bot: bool) -> i32 {
        let id = sqlx::query_scalar!(
            "INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
             seed,score,num_turns,end_condition,datetime_started,datetime_finished,has_bot)
             VALUES('Counts',$1,0,NULL,NULL,'counts-'||gen_random_uuid(),0,1,$2,NOW(),NOW(),$3) RETURNING id",
            i16::try_from(players.len()).unwrap(),
            end_condition,
            has_bot,
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        for (seat, player) in players.iter().enumerate() {
            sqlx::query!(
                "INSERT INTO game_participants(game_id,user_id,seat) VALUES($1,$2,$3)",
                id,
                player,
                i16::try_from(seat).unwrap(),
            )
            .execute(&db.pool)
            .await
            .unwrap();
        }
        let mut tx = db.pool.begin().await.unwrap();
        crate::archive::count_game(
            &mut tx,
            hanabi_engine::get_variant_by_id(0).unwrap(),
            players.to_vec(),
            end_condition == 1 && !has_bot,
        )
        .await
        .unwrap();
        tx.commit().await.unwrap();
        id
    }

    async fn delete(db: &TestDb, ids: &[i32]) {
        let mut tx = db.pool.begin().await.unwrap();
        delete_games(&mut tx, ids).await.unwrap();
        tx.commit().await.unwrap();
    }

    async fn stored_counts_match_a_recount(db: &TestDb) -> bool {
        sqlx::query_scalar!(
            "SELECT NOT EXISTS(SELECT 1 FROM users u LEFT JOIN (
               SELECT p.user_id, count(*) AS all_games,
                      count(*) FILTER (WHERE g.end_condition = 1 AND NOT g.has_bot) AS normal
               FROM game_participants p JOIN games g ON g.id = p.game_id
               GROUP BY p.user_id) c ON c.user_id = u.id
             WHERE u.num_games <> COALESCE(c.all_games, 0)
                OR u.num_normal_games <> COALESCE(c.normal, 0)) AS \"value!\""
        )
        .fetch_one(&db.pool)
        .await
        .unwrap()
    }

    async fn all_counts(db: &TestDb, ids: &[UserId]) -> Vec<i64> {
        let mut counts = vec![];
        for id in ids {
            counts.push(game_count(&db.pool, *id).await.unwrap());
        }
        counts
    }

    #[tokio::test]
    async fn game_counts_follow_saved_and_deleted_games_postgres() {
        let Some(db) = TestDb::create().await else {
            return;
        };
        let (alice, bob, carol) = (
            db.user("Alice").await,
            db.user("Bob").await,
            db.user("Carol").await,
        );
        let shared = game(&db, 1, &[alice, bob]).await;
        game(&db, 2, &[alice]).await;
        game(&db, 5, &[alice]).await;
        game(&db, 1, &[bob, carol]).await;
        let ended_early = game(&db, 5, &[bob]).await;
        // A game with a bot is in the history, but not in the statistics.
        let with_bot = game_with_bot(&db, 1, &[carol], true).await;
        assert!(stored_counts_match_a_recount(&db).await);
        let ids = [alice, bob, carol].map(|id| UserId::new(id).unwrap());
        let normal = normal_game_counts(&db.pool, &ids).await.unwrap();
        assert_eq!(
            (normal[&ids[0]], normal[&ids[1]], normal[&ids[2]]),
            (1, 2, 1)
        );
        // The game history counts every game, however it ended.
        assert_eq!(all_counts(&db, &ids).await, [3, 3, 2]);

        delete(&db, &[shared, ended_early, with_bot]).await;
        assert!(stored_counts_match_a_recount(&db).await);
        assert_eq!(all_counts(&db, &ids).await, [2, 1, 1]);
        // Deleting a player also deletes their games, which other players lose too.
        // SQL cannot delete a player who has games, because the counts of the others would not
        // change.
        assert!(
            sqlx::query!("DELETE FROM users WHERE id=$1", carol)
                .execute(&db.pool)
                .await
                .is_err()
        );
        assert_eq!(delete_user(&db.pool, carol).await.unwrap(), Some(1));
        assert!(stored_counts_match_a_recount(&db).await);
        let normal = normal_game_counts(&db.pool, &ids).await.unwrap();
        assert_eq!(
            (normal[&ids[0]], normal[&ids[1]], normal.get(&ids[2])),
            (0, 0, None)
        );
        assert_eq!(all_counts(&db, &ids).await, [2, 0, 0]);
        db.close().await;
    }

    /// A game count, and a best score with its game.
    type Stats = (i32, Option<i16>, Option<i32>);

    #[tokio::test]
    #[expect(
        clippy::disallowed_methods,
        reason = "test SQL that sets up statistics as the server saves them"
    )]
    async fn deleting_a_game_takes_it_out_of_variant_stats_postgres() {
        let Some(db) = TestDb::create().await else {
            return;
        };
        let (alice, bob) = (db.user("Alice").await, db.user("Bob").await);
        let mut games = vec![];
        // The 24 has a bot, so it is never a best score.
        for (score, has_bot) in [(20, false), (25, false), (22, false), (24, true)] {
            let id: i32 = sqlx::query_scalar(
                "INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
                 seed,score,num_turns,end_condition,datetime_started,datetime_finished,has_bot)
                 VALUES('Stats',2,0,NULL,NULL,'stats-seed',$1,1,1,NOW(),NOW(),$2) RETURNING id",
            )
            .bind(score)
            .bind(has_bot)
            .fetch_one(&db.pool)
            .await
            .unwrap();
            for (seat, player) in [alice, bob].into_iter().enumerate() {
                sqlx::query("INSERT INTO game_participants(game_id,user_id,seat) VALUES($1,$2,$3)")
                    .bind(id)
                    .bind(player)
                    .bind(i16::try_from(seat).unwrap())
                    .execute(&db.pool)
                    .await
                    .unwrap();
            }
            games.push(id);
        }
        sqlx::query("INSERT INTO seeds(seed,num_games) VALUES('stats-seed',4)")
            .execute(&db.pool)
            .await
            .unwrap();
        // The 25 is the best score of both players.
        sqlx::query(
            "WITH stats AS (
               INSERT INTO user_stats(user_id,variant_id,num_games)
               SELECT u,0,3 FROM UNNEST($2::integer[]) u RETURNING user_id)
             INSERT INTO user_best_scores(user_id,variant_id,num_players,score,game_id)
             SELECT user_id,0,2,25,$1 FROM stats",
        )
        .bind(games[1])
        .bind([alice, bob])
        .execute(&db.pool)
        .await
        .unwrap();

        delete(&db, &[games[1]]).await;
        let stats: Vec<Stats> = sqlx::query_as(
            "SELECT s.num_games,b.score,b.game_id FROM user_stats s
             LEFT JOIN user_best_scores b USING (user_id,variant_id) ORDER BY s.user_id",
        )
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(stats, [(2, Some(22), Some(games[2])); 2]);
        let seed: i32 = sqlx::query_scalar("SELECT num_games FROM seeds WHERE seed='stats-seed'")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(seed, 3);

        // Without another game, the best score becomes empty.
        delete(&db, &[games[0], games[2]]).await;
        let stats: Vec<(i32, Option<i16>, Option<i32>)> = sqlx::query_as(
            "SELECT s.num_games,b.score,b.game_id FROM user_stats s
             LEFT JOIN user_best_scores b USING (user_id,variant_id) ORDER BY s.user_id",
        )
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(stats, [(0, None, None); 2]);
        db.close().await;
    }
}
