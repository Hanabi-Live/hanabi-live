-- requires-stop
-- Move each best score of "user_stats" to a row of the new "user_best_scores" table, with its
-- number of players. Before, "user_stats" had a column for each number of players.
--
-- On 2026-12-06, production had 459,598 rows in "user_stats".
--
-- Stop the server before this migration (with /gracefulStop): the old server writes the old
-- columns.

/* A user's best score on a variant with a number of players. No row when they have played none. */
CREATE TABLE user_best_scores (
    user_id      INTEGER   NOT NULL,
    variant_id   SMALLINT  NOT NULL,
    num_players  SMALLINT  NOT NULL,
    score        SMALLINT  NOT NULL,
    /*
     * The game that set the best score: the first game with that score. It is not a foreign key,
     * so that deleting a game does not search this table. When a game is deleted, "uncount_game"
     * moves its best scores to other games.
     */
    game_id      INTEGER   NOT NULL,
    FOREIGN KEY (user_id, variant_id) REFERENCES user_stats (user_id, variant_id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, variant_id, num_players)
);

INSERT INTO user_best_scores (user_id, variant_id, num_players, score, game_id)
SELECT s.user_id, s.variant_id, b.num_players, b.score, b.game_id
FROM user_stats s
CROSS JOIN LATERAL (VALUES
    (2, s.best_score2, s.best_score2_game_id),
    (3, s.best_score3, s.best_score3_game_id),
    (4, s.best_score4, s.best_score4_game_id),
    (5, s.best_score5, s.best_score5_game_id)
) AS b (num_players, score, game_id)
WHERE b.score IS NOT NULL;

CREATE OR REPLACE FUNCTION uncount_game() RETURNS TRIGGER AS $_$
DECLARE
    /* A game with a bot is not in the statistics of its players. */
    normal INTEGER := CASE WHEN OLD.end_condition = 1 AND NOT OLD.has_bot THEN 1 ELSE 0 END;
BEGIN
    UPDATE users SET
        num_games = num_games - 1,
        num_normal_games = num_normal_games - normal
    FROM game_participants
    WHERE game_participants.game_id = OLD.id AND users.id = game_participants.user_id;

    UPDATE user_stats SET num_games = user_stats.num_games - normal
    FROM game_participants p
    WHERE normal = 1 AND p.game_id = OLD.id AND user_stats.user_id = p.user_id
        AND user_stats.variant_id = OLD.variant_id;

    /*
     * A best score that this game set goes to the player's next best game, as "stats::refresh"
     * picks it: the highest score, then the first game. Only the players whose best score this
     * game set are searched, because a player can have many games. Without another game, the
     * best score is removed.
     */
    WITH removed AS (
        DELETE FROM user_best_scores b
        USING game_participants p
        WHERE p.game_id = OLD.id
            AND b.user_id = p.user_id
            AND b.variant_id = OLD.variant_id
            AND b.num_players = OLD.num_players
            AND b.game_id = OLD.id
        RETURNING b.user_id
    )
    INSERT INTO user_best_scores (user_id, variant_id, num_players, score, game_id)
    SELECT r.user_id, OLD.variant_id, OLD.num_players, n.score, n.id
    FROM removed r
    CROSS JOIN LATERAL (
        SELECT g.score, g.id
        FROM game_participants other
        JOIN games g ON g.id = other.game_id
        WHERE other.user_id = r.user_id
            AND g.id <> OLD.id
            AND NOT g.has_bot
            AND g.variant_id = OLD.variant_id
            AND g.num_players = OLD.num_players
        ORDER BY g.score DESC, g.datetime_finished, g.id
        LIMIT 1
    ) n;

    UPDATE seeds SET num_games = num_games - 1 WHERE seed = OLD.seed;
    RETURN OLD;
END $_$ LANGUAGE 'plpgsql';

ALTER TABLE user_stats
    DROP COLUMN best_score2,
    DROP COLUMN best_score3,
    DROP COLUMN best_score4,
    DROP COLUMN best_score5,
    DROP COLUMN best_score2_game_id,
    DROP COLUMN best_score3_game_id,
    DROP COLUMN best_score4_game_id,
    DROP COLUMN best_score5_game_id;
