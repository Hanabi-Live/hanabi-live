-- requires-stop
-- Move the five extra options (Bottom-Deck Blind Plays, Empty Clues, One Extra Card, One Less
-- Card, and All or Nothing) into the variants, as rules of their recipes. A game with an option
-- moves to the variant of its recipe with the option's rule, such as "r-y-g-b-p_emptyclues". The
-- migration creates each such variant that does not exist yet, with the lowest free ID. Then it
-- counts the statistics of the variants that games left or joined again, moves the live tables
-- to the new variants, and moves each player's saved Create Game options into its recipe.
-- Migration 242 then drops the option columns.
--
-- A game keeps its seed, because a seed decides the deck. A seed from before has the letter "e"
-- for One Extra Card and "l" for One Less Card, such as "p2v0e5".
--
-- On 2026-12-06, 224,796 games had an option, which needed 4,253 new variants. 14,250 users had
-- saved Create Game options, 2,283 of them with an option.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes the options of
-- new games and live tables.

/* Each variant and set of options that a game or a live table has, with the recipe of its new
   variant. The rules go at the end of the recipe. Migration 243 then puts the modifiers of each
   recipe in order. A table never had both One Extra Card and One Less Card. */
CREATE TEMPORARY TABLE option_moves AS
SELECT DISTINCT
    o.variant_id AS old_id,
    o.deck_plays,
    o.empty_clues,
    o.one_extra_card,
    o.one_less_card,
    o.all_or_nothing,
    v.recipe
        || CASE WHEN o.deck_plays THEN '_deckplays' ELSE '' END
        || CASE WHEN o.empty_clues THEN '_emptyclues' ELSE '' END
        || CASE WHEN o.one_extra_card THEN '_extracard' ELSE '' END
        || CASE WHEN o.one_less_card THEN '_lesscard' ELSE '' END
        || CASE WHEN o.all_or_nothing THEN '_allornothing' ELSE '' END AS recipe
FROM (
    SELECT variant_id, deck_plays, empty_clues, one_extra_card, one_less_card, all_or_nothing
    FROM games
    WHERE deck_plays OR empty_clues OR one_extra_card OR one_less_card OR all_or_nothing
    UNION
    SELECT
        (options->>'variantId')::smallint,
        (options->>'deckPlays')::boolean,
        (options->>'emptyClues')::boolean,
        (options->>'oneExtraCard')::boolean,
        (options->>'oneLessCard')::boolean,
        (options->>'allOrNothing')::boolean
    FROM (SELECT payload::jsonb->'options' AS options FROM live_tables WHERE payload IS NOT NULL) t
) o
JOIN variants v ON v.id = o.variant_id
WHERE o.deck_plays OR o.empty_clues OR o.one_extra_card OR o.one_less_card OR o.all_or_nothing;

/* The new variants, with the lowest free IDs. The server records their names when it starts. */
INSERT INTO variants (id, recipe)
SELECT free.id, new.recipe
FROM (
    SELECT recipe, row_number() OVER (ORDER BY recipe) AS n
    FROM (SELECT DISTINCT recipe FROM option_moves) r
    WHERE NOT EXISTS (SELECT 1 FROM variants v WHERE v.recipe = r.recipe)
) new
JOIN (
    SELECT s.id::smallint AS id, row_number() OVER (ORDER BY s.id) AS n
    FROM generate_series(0, 32767) AS s(id)
    WHERE NOT EXISTS (SELECT 1 FROM variants v WHERE v.id = s.id)
) free USING (n);

CREATE TEMPORARY TABLE option_variants AS
SELECT m.*, v.id AS new_id
FROM option_moves m
JOIN variants v ON v.recipe = m.recipe;

CREATE TEMPORARY TABLE moved_games AS
SELECT g.id, o.old_id, o.new_id
FROM games g
JOIN option_variants o
    ON g.variant_id = o.old_id
    AND g.deck_plays = o.deck_plays
    AND g.empty_clues = o.empty_clues
    AND g.one_extra_card = o.one_extra_card
    AND g.one_less_card = o.one_less_card
    AND g.all_or_nothing = o.all_or_nothing;

/* The statistics that the moved games change: each of their players, on the old and new variant. */
CREATE TEMPORARY TABLE changed_stats AS
SELECT p.user_id, m.old_id AS variant_id FROM moved_games m JOIN game_participants p ON p.game_id = m.id
UNION
SELECT p.user_id, m.new_id FROM moved_games m JOIN game_participants p ON p.game_id = m.id;
ALTER TABLE changed_stats ADD PRIMARY KEY (user_id, variant_id);

