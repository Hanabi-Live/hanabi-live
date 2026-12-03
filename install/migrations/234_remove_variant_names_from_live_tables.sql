-- requires-stop
-- Remove the variant's name from the game options of each live table. The server now finds a
-- table's variant by its ID, which the options also hold. On 2026-12-03, every set of options on
-- production that had a name also had an ID. Stop the server before this migration (with
-- /gracefulStop): the old server would save the names again.
UPDATE live_tables
SET payload = regexp_replace(payload, ',"variantName":"(?:[^"\\]|\\.)*"', '', 'g')
WHERE payload ~ '[{,]"variantName":';

UPDATE live_table_parts
SET value = regexp_replace(value, ',"variantName":"(?:[^"\\]|\\.)*"', '', 'g')
WHERE value ~ '[{,]"variantName":';

DO $$
BEGIN
    IF EXISTS (SELECT FROM live_tables WHERE payload ~ '[{,]"variantName":')
        OR EXISTS (SELECT FROM live_table_parts WHERE value ~ '[{,]"variantName":')
    THEN
        RAISE EXCEPTION 'A live table still has a variant name in its options.';
    END IF;
END $$;
