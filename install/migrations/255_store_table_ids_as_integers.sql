-- requires-stop
-- Store live table IDs as INTEGER, not BIGINT, as games and users store theirs. This rewrites
-- "chat_log", because of its "table_id" column.
--
-- On 2026-12-06, the highest table ID on production was 19,635. On a laptop, a rewrite of
-- "chat_log" took 2.5 minutes for 31 million messages (7.9 GB with indexes). It needs free disk
-- space for a second copy of the table.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes table IDs as
-- BIGINT.

ALTER SEQUENCE live_table_ids AS INTEGER MAXVALUE 2147483647;
ALTER TABLE live_tables ALTER COLUMN id TYPE INTEGER;
ALTER TABLE live_table_parts ALTER COLUMN table_id TYPE INTEGER;
ALTER TABLE chat_log ALTER COLUMN table_id TYPE INTEGER;
