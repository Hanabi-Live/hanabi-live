-- Every account has a lookalike key (none was NULL on production on 2026-12-02), and the server sets
-- it for each new account and rename. The users table is small, so the check of every row is short.
ALTER TABLE users ALTER COLUMN lookalike_key SET NOT NULL;
