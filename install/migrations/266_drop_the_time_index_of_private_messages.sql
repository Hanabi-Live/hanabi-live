-- no-transaction
-- Drop "chat_log_pm_index_datetime_sent_id" (18 MB). No query sorts or filters private messages by
-- time: the history sorts them by ID. On 2026-12-06, production had scanned the index 3 times in
-- its life. Dropping it concurrently does not block the server.
DROP INDEX CONCURRENTLY IF EXISTS chat_log_pm_index_datetime_sent_id;
