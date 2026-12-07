-- requires-stop
-- downtime-minutes: 1
--
-- "user_best_scores" moves into "user_stats", which now has a row for each variant and number of
-- players. The count of games on a variant was not kept by number of players, so this counts the
-- saved games again, as "count_game" in the server counts them: games that ended normally (1)
-- without a bot. The server writes these tables, so it must be stopped. On a copy of production,
-- this migration took 4 seconds, and the new counts matched the old ones.
CREATE TABLE user_stats_new (
    user_id       INTEGER   NOT NULL,
    variant_id    INTEGER   NOT NULL,
    num_players   SMALLINT  NOT NULL,
    num_games     INTEGER   NOT NULL  DEFAULT 0,
    best_score    SMALLINT  NULL,
    best_game_id  INTEGER   NULL
);

INSERT INTO user_stats_new (user_id, variant_id, num_players, num_games, best_score, best_game_id)
SELECT
    COALESCE(c.user_id, b.user_id),
    COALESCE(c.variant_id, b.variant_id),
    COALESCE(c.num_players, b.num_players),
    COALESCE(c.num_games, 0),
    b.score,
    b.game_id
FROM (
    SELECT p.user_id, g.variant_id, g.num_players, count(*)::integer AS num_games
    FROM game_participants p
    JOIN games g ON g.id = p.game_id
    WHERE g.end_condition = 1 AND NOT g.has_bot
    GROUP BY p.user_id, g.variant_id, g.num_players
) c
FULL JOIN user_best_scores b
    ON b.user_id = c.user_id AND b.variant_id = c.variant_id AND b.num_players = c.num_players;

DROP TABLE user_best_scores;
DROP TABLE user_stats;
ALTER TABLE user_stats_new RENAME TO user_stats;
ALTER TABLE user_stats
    ADD CONSTRAINT user_stats_pkey PRIMARY KEY (user_id, variant_id, num_players),
    ADD CONSTRAINT user_stats_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    ADD CONSTRAINT user_stats_variant_id_fkey
        FOREIGN KEY (variant_id) REFERENCES variants (id) ON DELETE CASCADE,
    ADD CONSTRAINT user_stats_best_check CHECK ((best_score IS NULL) = (best_game_id IS NULL)),
    ADD CONSTRAINT user_stats_num_players_check CHECK (num_players BETWEEN 2 AND 5);
ALTER TABLE user_stats
    RENAME CONSTRAINT user_stats_new_user_id_not_null TO user_stats_user_id_not_null;
ALTER TABLE user_stats
    RENAME CONSTRAINT user_stats_new_variant_id_not_null TO user_stats_variant_id_not_null;
ALTER TABLE user_stats
    RENAME CONSTRAINT user_stats_new_num_players_not_null TO user_stats_num_players_not_null;
ALTER TABLE user_stats
    RENAME CONSTRAINT user_stats_new_num_games_not_null TO user_stats_num_games_not_null;
