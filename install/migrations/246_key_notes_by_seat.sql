-- requires-stop
-- Key each note by its game and seat, and each participant by its game and seat. Before, a note
-- named its participant by "game_participants.id", which existed only for the notes. A new table
-- of notes is written in one pass, because changing the key of 29 million rows in place would
-- rewrite each row more than once.
--
-- On 2026-12-06, production had 28,991,853 notes (2.4 GB) and 5,097,365 participants. No game had
-- two participants in one seat. On a laptop, this migration took 62 seconds with 30.6 million notes.
--
-- Stop the server before this migration (with /gracefulStop): the old server writes notes by
-- participant ID.

ALTER TABLE game_participant_notes RENAME TO game_participant_notes_by_participant;

/*
 * The constraints come after the old table is gone, so that they get the names that a new
 * installation gives them.
 */
CREATE TABLE game_participant_notes (
    game_id     INTEGER,
    seat        SMALLINT,
    card_order  SMALLINT, /* "order" is a reserved word in PostgreSQL. */
    note        TEXT
);

INSERT INTO game_participant_notes (game_id, seat, card_order, note)
SELECT p.game_id, p.seat, n.card_order, n.note
FROM game_participant_notes_by_participant n
JOIN game_participants p ON p.id = n.game_participant_id
ORDER BY p.game_id, p.seat, n.card_order;

DROP TABLE game_participant_notes_by_participant;

ALTER TABLE game_participants
    DROP COLUMN id,
    ADD PRIMARY KEY (game_id, seat);

ALTER TABLE game_participant_notes
    ADD PRIMARY KEY (game_id, seat, card_order),
    ALTER COLUMN note SET NOT NULL,
    ADD FOREIGN KEY (game_id, seat) REFERENCES game_participants (game_id, seat) ON DELETE CASCADE;
