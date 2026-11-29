-- A private message to a deleted user is deleted with them, as a message from them is. Production
-- has 5 messages, of 550,665, to users who no longer exist.
DELETE FROM chat_log_pm p WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p.recipient_id);

-- Last, because it locks the chat_log_pm table until the migration commits. NOT VALID skips the
-- check of the existing messages, which the next migration does without blocking reads and writes.
ALTER TABLE chat_log_pm
    ADD CONSTRAINT chat_log_pm_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES users (id)
    ON DELETE CASCADE NOT VALID;
