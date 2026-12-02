-- A game is timed when it has a clock, and no running server writes the "timed" column. Dropping a
-- column only changes the catalog, so the lock on "games" is brief.
ALTER TABLE games DROP COLUMN timed;