UPDATE games g SET variant_id = m.new_id FROM moved_games m WHERE g.id = m.id;

/*
 * Count the changed statistics again, as the server counts them: the
 * games without a bot that ended normally, and the best score of the games without a bot at each
 * player count, which the first game with that score set.
 */
CREATE TEMPORARY TABLE recounted_stats AS
WITH played AS (
    SELECT p.user_id, g.variant_id, g.num_players, g.score, g.end_condition, g.id,
        row_number() OVER (
            PARTITION BY p.user_id, g.variant_id, g.num_players
            ORDER BY g.score DESC, g.datetime_finished, g.id
        ) AS rank
    FROM changed_stats c
    JOIN game_participants p ON p.user_id = c.user_id
    JOIN games g ON g.id = p.game_id AND g.variant_id = c.variant_id
    WHERE NOT g.has_bot
)
SELECT user_id, variant_id,
    count(*) FILTER (WHERE end_condition = 1)::integer AS num_games,
    max(score) FILTER (WHERE rank = 1 AND num_players = 2) AS best_score2,
    max(score) FILTER (WHERE rank = 1 AND num_players = 3) AS best_score3,
    max(score) FILTER (WHERE rank = 1 AND num_players = 4) AS best_score4,
    max(score) FILTER (WHERE rank = 1 AND num_players = 5) AS best_score5,
    max(id) FILTER (WHERE rank = 1 AND num_players = 2) AS best_score2_game_id,
    max(id) FILTER (WHERE rank = 1 AND num_players = 3) AS best_score3_game_id,
    max(id) FILTER (WHERE rank = 1 AND num_players = 4) AS best_score4_game_id,
    max(id) FILTER (WHERE rank = 1 AND num_players = 5) AS best_score5_game_id
FROM played
GROUP BY user_id, variant_id;

