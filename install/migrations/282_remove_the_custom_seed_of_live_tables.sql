-- The server no longer reads the "customSeed" key of a live table's options. It rejects a key that
-- it does not know, so this removes the key from the checkpoints that an older release saved.
UPDATE live_tables
SET payload = jsonb_set(payload::jsonb, '{extra}', (payload::jsonb -> 'extra') - 'customSeed')::text
WHERE payload IS NOT NULL
    AND payload::jsonb -> 'extra' ? 'customSeed';
