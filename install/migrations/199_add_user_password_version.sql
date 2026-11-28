-- Device cookies are signed with this version, which only a password change increases. An
-- automatic upgrade of the password hash keeps them, and a logout does not end them.
ALTER TABLE users ADD COLUMN password_version INTEGER NOT NULL DEFAULT 0;
