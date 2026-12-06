-- requires-stop
-- Drop the triggers that kept the game counts and the best scores. The server now changes them
-- itself: "count_game" when it saves a game, and "delete_games" when it deletes one. A user who has
-- games can no longer be deleted with SQL, because the counts of the other players would not
-- change. Delete them with "scripts/localhost/delete-user.sh".
--
-- Stop the server before this migration (with /gracefulStop): the old server relies on the
-- triggers to count the games that it saves.

DROP TRIGGER delete_game_upon_participant_deletion ON game_participants;
DROP TRIGGER count_games_of_participant ON game_participants;
DROP TRIGGER uncount_game_upon_deletion ON games;
DROP FUNCTION delete_game_of_deleted_participant();
DROP FUNCTION count_game_of_participant();
DROP FUNCTION uncount_game();

ALTER TABLE game_participants
    DROP CONSTRAINT game_participants_user_id_fkey,
    ADD CONSTRAINT game_participants_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id);
