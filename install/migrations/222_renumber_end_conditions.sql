-- Close the gaps that removed end conditions left in the stored numbers: 5 was a failed speedrun,
-- and 7 was the softlock of a Detrimental Characters game. Stop the server before this migration,
-- because a server that runs older code writes the old numbers. On 2026-12-02, production had about
-- 101,000 games and 75,000 game-over actions to change. The index of migration 221 finds the
-- actions. The new numbers would match the index, so drop it afterward.
UPDATE game_actions
SET value = CASE value WHEN 6 THEN 5 WHEN 8 THEN 6 WHEN 9 THEN 7 WHEN 10 THEN 8 END
WHERE type IN (4, 5) AND value IN (6, 8, 9, 10);
UPDATE games
SET end_condition = CASE end_condition WHEN 6 THEN 5 WHEN 8 THEN 6 WHEN 9 THEN 7 WHEN 10 THEN 8 END
WHERE end_condition IN (6, 8, 9, 10);
DROP INDEX game_actions_old_end_condition;
