-- Store the live table that hosted each game in "games.table_id". The chat of a game is then the
-- rows of "chat_log" with that "table_id" between the game's start and finish. A table can host
-- more than one game, so the column is not unique. Earlier games have NULL, because no row records
-- their table. A nullable column without a default changes only metadata.
ALTER TABLE games ADD COLUMN table_id INTEGER NULL;
