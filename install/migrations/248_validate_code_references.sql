-- Check the foreign keys that migration 247 added. Validation scans "games" and "game_actions"
-- but does not block reads or writes.
--
-- On 2026-12-06, every end condition in production was from 1 to 8, and every action type was from
-- 0 to 5.

ALTER TABLE games VALIDATE CONSTRAINT games_end_condition_fkey;

ALTER TABLE game_actions VALIDATE CONSTRAINT game_actions_type_fkey;
