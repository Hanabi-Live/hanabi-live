-- Delete each best score that has no game with that score, and each game ID without a score. On
-- 2026-12-02, production had none. Then require that each best score has its game. The new
-- constraints are checked in the next migration, so that this one holds its lock only briefly.
UPDATE user_stats SET best_score2 = NULL, best_score2_mod = NULL, best_score2_game_id = NULL
WHERE (best_score2 IS NULL) <> (best_score2_game_id IS NULL)
    OR (best_score2 IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM games g
        WHERE g.id = best_score2_game_id AND g.variant_id = user_stats.variant_id
            AND g.num_players = 2 AND g.score = best_score2
    ));
UPDATE user_stats SET best_score3 = NULL, best_score3_mod = NULL, best_score3_game_id = NULL
WHERE (best_score3 IS NULL) <> (best_score3_game_id IS NULL)
    OR (best_score3 IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM games g
        WHERE g.id = best_score3_game_id AND g.variant_id = user_stats.variant_id
            AND g.num_players = 3 AND g.score = best_score3
    ));
UPDATE user_stats SET best_score4 = NULL, best_score4_mod = NULL, best_score4_game_id = NULL
WHERE (best_score4 IS NULL) <> (best_score4_game_id IS NULL)
    OR (best_score4 IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM games g
        WHERE g.id = best_score4_game_id AND g.variant_id = user_stats.variant_id
            AND g.num_players = 4 AND g.score = best_score4
    ));
UPDATE user_stats SET best_score5 = NULL, best_score5_mod = NULL, best_score5_game_id = NULL
WHERE (best_score5 IS NULL) <> (best_score5_game_id IS NULL)
    OR (best_score5 IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM games g
        WHERE g.id = best_score5_game_id AND g.variant_id = user_stats.variant_id
            AND g.num_players = 5 AND g.score = best_score5
    ));
ALTER TABLE user_stats
    ADD CONSTRAINT user_stats_best_score2_game_check
        CHECK ((best_score2 IS NULL) = (best_score2_game_id IS NULL)) NOT VALID,
    ADD CONSTRAINT user_stats_best_score3_game_check
        CHECK ((best_score3 IS NULL) = (best_score3_game_id IS NULL)) NOT VALID,
    ADD CONSTRAINT user_stats_best_score4_game_check
        CHECK ((best_score4 IS NULL) = (best_score4_game_id IS NULL)) NOT VALID,
    ADD CONSTRAINT user_stats_best_score5_game_check
        CHECK ((best_score5 IS NULL) = (best_score5_game_id IS NULL)) NOT VALID;
