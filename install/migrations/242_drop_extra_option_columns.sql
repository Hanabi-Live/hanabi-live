-- requires-stop
-- Drop the columns of the extra options, which migration 241 moved into the variants, and the
-- modifier of each best score, which recorded them. Games of a variant no longer differ in their
-- options, so the best score of a variant is the highest score.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes these columns.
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
     * game set are searched, because a player can have many games.
     */
    UPDATE user_stats SET
        best_score2 = CASE WHEN OLD.num_players = 2 THEN b.score ELSE best_score2 END,
        best_score2_game_id = CASE WHEN OLD.num_players = 2 THEN b.id ELSE best_score2_game_id END,
        best_score3 = CASE WHEN OLD.num_players = 3 THEN b.score ELSE best_score3 END,
        best_score3_game_id = CASE WHEN OLD.num_players = 3 THEN b.id ELSE best_score3_game_id END,
        best_score4 = CASE WHEN OLD.num_players = 4 THEN b.score ELSE best_score4 END,
        best_score4_game_id = CASE WHEN OLD.num_players = 4 THEN b.id ELSE best_score4_game_id END,
        best_score5 = CASE WHEN OLD.num_players = 5 THEN b.score ELSE best_score5 END,
        best_score5_game_id = CASE WHEN OLD.num_players = 5 THEN b.id ELSE best_score5_game_id END
    FROM (
        SELECT s.user_id
        FROM game_participants p
        JOIN user_stats s ON s.user_id = p.user_id AND s.variant_id = OLD.variant_id
        WHERE p.game_id = OLD.id
            AND OLD.id = CASE OLD.num_players
                WHEN 2 THEN s.best_score2_game_id
                WHEN 3 THEN s.best_score3_game_id
                WHEN 4 THEN s.best_score4_game_id
                WHEN 5 THEN s.best_score5_game_id
            END
    ) a
    LEFT JOIN LATERAL (
        SELECT g.score, g.id
        FROM game_participants other
        JOIN games g ON g.id = other.game_id
        WHERE other.user_id = a.user_id
            AND g.id <> OLD.id
            AND NOT g.has_bot
            AND g.variant_id = OLD.variant_id
            AND g.num_players = OLD.num_players
        ORDER BY g.score DESC, g.datetime_finished, g.id
        LIMIT 1
    ) b ON TRUE
    WHERE user_stats.user_id = a.user_id AND user_stats.variant_id = OLD.variant_id;

    UPDATE seeds SET num_games = num_games - 1 WHERE seed = OLD.seed;
    RETURN OLD;
END $_$ LANGUAGE 'plpgsql';

ALTER TABLE user_stats
    DROP COLUMN best_score2_mod,
    DROP COLUMN best_score3_mod,
    DROP COLUMN best_score4_mod,
    DROP COLUMN best_score5_mod;

ALTER TABLE games
    DROP COLUMN deck_plays,
    DROP COLUMN empty_clues,
    DROP COLUMN one_extra_card,
    DROP COLUMN one_less_card,
    DROP COLUMN all_or_nothing;
