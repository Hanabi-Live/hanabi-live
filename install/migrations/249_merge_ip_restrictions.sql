-- requires-stop
-- Merge "banned_ips" and "muted_ips", which had the same columns, into "ip_restrictions". Store IP
-- addresses as INET, so that PostgreSQL rejects an invalid one. This rewrites "users".
--
-- On 2026-12-06, production had 15 banned IPs, 40 muted IPs, and 104,008 users. Every IP address
-- was valid.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes IP addresses
-- as text and reads the old tables.

CREATE TABLE ip_restrictions (
    ip                INET         NOT NULL,
    restriction       TEXT         NOT NULL  CHECK (restriction IN ('ban', 'mute')),

    /* The user whose IP address it was, if any. It outlives the user. */
    user_id           INTEGER      NULL      DEFAULT NULL,

    datetime_created  TIMESTAMPTZ  NOT NULL  DEFAULT NOW(),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
    PRIMARY KEY (ip, restriction)
);

INSERT INTO ip_restrictions (ip, restriction, user_id, datetime_created)
SELECT ip::inet, 'ban', user_id, datetime_banned FROM banned_ips
UNION ALL
SELECT ip::inet, 'mute', user_id, datetime_banned FROM muted_ips;

DROP TABLE banned_ips;
DROP TABLE muted_ips;

ALTER TABLE users ALTER COLUMN last_ip TYPE INET USING last_ip::inet;
