-- requires-stop
-- Give each variant that the server created with an ID from 10000 the lowest ID that no variant
-- has. A new variant now takes the lowest free ID. On 2026-12-03, production had two such variants,
-- Critical Twos (6 Suits) and Critical Threes (6 Suits) (IDs 10000 and 10001), and no game, best
-- score, or live table used them. Stop the server before this migration (with /gracefulStop): the
-- old server keeps the old IDs, and would save a game with one of them.
DO $$
BEGIN
    IF EXISTS (SELECT FROM games WHERE variant_id >= 10000)
        OR EXISTS (SELECT FROM user_stats WHERE variant_id >= 10000)
        OR EXISTS (SELECT FROM live_tables WHERE payload ~ '"variantId":[0-9]{5}')
        OR EXISTS (SELECT FROM live_table_parts WHERE value ~ '"variantId":[0-9]{5}')
    THEN
        RAISE EXCEPTION 'A game, a best score, or a live table uses a variant ID from 10000.';
    END IF;
END $$;

WITH moving AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY id) AS n FROM variants WHERE id >= 10000
), free AS (
    SELECT free.id, ROW_NUMBER() OVER (ORDER BY free.id) AS n
    FROM generate_series(0, 32767) AS free(id)
    WHERE NOT EXISTS (SELECT FROM variants WHERE variants.id = free.id)
)
UPDATE variants SET id = free.id
FROM moving JOIN free USING (n)
WHERE variants.id = moving.id;
