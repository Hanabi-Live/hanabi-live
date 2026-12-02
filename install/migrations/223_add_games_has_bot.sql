-- Record whether a bot played in each game, and leave such games out of the statistics of their
-- players. Games saved before this migration are not marked; the next migration marks them.
CREATE OR REPLACE FUNCTION count_game_of_participant() RETURNS TRIGGER AS $_$
DECLARE
    participant game_participants;
    change INTEGER;
BEGIN
    IF TG_OP = 'INSERT' THEN
        participant := NEW;
        change := 1;
    ELSE
        participant := OLD;
        change := -1;
    END IF;
    /* A deleted game is no longer visible here, so "uncount_game" counts it out instead. */
    UPDATE users SET
        num_games = num_games + change,
        num_normal_games = num_normal_games
            + CASE WHEN games.end_condition = 1 AND NOT games.has_bot THEN change ELSE 0 END
    FROM games
    WHERE users.id = participant.user_id AND games.id = participant.game_id;
    RETURN NULL;
END $_$ LANGUAGE 'plpgsql';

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
            AND NOT g.has_bot
            AND g.variant_id = OLD.variant_id
            AND g.num_players = OLD.num_players
        ORDER BY g.score DESC, modifier, g.datetime_finished, g.id
        LIMIT 1
    ) b ON TRUE
    WHERE user_stats.user_id = a.user_id AND user_stats.variant_id = OLD.variant_id;

    UPDATE seeds SET num_games = num_games - 1 WHERE seed = OLD.seed;
    RETURN OLD;
END $_$ LANGUAGE 'plpgsql';

-- Adding a column with a constant default changes only the table's description, so it is quick.
-- It locks "games" until the migration ends, so it comes last.
ALTER TABLE games ADD COLUMN has_bot BOOLEAN NOT NULL DEFAULT FALSE;
