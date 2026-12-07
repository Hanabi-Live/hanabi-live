-- no-transaction
-- Drop "games_index_num_players" (34 MB). A game has 2 to 5 players, so the index cannot narrow a
-- search much, and the planner almost never uses it. On 2026-12-06, production had scanned it 809
-- times in its life. Dropping it concurrently does not block the server.
DROP INDEX CONCURRENTLY IF EXISTS games_index_num_players;
