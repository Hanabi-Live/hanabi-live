-- requires-stop
-- Rename the variant of each user's stored "Create Game" settings from "variant" to
-- "variantRecipe", the new name of the game option. Stop the server before this migration (with
-- /gracefulStop): the old server refuses the new settings, and the new server refuses the old ones.
-- On 2026-12-03, production had 13,791 such users.
UPDATE users
SET settings = jsonb_set(
    settings #- '{createTable,options,variant}',
    '{createTable,options,variantRecipe}',
    settings -> 'createTable' -> 'options' -> 'variant'
)
WHERE settings -> 'createTable' -> 'options' ? 'variant';
