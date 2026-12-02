-- 82 timed games from 2018 and 2019 have a clock of 0 seconds, which games can no longer have.
-- Delete them, so that every clock has at least 1 second. Deleting a game deletes its participants,
-- actions, notes, and tags, and its triggers take it out of the players' game counts, best scores,
-- and its seed's count.
DELETE FROM games WHERE time_base = 0 OR time_per_turn = 0;
