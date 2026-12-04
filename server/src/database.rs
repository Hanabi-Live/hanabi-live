use anyhow::Result;
use hanabi_protocol::UserId;
use serde::Serialize;
use sqlx::PgPool;
use std::collections::BTreeMap;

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

// The statistics tables have one best-score column for each player count, from `best_score2` to
// `best_score5`, and queries name those columns directly.
const _: () = assert!(
    hanabi_protocol::MIN_PLAYERS == 2 && hanabi_protocol::MAX_PLAYERS == 5,
    "The best-score columns must match the supported player counts"
);
/// The number of player counts that a variant has a best score for.
pub(crate) const PLAYER_COUNTS: usize =
    hanabi_protocol::MAX_PLAYERS - hanabi_protocol::MIN_PLAYERS + 1;

#[derive(Serialize)]
pub(crate) struct UserStats {
    pub user_id: i32,
    pub variant_id: i16,
    pub num_games: i32,
    pub best_score2: Option<i16>,
    pub best_score2_mod: Option<i16>,
    pub best_score3: Option<i16>,
    pub best_score3_mod: Option<i16>,
    pub best_score4: Option<i16>,
    pub best_score4_mod: Option<i16>,
    pub best_score5: Option<i16>,
    pub best_score5_mod: Option<i16>,
    pub best_score2_game_id: Option<i32>,
    pub best_score3_game_id: Option<i32>,
    pub best_score4_game_id: Option<i32>,
    pub best_score5_game_id: Option<i32>,
}

impl UserStats {
    /// The best score and its modifier bits for each player count, from the fewest players to the
    /// most. `None` for a player count that the user has no game at.
    pub fn best_scores(&self) -> [Option<(i16, i16)>; PLAYER_COUNTS] {
        [
            (self.best_score2, self.best_score2_mod),
            (self.best_score3, self.best_score3_mod),
            (self.best_score4, self.best_score4_mod),
            (self.best_score5, self.best_score5_mod),
        ]
        .map(|(score, modifier)| score.zip(modifier))
    }

    /// The game that set each best score, in the order of `best_scores`.
    pub const fn best_score_game_ids(&self) -> [Option<i32>; PLAYER_COUNTS] {
        [
            self.best_score2_game_id,
            self.best_score3_game_id,
            self.best_score4_game_id,
            self.best_score5_game_id,
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::{UserId, game_count, normal_game_counts};
    use crate::accounts::test_support::TestDb;

    async fn game(db: &TestDb, end_condition: i16, players: &[i32]) -> i32 {
        game_with_bot(db, end_condition, players, false).await
    }

    async fn game_with_bot(db: &TestDb, end_condition: i16, players: &[i32], has_bot: bool) -> i32 {
        let id = sqlx::query_scalar!(
            "INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
             deck_plays,empty_clues,one_extra_card,one_less_card,all_or_nothing,
             seed,score,num_turns,end_condition,datetime_started,datetime_finished,has_bot)
             VALUES('Counts',$1,0,NULL,NULL,false,false,false,false,false,
             'counts-'||gen_random_uuid(),0,1,$2,NOW(),NOW(),$3) RETURNING id",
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
        id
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

        sqlx::query!(
            "DELETE FROM games WHERE id=ANY($1)",
            &[shared, ended_early, with_bot]
        )
        .execute(&db.pool)
        .await
        .unwrap();
        assert!(stored_counts_match_a_recount(&db).await);
        assert_eq!(all_counts(&db, &ids).await, [2, 1, 1]);
        // Deleting a player also deletes their games, which other players lose too.
        sqlx::query!("DELETE FROM users WHERE id=$1", carol)
            .execute(&db.pool)
            .await
            .unwrap();
        assert!(stored_counts_match_a_recount(&db).await);
        let normal = normal_game_counts(&db.pool, &ids).await.unwrap();
        assert_eq!(
            (normal[&ids[0]], normal[&ids[1]], normal.get(&ids[2])),
            (0, 0, None)
        );
        assert_eq!(all_counts(&db, &ids).await, [2, 0, 0]);
        db.close().await;
    }

    /// A game count, and a best score with its modifier and game.
    type Stats = (i32, Option<i16>, Option<i16>, Option<i32>);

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
        for (score, one_extra_card, has_bot) in [
            (20, false, false),
            (25, true, false),
            (22, false, false),
            (24, false, true),
        ] {
            let id: i32 = sqlx::query_scalar(
                "INSERT INTO games(name,num_players,variant_id,time_base,time_per_turn,
                 deck_plays,empty_clues,one_extra_card,one_less_card,all_or_nothing,
                 seed,score,num_turns,end_condition,datetime_started,datetime_finished,has_bot)
                 VALUES('Stats',2,0,NULL,NULL,false,false,$1,false,false,
                 'stats-seed',$2,1,1,NOW(),NOW(),$3) RETURNING id",
            )
            .bind(one_extra_card)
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
        // The 25 with One Extra Card is the best score of both players.
        sqlx::query(
            "INSERT INTO user_stats(user_id,variant_id,num_games,best_score2,best_score2_mod,
             best_score2_game_id) SELECT u,0,3,25,4,$1 FROM UNNEST($2::integer[]) u",
        )
        .bind(games[1])
        .bind([alice, bob])
        .execute(&db.pool)
        .await
        .unwrap();

        sqlx::query("DELETE FROM games WHERE id=$1")
            .bind(games[1])
            .execute(&db.pool)
            .await
            .unwrap();
        let stats: Vec<Stats> = sqlx::query_as(
            "SELECT num_games,best_score2,best_score2_mod,best_score2_game_id FROM user_stats
             ORDER BY user_id",
        )
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(stats, [(2, Some(22), Some(0), Some(games[2])); 2]);
        let seed: i32 = sqlx::query_scalar("SELECT num_games FROM seeds WHERE seed='stats-seed'")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(seed, 3);

        // Without another game, the best score becomes empty.
        sqlx::query("DELETE FROM games WHERE id=ANY($1)")
            .bind([games[0], games[2]])
            .execute(&db.pool)
            .await
            .unwrap();
        let stats: Vec<(i32, Option<i16>, Option<i32>)> = sqlx::query_as(
            "SELECT num_games,best_score2,best_score2_game_id FROM user_stats ORDER BY user_id",
        )
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(stats, [(0, None, None); 2]);
        db.close().await;
    }
}
