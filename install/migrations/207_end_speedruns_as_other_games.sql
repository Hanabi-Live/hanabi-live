-- Speedruns were removed, and the server replays every game without their rules. A failed speedrun
-- ended as soon as a perfect score was no longer possible. Without the rule, its game would not have
-- ended there, so each one gets the end that it has without the rule:
--
-- - Most become terminated by the first player, with a "game over" action after the last move.
-- - The ones with "All or Nothing" end on their own as a failed All or Nothing game.
-- - The ones listed below failed on the last turn, so they end normally with their score.
--
-- On production, 75,541, 3,863, and 210 games, as replays of each game with the new rules showed.
-- Every other speedrun replays the same without the rule, so it becomes an ordinary game. Its
-- players' counts of normal games then include it, and the 210 games can set best scores.

SET LOCAL work_mem = '128MB';

-- The failed speedruns that end normally without the rule, with their scores.
CREATE TEMPORARY TABLE normal_speedrun_fails (id INTEGER PRIMARY KEY, score SMALLINT NOT NULL);
INSERT INTO normal_speedrun_fails (id, score) VALUES
    (129218,17),(218762,21),(224152,13),(233826,21),(241198,23),(262546,24),(274636,19),(284112,21),
    (289710,17),(300814,20),(305081,22),(313772,24),(341745,24),(365315,21),(377109,22),(394876,22),
    (398419,10),(408481,24),(412343,24),(415800,27),(424454,24),(428163,24),(428187,22),(431443,23),
    (433588,23),(433589,23),(447198,23),(453261,24),(454636,22),(455498,24),(456123,22),(457696,23),
    (459385,24),(462405,23),(468018,23),(469939,22),(473275,22),(473717,24),(479333,22),(484431,24),
    (505361,23),(506882,24),(515682,21),(518987,24),(546771,23),(548005,22),(550615,22),(551551,22),
    (554339,12),(554419,19),(554840,27),(556205,21),(556234,24),(556251,23),(556812,14),(560026,22),
    (563013,28),(563732,21),(572158,24),(572398,22),(579374,24),(596939,21),(610116,24),(647703,23),
    (648787,24),(651490,23),(651671,22),(651700,22),(659628,24),(662992,21),(676621,21),(680984,22),
    (684427,21),(693071,23),(693594,14),(698593,23),(704598,23),(707632,21),(711979,23),(712631,21),
    (721178,21),(726943,22),(739033,22),(744199,22),(758677,21),(772131,22),(779690,21),(782244,23),
    (782870,22),(786147,23),(787694,23),(787917,21),(789548,23),(790127,21),(790430,23),(795473,19),
    (796188,18),(799826,22),(801120,23),(802660,23),(804322,24),(805378,23),(811080,20),(819937,20),
    (840436,22),(909033,23),(948657,21),(956988,23),(957829,23),(958258,22),(959511,22),(962360,24),
    (968607,24),(969176,22),(972389,22),(973839,22),(978947,24),(979326,24),(981718,23),(984146,23),
    (988956,22),(989157,22),(992236,22),(998211,19),(1005446,23),(1005979,23),(1010805,24),(1019339,22),
    (1019423,22),(1022685,26),(1023888,21),(1025307,21),(1034800,20),(1037988,21),(1038885,22),(1039068,18),
    (1039586,22),(1041828,28),(1046324,22),(1054124,23),(1055996,22),(1059420,21),(1062235,29),(1092030,20),
    (1103787,20),(1118905,21),(1134504,23),(1136632,24),(1141653,21),(1146109,22),(1151527,24),(1172124,27),
    (1173040,28),(1177703,25),(1179980,22),(1181355,23),(1183538,22),(1184391,24),(1188368,23),(1189709,23),
    (1189945,24),(1190343,26),(1192990,25),(1192997,27),(1193809,23),(1200401,20),(1216621,28),(1220415,22),
    (1222694,23),(1227724,21),(1227794,19),(1232792,21),(1253154,23),(1304541,24),(1304708,23),(1316446,27),
    (1331991,23),(1403554,24),(1403655,27),(1425418,24),(1432761,22),(1439970,23),(1439981,23),(1442134,19),
    (1465402,22),(1466691,22),(1482255,24),(1483494,24),(1528332,22),(1528355,24),(1594558,22),(1602552,24),
    (1609432,23),(1618607,24),(1619700,23),(1621720,24),(1630580,24),(1647913,22),(1671945,22),(1687170,21),
    (1689715,24),(1691263,23),(1796838,21),(1843865,24),(1843984,22),(1876283,14),(1888885,21),(1927445,24),
    (1932276,20),(2079233,22);

INSERT INTO game_actions (game_id, turn, type, target, value)
SELECT g.id, (SELECT max(a.turn) + 1 FROM game_actions a WHERE a.game_id = g.id), 4, 0, 4
FROM games g
WHERE g.speedrun AND g.end_condition = 5 AND NOT g.all_or_nothing
    AND g.id NOT IN (SELECT id FROM normal_speedrun_fails);

UPDATE games SET end_condition = 4, num_turns = num_turns + 1
WHERE speedrun AND end_condition = 5 AND NOT all_or_nothing
    AND id NOT IN (SELECT id FROM normal_speedrun_fails);

UPDATE games SET end_condition = 8 WHERE speedrun AND end_condition = 5 AND all_or_nothing;

UPDATE games g SET end_condition = 1, score = f.score
FROM normal_speedrun_fails f
WHERE g.id = f.id AND g.speedrun AND g.end_condition = 5;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM games WHERE end_condition = 5) THEN
        RAISE EXCEPTION 'A failed speedrun is left';
    END IF;
