-- requires-stop
-- Put the modifiers of each recipe in the new variant order, which is the order of the rows of
-- the variant builder. The rank modifiers keep the special ranks first and the critical ranks
-- next, but the scarce rank now comes before the abundant ranks. The rules that take no rank go
-- in the order of the rows: every clue, color clues, rank clues, play, and the hand. A recipe in
-- another order no longer parses, so this rewrites the recipe of each variant and each saved
-- Create Game recipe. Each variant keeps its ID, so its games and seeds do not change. The server
-- records the new names when it starts.
--
-- On 2026-12-06, a copy of production after migration 242 had 1,990 variants and 515 saved
-- recipes in another order.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes recipes in
-- the old order.

/*
 * The recipe with its modifiers in order. A modifier that this does not know sorts last. A suit
 * that is both inverted and reversed now writes `rev` before `inv`, such as `ra.dark.rev.inv`.
 */
CREATE FUNCTION pg_temp.ordered_recipe(recipe text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT regexp_replace(split_part(recipe, '_', 1), '\.inv\.rev(-|$)', '.rev.inv\1', 'g')
        || coalesce((
        SELECT string_agg('_' || modifier, '' ORDER BY
            /* The rank modifiers come before the rules that take no rank. */
            modifier !~ '^[0-9]',
            CASE
                WHEN modifier ~ '^[0-9]' THEN
                    CASE substring(modifier FROM '^[0-9]+(.*)$')
                        WHEN 'crit' THEN 1
                        WHEN 'scarce' THEN 2
                        WHEN 'abundant' THEN 3
                        ELSE 0
                    END
                ELSE array_position(ARRAY[
                    'emptyclues', 'starved', 'alt', 'cowpig', 'duck',
                    'cb', 'cm',
                    'nb', 'nm', 'oe', 'syn', 'funnels', 'chimneys',
                    'allornothing', 'deckplays', 'updown', 'hole', 'sudoku',
                    'extracard', 'lesscard'
                ], modifier)
            END,
            CASE WHEN modifier ~ '^[0-9]' THEN substring(modifier FROM '^[0-9]+')::integer END
        )
        FROM unnest((string_to_array(recipe, '_'))[2:]) AS m(modifier)
    ), '')
$$;

/* Two recipes are never the same variant, so the new recipes do not collide. */
UPDATE variants
SET recipe = pg_temp.ordered_recipe(recipe)
WHERE recipe <> pg_temp.ordered_recipe(recipe);

/* The server writes the settings, so they go last. */
UPDATE users
SET settings = jsonb_set(
    settings,
    '{createTable,options,variantRecipe}',
    to_jsonb(pg_temp.ordered_recipe(settings->'createTable'->'options'->>'variantRecipe'))
)
WHERE jsonb_typeof(settings->'createTable'->'options'->'variantRecipe') = 'string'
    AND settings->'createTable'->'options'->>'variantRecipe'
        <> pg_temp.ordered_recipe(settings->'createTable'->'options'->>'variantRecipe');
