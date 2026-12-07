-- requires-stop
-- downtime-minutes: 1
-- Store the notes of a seat in one row of "game_participant_notes", as a JSON object from card
-- order to note, not in one row for each note. The server reads and writes all the notes of a game
-- at once.
--
-- On 2026-12-07, a copy of production had 29,019,545 note rows (2.2 GB with the index) in
-- 2,789,193 seats. On a laptop, this migration took 44 seconds on that copy, and the new table took
-- 898 MB. It needs free disk space for both tables until it ends.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes a row for each
-- note.

/*
 * The table is built with a temporary name, so that its constraints get their final names when it
 * takes the name of the old table.
 */
CREATE TABLE game_participant_notes_new (
    game_id  INTEGER   NOT NULL,
    seat     SMALLINT  NOT NULL,
    notes    JSONB     NOT NULL,
    FOREIGN KEY (game_id, seat) REFERENCES game_participants (game_id, seat) ON DELETE CASCADE,
    PRIMARY KEY (game_id, seat),
    CONSTRAINT game_participant_notes_notes_check CHECK (jsonb_typeof(notes) = 'object')
);

INSERT INTO game_participant_notes_new (game_id, seat, notes)
SELECT game_id, seat, jsonb_object_agg(card_order::TEXT, note)
FROM game_participant_notes
GROUP BY game_id, seat;

DROP TABLE game_participant_notes;

ALTER TABLE game_participant_notes_new RENAME TO game_participant_notes;
ALTER INDEX game_participant_notes_new_pkey RENAME TO game_participant_notes_pkey;
ALTER TABLE game_participant_notes
    RENAME CONSTRAINT game_participant_notes_new_game_id_seat_fkey
    TO game_participant_notes_game_id_seat_fkey;
ALTER TABLE game_participant_notes
    RENAME CONSTRAINT game_participant_notes_new_game_id_not_null
    TO game_participant_notes_game_id_not_null;
ALTER TABLE game_participant_notes
    RENAME CONSTRAINT game_participant_notes_new_seat_not_null
    TO game_participant_notes_seat_not_null;
ALTER TABLE game_participant_notes
    RENAME CONSTRAINT game_participant_notes_new_notes_not_null
    TO game_participant_notes_notes_not_null;
