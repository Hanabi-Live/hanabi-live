-- requires-stop
-- downtime-minutes: 0
-- Drop "users.num_games", which counted every game of a user. The server wrote it but did not read
-- it: the profile and history pages count the games of a user from "game_participants".
--
-- Stop the server before this migration (with /gracefulStop): the old server writes the column.

ALTER TABLE users DROP COLUMN num_games;
