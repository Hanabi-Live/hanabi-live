-- requires-stop
-- downtime-minutes: 1
-- Store variant IDs as INTEGER instead of SMALLINT. Every new recipe takes the lowest free ID for
-- good, and SMALLINT ends at 32,767. On 2026-12-06, production had 7,468 variants.
--
-- The new type rewrites "games" and its indexes, which blocks every read and write of the table.
-- Stop the server before this migration (with /gracefulStop). On a laptop, this migration took
-- 11 seconds on a copy of production with 1.95 million games.

ALTER TABLE variants ALTER COLUMN id TYPE INTEGER;
ALTER TABLE games ALTER COLUMN variant_id TYPE INTEGER;
ALTER TABLE user_stats ALTER COLUMN variant_id TYPE INTEGER;
ALTER TABLE user_best_scores ALTER COLUMN variant_id TYPE INTEGER;
