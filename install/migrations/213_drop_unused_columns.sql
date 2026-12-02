-- Drop the columns that no running server uses, which hold no data on production: the characters
-- of Detrimental Characters games, the best scores of 6-player games, and the reasons of banned and
-- muted IPs, which no server writes. First, the trigger that deletes a game stops updating the best
-- scores of 6-player games.
CREATE OR REPLACE FUNCTION uncount_game() RETURNS TRIGGER AS $_$
DECLARE
    normal INTEGER := CASE WHEN OLD.end_condition = 1 THEN 1 ELSE 0 END;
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
     * picks it: the highest score, then the fewest options, then the first game. Only the players
     * whose best score this game set are searched, because a player can have many games.
     */
    UPDATE user_stats SET
        best_score2 = CASE WHEN OLD.num_players = 2 THEN b.score ELSE best_score2 END,
        best_score2_mod = CASE WHEN OLD.num_players = 2 THEN b.modifier ELSE best_score2_mod END,
        best_score2_game_id = CASE WHEN OLD.num_players = 2 THEN b.id ELSE best_score2_game_id END,
        best_score3 = CASE WHEN OLD.num_players = 3 THEN b.score ELSE best_score3 END,
        best_score3_mod = CASE WHEN OLD.num_players = 3 THEN b.modifier ELSE best_score3_mod END,
        best_score3_game_id = CASE WHEN OLD.num_players = 3 THEN b.id ELSE best_score3_game_id END,
        best_score4 = CASE WHEN OLD.num_players = 4 THEN b.score ELSE best_score4 END,
        best_score4_mod = CASE WHEN OLD.num_players = 4 THEN b.modifier ELSE best_score4_mod END,
        best_score4_game_id = CASE WHEN OLD.num_players = 4 THEN b.id ELSE best_score4_game_id END,
        best_score5 = CASE WHEN OLD.num_players = 5 THEN b.score ELSE best_score5 END,
        best_score5_mod = CASE WHEN OLD.num_players = 5 THEN b.modifier ELSE best_score5_mod END,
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
        /* The modifier has the bits of ScoreModifier in server/src/model.rs. */
        SELECT g.score,
            (g.deck_plays::int + 2 * g.empty_clues::int + 4 * g.one_extra_card::int
                + 8 * g.one_less_card::int + 16 * g.all_or_nothing::int)::smallint AS modifier,
            g.id
        FROM game_participants other
        JOIN games g ON g.id = other.game_id
        WHERE other.user_id = a.user_id
            AND g.id <> OLD.id
            AND g.variant_id = OLD.variant_id
            AND g.num_players = OLD.num_players
        ORDER BY g.score DESC, modifier, g.datetime_finished, g.id
        LIMIT 1
    ) b ON TRUE
    WHERE user_stats.user_id = a.user_id AND user_stats.variant_id = OLD.variant_id;

    UPDATE seeds SET num_games = num_games - 1 WHERE seed = OLD.seed;
    RETURN OLD;
END $_$ LANGUAGE 'plpgsql';

ALTER TABLE game_participants DROP COLUMN character_id, DROP COLUMN assigned_metadata;
ALTER TABLE user_stats
    DROP COLUMN best_score6, DROP COLUMN best_score6_mod, DROP COLUMN best_score6_game_id;
ALTER TABLE banned_ips DROP COLUMN reason;
ALTER TABLE muted_ips DROP COLUMN reason;