END $$;

-- The speedruns that ended normally, which now count as normal games.
CREATE TEMPORARY TABLE normal_speedruns AS
SELECT p.user_id, g.variant_id, g.num_players, g.score,
    -- The modifier has the bits of ScoreModifier in server/src/model.rs.
    (g.deck_plays::int + 2 * g.empty_clues::int + 4 * g.one_extra_card::int
        + 8 * g.one_less_card::int + 16 * g.all_or_nothing::int)::smallint AS modifier,
    g.datetime_finished, g.id, g.id IN (SELECT id FROM normal_speedrun_fails) AS new_score
FROM games g
JOIN game_participants p ON p.game_id = g.id
WHERE g.speedrun AND g.end_condition = 1;

-- The best of the new scores of each player, as the server picks it: the highest score, then the
-- fewest options, then the first game.
CREATE TEMPORARY TABLE new_best_scores AS
SELECT DISTINCT ON (user_id, variant_id, num_players)
    user_id, variant_id, num_players, score, modifier, datetime_finished, id
FROM normal_speedruns
WHERE new_score
ORDER BY user_id, variant_id, num_players, score DESC, modifier, datetime_finished, id;

UPDATE games SET speedrun = FALSE WHERE speedrun;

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
            + CASE WHEN games.end_condition = 1 THEN change ELSE 0 END
    FROM games
    WHERE users.id = participant.user_id AND games.id = participant.game_id;
    RETURN NULL;
END $_$ LANGUAGE 'plpgsql';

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
        best_score5_game_id = CASE WHEN OLD.num_players = 5 THEN b.id ELSE best_score5_game_id END,
        best_score6 = CASE WHEN OLD.num_players = 6 THEN b.score ELSE best_score6 END,
        best_score6_mod = CASE WHEN OLD.num_players = 6 THEN b.modifier ELSE best_score6_mod END,
        best_score6_game_id = CASE WHEN OLD.num_players = 6 THEN b.id ELSE best_score6_game_id END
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
                WHEN 6 THEN s.best_score6_game_id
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

-- Update the rows that the server writes last, so that they stay locked only for these updates.
INSERT INTO user_stats (user_id, variant_id, num_games)
SELECT user_id, variant_id, count(*)::integer
FROM normal_speedruns
GROUP BY user_id, variant_id
ON CONFLICT (user_id, variant_id) DO UPDATE SET num_games = user_stats.num_games + excluded.num_games;

UPDATE users u SET num_normal_games = u.num_normal_games + c.count
FROM (SELECT user_id, count(*)::integer AS count FROM normal_speedruns GROUP BY user_id) c
WHERE u.id = c.user_id;

-- A new score replaces a best score that it beats, as when the server saves a game. A tie goes to
-- the first game.
UPDATE user_stats s SET
    best_score2 = b.score, best_score2_mod = b.modifier, best_score2_game_id = b.id
FROM new_best_scores b
WHERE b.num_players = 2 AND s.user_id = b.user_id AND s.variant_id = b.variant_id
    AND (s.best_score2 IS NULL OR b.score > s.best_score2
        OR (b.score = s.best_score2 AND b.modifier < s.best_score2_mod)
        OR (b.score = s.best_score2 AND b.modifier = s.best_score2_mod AND EXISTS (
            SELECT 1 FROM games g WHERE g.id = s.best_score2_game_id
                AND (g.datetime_finished, g.id) > (b.datetime_finished, b.id))));

UPDATE user_stats s SET
    best_score3 = b.score, best_score3_mod = b.modifier, best_score3_game_id = b.id
FROM new_best_scores b
WHERE b.num_players = 3 AND s.user_id = b.user_id AND s.variant_id = b.variant_id
    AND (s.best_score3 IS NULL OR b.score > s.best_score3
        OR (b.score = s.best_score3 AND b.modifier < s.best_score3_mod)
        OR (b.score = s.best_score3 AND b.modifier = s.best_score3_mod AND EXISTS (
            SELECT 1 FROM games g WHERE g.id = s.best_score3_game_id
                AND (g.datetime_finished, g.id) > (b.datetime_finished, b.id))));

UPDATE user_stats s SET
    best_score4 = b.score, best_score4_mod = b.modifier, best_score4_game_id = b.id
FROM new_best_scores b
WHERE b.num_players = 4 AND s.user_id = b.user_id AND s.variant_id = b.variant_id
    AND (s.best_score4 IS NULL OR b.score > s.best_score4
        OR (b.score = s.best_score4 AND b.modifier < s.best_score4_mod)
        OR (b.score = s.best_score4 AND b.modifier = s.best_score4_mod AND EXISTS (
            SELECT 1 FROM games g WHERE g.id = s.best_score4_game_id
                AND (g.datetime_finished, g.id) > (b.datetime_finished, b.id))));

UPDATE user_stats s SET
    best_score5 = b.score, best_score5_mod = b.modifier, best_score5_game_id = b.id
FROM new_best_scores b
WHERE b.num_players = 5 AND s.user_id = b.user_id AND s.variant_id = b.variant_id
    AND (s.best_score5 IS NULL OR b.score > s.best_score5
        OR (b.score = s.best_score5 AND b.modifier < s.best_score5_mod)
        OR (b.score = s.best_score5 AND b.modifier = s.best_score5_mod AND EXISTS (
            SELECT 1 FROM games g WHERE g.id = s.best_score5_game_id
                AND (g.datetime_finished, g.id) > (b.datetime_finished, b.id))));

DROP TABLE new_best_scores;
DROP TABLE normal_speedruns;
DROP TABLE normal_speedrun_fails;
