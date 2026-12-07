-- requires-stop
-- downtime-minutes: 0
-- Drop "user_identity_tokens.token_hash", an Argon2 hash of each identity token. A token has 96
-- random bytes, so no one can guess it, and its keyed hash in "token_lookup_hash" is enough to find
-- and check it. On 2026-12-06, production had 8 tokens.
--
-- Stop the server before this migration (with /gracefulStop): the old server reads and writes the
-- column.

ALTER TABLE user_identity_tokens DROP COLUMN token_hash;
