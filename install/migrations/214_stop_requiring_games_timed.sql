-- A game is timed when it has a clock, so the server no longer writes the "timed" column. A later
-- migration drops it, once no running server writes it. A game still has both clock values or
-- neither; migration 215 checks that for the games that are already saved.
ALTER TABLE games
    ALTER COLUMN timed DROP NOT NULL,
    DROP CONSTRAINT games_time_base_check,
    DROP CONSTRAINT games_time_per_turn_check,
    ADD CONSTRAINT games_time_control_check
        CHECK ((time_base IS NULL) = (time_per_turn IS NULL)) NOT VALID;
