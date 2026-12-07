-- requires-stop
-- Name the restrictions that "ip_restrictions.restriction" stores in a lookup table, as
-- "end_conditions" names the end conditions. This rewrites "ip_restrictions", which is small.
--
-- On 2026-12-07, production had 55 IP restrictions.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes and reads the
-- restriction as text.

/* The numbers that "ip_restrictions.restriction" stores. */
CREATE TABLE ip_restriction_types (
    id    SMALLINT  PRIMARY KEY,
    name  TEXT      NOT NULL  UNIQUE
);
INSERT INTO ip_restriction_types (id, name) VALUES
    (1, 'ban'),
    (2, 'mute');

ALTER TABLE ip_restrictions
    DROP CONSTRAINT ip_restrictions_restriction_check,
    ALTER COLUMN restriction TYPE SMALLINT
        USING CASE restriction WHEN 'ban' THEN 1 WHEN 'mute' THEN 2 END,
    ADD CONSTRAINT ip_restrictions_restriction_fkey FOREIGN KEY (restriction)
        REFERENCES ip_restriction_types (id);
