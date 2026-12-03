-- requires-stop
-- Name the variant of each user's stored "Create Game" settings by its recipe instead of its ID. An
-- ID that no variant has becomes No Variant, the default. Stop the server before this migration
-- (with /gracefulStop): the old server refuses the new settings, and the new server refuses the old
-- ones. On 2026-12-02, production had 13,791 such users.
UPDATE users
SET settings = jsonb_set(
    settings #- '{createTable,options,variantId}',
    '{createTable,options,variant}',
    to_jsonb(v.recipe)
)
FROM variants v
WHERE users.settings -> 'createTable' -> 'options' ? 'variantId'
    AND v.id::TEXT = users.settings -> 'createTable' -> 'options' ->> 'variantId';

UPDATE users
SET settings = settings #- '{createTable,options,variantId}'
WHERE settings -> 'createTable' -> 'options' ? 'variantId';