/* Live tables: the new variant, without the options, in the new checkpoint format. */
UPDATE live_tables t SET payload = (
    jsonb_set(
        (l.payload::jsonb #- '{options,deckPlays}' #- '{options,emptyClues}'
            #- '{options,oneExtraCard}' #- '{options,oneLessCard}' #- '{options,allOrNothing}'),
        '{options,variantId}',
        to_jsonb(coalesce(o.new_id, (l.payload::jsonb->'options'->>'variantId')::smallint))
    )
    || jsonb_build_object('format', 'hanabi-live-25')
)::text
FROM live_tables l
LEFT JOIN option_variants o
    ON o.old_id = (l.payload::jsonb->'options'->>'variantId')::smallint
    AND o.deck_plays = (l.payload::jsonb->'options'->>'deckPlays')::boolean
    AND o.empty_clues = (l.payload::jsonb->'options'->>'emptyClues')::boolean
    AND o.one_extra_card = (l.payload::jsonb->'options'->>'oneExtraCard')::boolean
    AND o.one_less_card = (l.payload::jsonb->'options'->>'oneLessCard')::boolean
    AND o.all_or_nothing = (l.payload::jsonb->'options'->>'allOrNothing')::boolean
WHERE t.id = l.id AND l.payload IS NOT NULL;

UPDATE live_tables
SET payload = jsonb_set(payload::jsonb, '{phase,snapshot,format}', '"hanabi-live-25"')::text
WHERE payload IS NOT NULL AND payload::jsonb #> '{phase,snapshot,format}' IS NOT NULL;

/* The game start of a live game has the same options as its table. */
UPDATE live_table_parts p SET value = jsonb_set(
    (value::jsonb #- '{setup,options,deckPlays}' #- '{setup,options,emptyClues}'
        #- '{setup,options,oneExtraCard}' #- '{setup,options,oneLessCard}'
        #- '{setup,options,allOrNothing}'),
    '{setup,options,variantId}',
    t.payload::jsonb->'options'->'variantId'
)::text
FROM live_tables t
WHERE p.table_id = t.id AND p.part = 'game/start';

/*
 * A player in a pregame, or at the start of a live game, has the best scores of the variant. A best
 * score has no modifier now.
 */
CREATE FUNCTION pg_temp.without_modifiers(players jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_agg(
        CASE WHEN jsonb_typeof(p #> '{stats,variant,bestScores}') = 'array' THEN jsonb_set(
            p,
            '{stats,variant,bestScores}',
            (
                SELECT coalesce(jsonb_agg(b - 'modified' ORDER BY i), '[]'::jsonb)
                FROM jsonb_array_elements(p #> '{stats,variant,bestScores}') WITH ORDINALITY AS e(b, i)
            )
        ) ELSE p END
        ORDER BY n
    ), '[]'::jsonb)
    FROM jsonb_array_elements(players) WITH ORDINALITY AS q(p, n)
$$;

UPDATE live_tables
SET payload = jsonb_set(
    payload::jsonb, '{phase,players}', pg_temp.without_modifiers(payload::jsonb #> '{phase,players}')
)::text
WHERE payload IS NOT NULL AND jsonb_typeof(payload::jsonb #> '{phase,players}') = 'array';

UPDATE live_table_parts
SET value = jsonb_set(value::jsonb, '{players}', pg_temp.without_modifiers(value::jsonb -> 'players'))::text
WHERE part = 'game/start' AND jsonb_typeof(value::jsonb -> 'players') = 'array';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM live_tables
        WHERE payload LIKE '%hanabi-live-24%'
            OR payload ~ '"(deckPlays|emptyClues|oneExtraCard|oneLessCard|allOrNothing|modified)"\s*:'
    ) OR EXISTS (
        SELECT 1 FROM live_table_parts
        WHERE value ~ '"(deckPlays|emptyClues|oneExtraCard|oneLessCard|allOrNothing|modified)"\s*:'
    ) THEN
        RAISE EXCEPTION 'A live table still has the old options.';
    END IF;
END $$;

/*
 * The rows that the server writes go last: the statistics, and then the saved Create Game options.
 * Each best score has no modifier now. Migration 242 drops the modifiers.
 */
DELETE FROM user_stats s USING changed_stats c
WHERE s.user_id = c.user_id AND s.variant_id = c.variant_id;
INSERT INTO user_stats (
    user_id, variant_id, num_games, best_score2, best_score3, best_score4, best_score5,
    best_score2_game_id, best_score3_game_id, best_score4_game_id, best_score5_game_id,
    best_score2_mod, best_score3_mod, best_score4_mod, best_score5_mod
)
SELECT
    user_id, variant_id, num_games, best_score2, best_score3, best_score4, best_score5,
    best_score2_game_id, best_score3_game_id, best_score4_game_id, best_score5_game_id,
    CASE WHEN best_score2 IS NOT NULL THEN 0 END, CASE WHEN best_score3 IS NOT NULL THEN 0 END,
    CASE WHEN best_score4 IS NOT NULL THEN 0 END, CASE WHEN best_score5 IS NOT NULL THEN 0 END
FROM recounted_stats;

/*
 * A saved option moves into the saved recipe. Without a saved recipe, the recipe is "No Variant".
 * The old server cleared One Extra Card and One Less Card when both were set.
 */
UPDATE users SET settings = jsonb_set(
    settings,
    '{createTable,options}',
    (settings->'createTable'->'options')
        - 'deckPlays' - 'emptyClues' - 'oneExtraCard' - 'oneLessCard' - 'allOrNothing'
        || CASE WHEN o.rules = '' THEN '{}'::jsonb ELSE jsonb_build_object(
            'variantRecipe',
            coalesce(settings->'createTable'->'options'->>'variantRecipe', 'r-y-g-b-p') || o.rules
        ) END
)
FROM (
    SELECT id,
        CASE WHEN deck_plays THEN '_deckplays' ELSE '' END
            || CASE WHEN empty_clues THEN '_emptyclues' ELSE '' END
            || CASE WHEN one_extra_card AND NOT one_less_card THEN '_extracard' ELSE '' END
            || CASE WHEN one_less_card AND NOT one_extra_card THEN '_lesscard' ELSE '' END
            || CASE WHEN all_or_nothing THEN '_allornothing' ELSE '' END AS rules
    FROM (
        SELECT id,
            coalesce((options->>'deckPlays')::boolean, false) AS deck_plays,
            coalesce((options->>'emptyClues')::boolean, false) AS empty_clues,
            coalesce((options->>'oneExtraCard')::boolean, false) AS one_extra_card,
            coalesce((options->>'oneLessCard')::boolean, false) AS one_less_card,
            coalesce((options->>'allOrNothing')::boolean, false) AS all_or_nothing
        FROM (SELECT id, settings->'createTable'->'options' AS options FROM users) u
        WHERE jsonb_typeof(options) = 'object'
    ) flags
) o
WHERE users.id = o.id;
