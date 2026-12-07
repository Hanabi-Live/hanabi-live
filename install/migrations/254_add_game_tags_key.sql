-- Give "game_tags" a primary key: a player tags a game with a tag once. It replaces the index on
-- the game and the player, which the key starts with.
--
-- On 2026-12-06, production had 7,706 tags and no duplicates. The old server never writes a
-- duplicate, so this can run while it runs.

ALTER TABLE game_tags ADD PRIMARY KEY (game_id, user_id, tag);
DROP INDEX game_tags_index_game_id_user_id;
