-- no-transaction
-- Index the game-over actions, so that migration 222 finds them without a scan of all of
-- `game_actions`. Building the index concurrently does not block the server, so apply this
-- migration while the server runs. If the build fails, it leaves an invalid index: drop it with
-- `DROP INDEX CONCURRENTLY game_actions_game_over`, then apply again.
CREATE INDEX CONCURRENTLY IF NOT EXISTS game_actions_game_over ON game_actions (game_id)
WHERE type IN (4, 5);
