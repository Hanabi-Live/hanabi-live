-- requires-stop
-- downtime-minutes: 1
-- Store the seat of the player who ended a game in "games.ending_seat", next to
-- "games.end_condition". The game over rows of "game_actions" then hold nothing that "games" does
-- not, and the server no longer writes them.
--
-- On 2026-12-07, a copy of production had 775,267 game over rows, one in each game that ended by a
-- timeout, an idle timeout, or a termination, and none in other games. Each one was the last action
-- of its game, and its value was the game's end condition. 702,577 of them named a seat. On a
-- laptop, this migration took 23 seconds on that copy.
--
-- Stop the server before this migration (with /gracefulStop): the old server reads the end of a
-- game from the game over row, which a later migration removes.

ALTER TABLE games
    ADD COLUMN ending_seat SMALLINT NULL,
    ADD CONSTRAINT games_ending_seat_check
        CHECK (ending_seat IS NULL OR end_condition IN (3, 4, 5, 6)) NOT VALID;

UPDATE games g
SET ending_seat = a.target
FROM game_actions a
WHERE a.game_id = g.id AND a.type IN (4, 5) AND a.target IS NOT NULL;

ALTER TABLE games VALIDATE CONSTRAINT games_ending_seat_check;
