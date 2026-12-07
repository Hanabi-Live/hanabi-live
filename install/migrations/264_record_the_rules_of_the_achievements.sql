-- Record the rules that "user_achievements" follows, so that the server writes every player's
-- achievements again at a start only when the rules changed. The old server does not use the
-- table.

CREATE TABLE achievement_rules (
    /* A hash of the rules. The table has at most one row. */
    fingerprint  TEXT  PRIMARY KEY
);
