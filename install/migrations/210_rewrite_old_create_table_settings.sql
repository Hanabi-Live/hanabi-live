-- Settings that older servers stored name the variant of the table that the "Create Game" form
-- starts from, and keep a clock for an untimed table: beside the options, or in the options with
-- "timed" set to false. Rewrite them in the current form, as the server reads them now: the variant
-- by its ID, or the default variant when the catalog no longer has it, and a clock only in the
-- options of a timed table. On production, about 13,800 users have them.

-- The "Cow & Pig" variants were renamed to "Cow and Pig".
UPDATE users u SET settings = jsonb_set(u.settings, '{createTable,options,variantId}', to_jsonb(v.id))
FROM variants v
WHERE v.name = replace(
    u.settings->'createTable'->'options'->>'variantName', 'Cow & Pig (', 'Cow and Pig (');

UPDATE users SET settings = settings #- '{createTable,options,variantName}'
WHERE settings->'createTable'->'options' ? 'variantName';

UPDATE users SET settings = settings #- '{createTable,options,timeControl}'
WHERE settings->'createTable'->'timed' = 'false'::jsonb;

UPDATE users SET settings = settings #- '{createTable,timeControl}' #- '{createTable,timed}'
WHERE settings->'createTable' ?| ARRAY['timeControl', 'timed'];
