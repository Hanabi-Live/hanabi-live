-- requires-stop
-- Name the sources that "chat_log.source" stores in a lookup table, as "end_conditions" names the
-- end conditions. Store "chat_log.discord_message_id" as BIGINT, as Discord IDs are 64-bit numbers.
-- This rewrites "chat_log" once, for both columns.
--
-- On 2026-12-07, production had 958 Discord message IDs. Each one was a number, and the largest
-- (1579305538502656082) fits in a BIGINT.
--
-- On 2026-12-07, this migration took 95 seconds on a laptop, on 31 million made-up messages
-- (6.5 GB with indexes). On 2026-12-06, migration 255 rewrote the production copy of "chat_log" in
-- 2.5 minutes on a laptop. The rewrite needs free disk space for a second copy of the table.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes and reads the
-- source and the Discord message ID as text.

/* The numbers that "chat_log.source" stores. */
CREATE TABLE chat_sources (
    id    SMALLINT  PRIMARY KEY,
    name  TEXT      NOT NULL  UNIQUE
);
INSERT INTO chat_sources (id, name) VALUES
    (1, 'user'),
    (2, 'server'),
    (3, 'discord');

ALTER TABLE chat_log
    DROP CONSTRAINT chat_log_source_check,
    DROP CONSTRAINT chat_log_user_id_check,
    ALTER COLUMN source TYPE SMALLINT
        USING CASE source WHEN 'user' THEN 1 WHEN 'server' THEN 2 WHEN 'discord' THEN 3 END,
    ALTER COLUMN discord_message_id TYPE BIGINT USING discord_message_id::BIGINT,
    ADD CONSTRAINT chat_log_source_fkey FOREIGN KEY (source) REFERENCES chat_sources (id),
    ADD CONSTRAINT chat_log_user_id_check CHECK ((source = 1) = (user_id IS NOT NULL));
