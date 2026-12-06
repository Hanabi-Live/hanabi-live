-- Name the numbers that "games.end_condition" and "game_actions.type" store, in new lookup
-- tables, and make the columns refer to them. A lookup table, not an enum type, keeps the
-- SMALLINT columns, so that the 83 million rows of "game_actions" are not rewritten. The old server
-- writes only these numbers, so this can run while it runs.
--
-- The foreign keys are NOT VALID here, so that adding them does not scan the tables. Migration 248
-- validates them without blocking writes.

/*
 * The numbers that "games.end_condition" and the value of a game over in "game_actions" store, and
 * their names in the protocol. See "end_condition_to_db" in "server/src/archive.rs".
 */
CREATE TABLE end_conditions (
    id    SMALLINT  PRIMARY KEY,
    name  TEXT      NOT NULL  UNIQUE
);
INSERT INTO end_conditions (id, name) VALUES
    (1, 'normal'),
    (2, 'strikeout'),
    (3, 'timeout'),
    (4, 'idleTimeout'),
    (5, 'terminatedByPlayer'),
    (6, 'terminatedByVote'),
    (7, 'allOrNothingFail'),
    (8, 'allOrNothingSoftlock');

/* The numbers that "game_actions.type" stores. See "RecordedActionType" in the engine. */
CREATE TABLE action_types (
    id    SMALLINT  PRIMARY KEY,
    name  TEXT      NOT NULL  UNIQUE
);
INSERT INTO action_types (id, name) VALUES
    (0, 'play'),
    (1, 'discard'),
    (2, 'colorClue'),
    (3, 'rankClue'),
    (4, 'gameOver'),
    (5, 'gameOverByVote');

ALTER TABLE games
    ADD CONSTRAINT games_end_condition_fkey FOREIGN KEY (end_condition)
        REFERENCES end_conditions (id) NOT VALID;

ALTER TABLE game_actions
    ADD CONSTRAINT game_actions_type_fkey FOREIGN KEY (type)
        REFERENCES action_types (id) NOT VALID;
