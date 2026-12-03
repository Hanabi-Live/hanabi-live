-- requires-stop
-- Mark each game that a bot played in before games recorded it, and take those games out of the
-- statistics of their players. A game has a bot when one of its players has a bot account now.
-- Stop the server before this migration (with /gracefulStop), because a game that saves meanwhile
-- would change the counts after they are computed. The server writes the achievements again when it
-- starts. On 2026-12-02, with the accounts that migration 229 flags, production had
-- 425,816 such games, played by 612 bots and 2,170 people. The 1,654 people of the bots that were
-- flagged before have 2.0 million games in all, and counting those games took 7 seconds.
-- Migration 224 is this same migration, run before migration 229 flagged more bots. It counts the
-- statistics from all the games again, so a second run is correct.
CREATE TEMPORARY TABLE bots ON COMMIT DROP AS
SELECT id FROM users WHERE is_bot;

CREATE TEMPORARY TABLE bot_games ON COMMIT DROP AS
SELECT DISTINCT p.game_id AS id
FROM game_participants p
JOIN bots b ON b.id = p.user_id;

UPDATE games SET has_bot = TRUE
FROM bot_games b
WHERE games.id = b.id AND NOT games.has_bot;

-- Each game of a bot has a bot, so the statistics of a bot are empty. Only the people who played
-- with a bot need their statistics counted again.
CREATE TEMPORARY TABLE people ON COMMIT DROP AS
SELECT DISTINCT p.user_id
FROM bot_games b
JOIN game_participants p ON p.game_id = b.id
WHERE p.user_id NOT IN (SELECT id FROM bots);

-- Each game of those people, with what the statistics read from it.
CREATE TEMPORARY TABLE played ON COMMIT DROP AS
SELECT p.user_id, g.variant_id, g.num_players, g.score, g.datetime_finished, g.id, g.has_bot,
    g.end_condition = 1 AND NOT g.has_bot AS counts,
    -- The modifier has the bits of ScoreModifier in server/src/model.rs.
    (g.deck_plays::int + 2 * g.empty_clues::int + 4 * g.one_extra_card::int
        + 8 * g.one_less_card::int + 16 * g.all_or_nothing::int)::smallint AS modifier
FROM people u
JOIN game_participants p ON p.user_id = u.user_id
JOIN games g ON g.id = p.game_id;

-- The variants in which each person played with a bot.
CREATE TEMPORARY TABLE changed ON COMMIT DROP AS
SELECT DISTINCT user_id, variant_id FROM played WHERE has_bot;

CREATE TEMPORARY TABLE variant_counts ON COMMIT DROP AS
SELECT p.user_id, p.variant_id, count(*) FILTER (WHERE p.counts) AS num_games
FROM played p
JOIN changed c ON c.user_id = p.user_id AND c.variant_id = p.variant_id
GROUP BY p.user_id, p.variant_id;

-- Each person's best game without a bot for each variant and number of players, as
-- "stats::refresh" picks it: the highest score, then the fewest options, then the first game.
CREATE TEMPORARY TABLE best ON COMMIT DROP AS
SELECT DISTINCT ON (user_id, variant_id, num_players)
    user_id, variant_id, num_players, score, modifier, id
FROM played
WHERE NOT has_bot
ORDER BY user_id, variant_id, num_players, score DESC, modifier, datetime_finished, id;
CREATE INDEX ON best (user_id, variant_id, num_players);

CREATE TEMPORARY TABLE normal_counts ON COMMIT DROP AS
SELECT user_id, count(*) FILTER (WHERE counts) AS num_normal_games
FROM played
GROUP BY user_id;

-- The server writes the rows below, so they are changed last, from the values above.
UPDATE user_stats SET
    num_games = 0,
    best_score2 = NULL, best_score2_mod = NULL, best_score2_game_id = NULL,
    best_score3 = NULL, best_score3_mod = NULL, best_score3_game_id = NULL,
    best_score4 = NULL, best_score4_mod = NULL, best_score4_game_id = NULL,
    best_score5 = NULL, best_score5_mod = NULL, best_score5_game_id = NULL
WHERE user_id IN (SELECT id FROM bots)
    AND (num_games <> 0 OR best_score2 IS NOT NULL OR best_score3 IS NOT NULL
        OR best_score4 IS NOT NULL OR best_score5 IS NOT NULL);

UPDATE user_stats s SET num_games = c.num_games
FROM variant_counts c
WHERE s.user_id = c.user_id AND s.variant_id = c.variant_id AND s.num_games <> c.num_games;

-- A best score from a game with a bot goes to the person's best game without one, if any.
UPDATE user_stats s SET (best_score2, best_score2_mod, best_score2_game_id) = (
    SELECT b.score, b.modifier, b.id FROM best b
    WHERE b.user_id = s.user_id AND b.variant_id = s.variant_id AND b.num_players = 2
)
FROM games g
WHERE g.id = s.best_score2_game_id AND g.has_bot;
UPDATE user_stats s SET (best_score3, best_score3_mod, best_score3_game_id) = (
    SELECT b.score, b.modifier, b.id FROM best b
    WHERE b.user_id = s.user_id AND b.variant_id = s.variant_id AND b.num_players = 3
)
FROM games g
WHERE g.id = s.best_score3_game_id AND g.has_bot;
UPDATE user_stats s SET (best_score4, best_score4_mod, best_score4_game_id) = (
    SELECT b.score, b.modifier, b.id FROM best b
    WHERE b.user_id = s.user_id AND b.variant_id = s.variant_id AND b.num_players = 4
)
FROM games g
WHERE g.id = s.best_score4_game_id AND g.has_bot;
UPDATE user_stats s SET (best_score5, best_score5_mod, best_score5_game_id) = (
    SELECT b.score, b.modifier, b.id FROM best b
    WHERE b.user_id = s.user_id AND b.variant_id = s.variant_id AND b.num_players = 5
)
FROM games g
WHERE g.id = s.best_score5_game_id AND g.has_bot;

UPDATE users SET num_normal_games = 0
WHERE is_bot AND num_normal_games <> 0;

UPDATE users SET num_normal_games = c.num_normal_games
FROM normal_counts c
WHERE users.id = c.user_id AND users.num_normal_games <> c.num_normal_games;
