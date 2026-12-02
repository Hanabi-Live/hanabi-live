-- The User-Agent header of each user's latest connection, so that a bug report can be matched to
-- the user's browser and device. It is NULL until the user connects again.
ALTER TABLE users ADD COLUMN last_user_agent TEXT NULL;
