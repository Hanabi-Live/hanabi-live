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

/// The count of all of a player's games, however each one ended, as their history shows it.
#[cfg(test)]
pub(crate) async fn game_count(pool: &PgPool, id: UserId) -> Result<i64> {
    Ok(sqlx::query_scalar!(
        "SELECT count(*) AS \"count!\" FROM game_participants WHERE user_id=$1",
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
    pub variant_id: i32,
    pub num_games: i32,
    /// The best score for each player count, from the fewest players to the most. `None` for a
    /// player count that the user has no game at.
    pub best_scores: [Option<BestScore>; PLAYER_COUNTS],
    /// The games for each player count, in the order of `best_scores`.
    pub player_count_games: [i32; PLAYER_COUNTS],
}

/// The statistics of the users in `users`, on `variant` or, without one, on every variant.
pub(crate) async fn user_stats(
    pool: &PgPool,
    users: &[i32],
    variant: Option<i32>,
) -> Result<Vec<UserStats>> {
    let rows = sqlx::query!(
        "SELECT user_id,variant_id,num_players,num_games,best_score,best_game_id FROM user_stats
         WHERE user_id=ANY($1) AND ($2::integer IS NULL OR variant_id=$2)",
        users,
        variant
    )
    .fetch_all(pool)
    .await?;
    let mut stats = BTreeMap::new();
    for row in rows {
        let index = usize::try_from(row.num_players)?
            .checked_sub(hanabi_protocol::MIN_PLAYERS)
            .filter(|index| *index < PLAYER_COUNTS)
            .with_context(|| format!("Invalid player count: {}", row.num_players))?;
        let user = stats
            .entry((row.user_id, row.variant_id))
            .or_insert_with(|| UserStats {
                user_id: row.user_id,
                variant_id: row.variant_id,
                num_games: 0,
                best_scores: [None; PLAYER_COUNTS],
                player_count_games: [0; PLAYER_COUNTS],
            });
        user.player_count_games[index] = row.num_games;
        user.num_games = user
            .num_games
            .checked_add(row.num_games)
            .context("Too many games")?;
        user.best_scores[index] = row
            .best_score
            .zip(row.best_game_id)
            .map(|(score, game_id)| BestScore { score, game_id });
    }
    Ok(stats.into_values().collect())
}

/// Deletes the games in `ids`, and takes them out of the counts, the best scores, and the
/// achievements of their players. The counts are cached in `users` and `user_stats`, and only this
/// function, `archive::insert`, and `stats::refresh` change them.
pub(crate) async fn delete_games(
    tx: &mut Transaction<'static, Postgres>,
    ids: &[i32],
) -> Result<()> {
    // The achievements come first: a writer of achievements holds their lock while it waits for
    // the rows of its players, which are locked below.
    crate::store::advisory_lock(tx, crate::store::LockSpace::Achievements, 0).await?;
    let played = sqlx::query!(
        "SELECT DISTINCT p.user_id,g.variant_id,g.num_players FROM games g
         JOIN game_participants p ON p.game_id=g.id WHERE g.id=ANY($1)",
        ids
    )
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
        crate::store::advisory_lock(tx, crate::store::LockSpace::VariantStats, *variant).await?;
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
    crate::achievements::rewrite(tx, &users).await?;
    let normal = crate::archive::end_condition_to_db(hanabi_protocol::EndCondition::Normal);
    let (stat_users, stat_variants, stat_players): (Vec<i32>, Vec<i32>, Vec<i16>) = played
        .iter()
        .map(|row| (row.user_id, row.variant_id, row.num_players))
        .collect();
    // A best score goes to the player's best game that is left, as `stats::refresh` picks it: the
    // highest score, then the first game. A row without games is removed.
    sqlx::query!(
        "UPDATE user_stats s SET num_games=c.num_games,best_score=c.score,best_game_id=c.game_id
         FROM UNNEST($1::integer[],$2::integer[],$3::smallint[]) AS a(user_id,variant_id,num_players)
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE g.end_condition=$4)::integer AS num_games,
                  (array_agg(g.score ORDER BY g.score DESC,g.datetime_finished,g.id))[1] AS score,
                  (array_agg(g.id ORDER BY g.score DESC,g.datetime_finished,g.id))[1] AS game_id
           FROM game_participants p
           JOIN games g ON g.id=p.game_id AND g.variant_id=a.variant_id
             AND g.num_players=a.num_players AND NOT g.has_bot
           WHERE p.user_id=a.user_id) c
         WHERE s.user_id=a.user_id AND s.variant_id=a.variant_id AND s.num_players=a.num_players",
        &stat_users,
        &stat_variants,
        &stat_players,
        normal
    )
    .execute(&mut **tx)
    .await?;
    sqlx::query!(
        "DELETE FROM user_stats s
         USING UNNEST($1::integer[],$2::integer[],$3::smallint[]) AS a(user_id,variant_id,num_players)
         WHERE s.user_id=a.user_id AND s.variant_id=a.variant_id AND s.num_players=a.num_players
           AND s.num_games=0 AND s.best_score IS NULL",
        &stat_users,
        &stat_variants,
        &stat_players
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Counts the games of the users in `users` that ended normally again, into
/// `users.num_normal_games`.
pub(crate) async fn recount_users(
    tx: &mut Transaction<'static, Postgres>,
    users: &[i32],
) -> Result<()> {
    sqlx::query!(
        "UPDATE users u SET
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
            // A game has at least `MIN_PLAYERS` players. The seats that a test leaves empty count
            // for no one.
            i16::try_from(players.len().max(hanabi_protocol::MIN_PLAYERS)).unwrap(),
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
            i16::try_from(players.len().max(hanabi_protocol::MIN_PLAYERS)).unwrap(),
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
               SELECT p.user_id,
                      count(*) FILTER (WHERE g.end_condition = 1 AND NOT g.has_bot) AS normal
               FROM game_participants p JOIN games g ON g.id = p.game_id
               GROUP BY p.user_id) c ON c.user_id = u.id
             WHERE u.num_normal_games <> COALESCE(c.normal, 0)) AS \"value!\""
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
        // The 25 is the best score of both players.
        sqlx::query(
            "INSERT INTO user_stats(user_id,variant_id,num_players,num_games,best_score,best_game_id)
             SELECT u,0,2,3,25,$1 FROM UNNEST($2::integer[]) u",
        )
        .bind(games[1])
        .bind([alice, bob])
        .execute(&db.pool)
        .await
        .unwrap();

        delete(&db, &[games[1]]).await;
        let stats: Vec<Stats> = sqlx::query_as(
            "SELECT num_games,best_score,best_game_id FROM user_stats ORDER BY user_id",
        )
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(stats, [(2, Some(22), Some(games[2])); 2]);

        // Without another game, the statistics are removed.
        delete(&db, &[games[0], games[2]]).await;
        let stats: Vec<Stats> = sqlx::query_as(
            "SELECT num_games,best_score,best_game_id FROM user_stats ORDER BY user_id",
        )
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(stats, []);
        db.close().await;
    }
}
