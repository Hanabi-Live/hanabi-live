-- Make "users.lookalike_key" unique, so that the database also refuses two accounts whose names
-- look alike. The server already refuses them. A name without a key looks like no other name, so
-- the index leaves out empty keys. On 2026-12-06, production had 104,016 users and no shared or
-- empty key. Building the index locks "users" against writes for less than a second.
DROP INDEX users_index_lookalike_key;
CREATE UNIQUE INDEX users_index_lookalike_key ON users (lookalike_key) WHERE lookalike_key <> '';
