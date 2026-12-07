-- Refuse numbers that no game can have: a player count outside "MIN_PLAYERS" to "MAX_PLAYERS" (in
-- "server/protocol/src/lib.rs"), a negative score or turn count, and a seat outside the game. The
-- server already writes only valid numbers. NOT VALID makes adding the checks fast; migration 271
-- checks the rows that exist. On 2026-12-06, production had no row that breaks them.

ALTER TABLE games
    ADD CONSTRAINT games_num_players_check CHECK (num_players BETWEEN 2 AND 5) NOT VALID,
    ADD CONSTRAINT games_score_check CHECK (score >= 0) NOT VALID,
    ADD CONSTRAINT games_num_turns_check CHECK (num_turns >= 0) NOT VALID,
    ADD CONSTRAINT games_ending_seat_range_check
        CHECK (ending_seat >= 0 AND ending_seat < num_players) NOT VALID;

ALTER TABLE game_participants
    ADD CONSTRAINT game_participants_seat_check CHECK (seat BETWEEN 0 AND 4) NOT VALID;
