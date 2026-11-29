-- Check that each existing private message has a recipient in the users table. This scans the
-- chat_log_pm table, but it does not block reads and writes.
ALTER TABLE chat_log_pm VALIDATE CONSTRAINT chat_log_pm_recipient_id_fkey;
