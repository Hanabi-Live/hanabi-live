-- requires-stop
-- Store "users.seconds_reviewing" and "live_tables.revision" as INTEGER, as the other counts are.
-- This rewrites "users".
--
-- On 2026-12-06, the largest time in replays on production was 1,985,138 seconds, the highest
-- revision was 1,453, and there were 104,008 users.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes these columns
-- as BIGINT.

ALTER TABLE users ALTER COLUMN seconds_reviewing TYPE INTEGER;
ALTER TABLE live_tables ALTER COLUMN revision TYPE INTEGER;
