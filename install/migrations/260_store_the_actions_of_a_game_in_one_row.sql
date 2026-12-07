-- requires-stop
-- downtime-minutes: 1
-- Store the actions of a game in one row of "game_actions", as 3 bytes for each action, not in one
-- row for each action. The server reads and writes all the actions of a game at once, and a row
-- for each action took more space for its header and its index than for its data. The game over
-- rows are left out: "games" holds the end of a game since migration 259.
--
-- On 2026-12-07, a copy of production had 84 million action rows (9 GB with the index) in 1.9
-- million games. On a laptop, this migration took 43 seconds on that copy, and the new table took
-- 352 MB. It needs free disk space for both tables until it ends.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes a row for each
-- action.

/*
 * Each action is 3 bytes: an ID in the "action_types" table, the target, and the value (0 for a
 * play or a discard). The table is built with a temporary name, so that its constraints get their
 * final names when it takes the name of the old table.
 */
CREATE TABLE game_actions_new (
    game_id  INTEGER  PRIMARY KEY,
    actions  BYTEA    NOT NULL,
    FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE,
    CONSTRAINT game_actions_actions_check
        CHECK (octet_length(actions) > 0 AND octet_length(actions) % 3 = 0)
);

INSERT INTO game_actions_new (game_id, actions)
SELECT
    game_id,
    string_agg(
        substring(int4send((type::INTEGER << 16) | (target << 8) | COALESCE(value, 0)) FROM 2),
        ''::BYTEA ORDER BY turn
    )
FROM game_actions
WHERE type < 4
GROUP BY game_id;

DROP TABLE game_actions;

ALTER TABLE game_actions_new RENAME TO game_actions;
ALTER INDEX game_actions_new_pkey RENAME TO game_actions_pkey;
ALTER TABLE game_actions
    RENAME CONSTRAINT game_actions_new_game_id_fkey TO game_actions_game_id_fkey;
ALTER TABLE game_actions
    RENAME CONSTRAINT game_actions_new_game_id_not_null TO game_actions_game_id_not_null;
ALTER TABLE game_actions
    RENAME CONSTRAINT game_actions_new_actions_not_null TO game_actions_actions_not_null;

DELETE FROM action_types WHERE id IN (4, 5);
