-- requires-stop
-- Name the sources that "chat_log.source" stores in a lookup table, as "end_conditions" names the
-- end conditions. This rewrites "chat_log".
--
-- On 2026-12-06, a laptop rewrote "chat_log" in 2.5 minutes for 31 million messages (7.9 GB with
-- indexes), in migration 255. The rewrite needs free disk space for a second copy of the table.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes and reads the
-- source as text.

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
    ADD CONSTRAINT chat_log_source_fkey FOREIGN KEY (source) REFERENCES chat_sources (id),
    ADD CONSTRAINT chat_log_user_id_check CHECK ((source = 1) = (user_id IS NOT NULL));
