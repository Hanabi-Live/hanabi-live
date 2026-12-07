-- requires-stop
-- Name every timestamp column with the "datetime_" prefix, as most of them already were.
--
-- Stop the server before this migration (with /gracefulStop): the old server uses the old names.

ALTER TABLE user_identity_tokens RENAME COLUMN expires_at TO datetime_expires;
ALTER TABLE login_failures RENAME COLUMN blocked_until TO datetime_blocked_until;
ALTER TABLE chat_log RENAME COLUMN deleted_at TO datetime_deleted;

-- PostgreSQL names a NOT NULL constraint after its column, so the constraints get the new names
-- that a new installation gives them.
ALTER TABLE user_identity_tokens
    RENAME CONSTRAINT user_identity_tokens_expires_at_not_null
    TO user_identity_tokens_datetime_expires_not_null;
ALTER TABLE login_failures
    RENAME CONSTRAINT login_failures_blocked_until_not_null
    TO login_failures_datetime_blocked_until_not_null;
