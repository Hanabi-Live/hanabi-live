-- Close the gaps that removed end conditions left in the stored numbers (5 was a failed speedrun,
-- and 7 was the softlock of a Detrimental Characters game), and put related end conditions next to
-- each other. Idle timeout moves from 6 to 4, next to timeout. Termination by a player moves from 4
-- to 5, and termination by vote moves from 10 to 6. All-or-nothing fail and softlock move from 8
-- and 9 to 7 and 8.
-- Stop the server before this migration, because a server that runs older code writes the old
-- numbers. On 2026-12-02, production had about 790,000 games and 764,000 game-over actions to
-- change. The index of migration 221 finds the actions. Drop it afterward.
UPDATE game_actions
SET value = CASE value WHEN 6 THEN 4 WHEN 4 THEN 5 WHEN 10 THEN 6 WHEN 8 THEN 7 WHEN 9 THEN 8 END
WHERE type IN (4, 5) AND value IN (4, 6, 8, 9, 10);
UPDATE games
SET end_condition = CASE end_condition
    WHEN 6 THEN 4 WHEN 4 THEN 5 WHEN 10 THEN 6 WHEN 8 THEN 7 WHEN 9 THEN 8 END
WHERE end_condition IN (4, 6, 8, 9, 10);
DROP INDEX game_actions_game_over;
