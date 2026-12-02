-- Check that each saved game has both clock values or neither. This scans the games table, but it
-- does not block reads and writes.
ALTER TABLE games VALIDATE CONSTRAINT games_time_control_check;
