-- Detrimental Characters were removed, and the server can no longer replay their games. Delete
-- those games. Deleting a game deletes its participants, actions, notes, and tags, and its
-- triggers take it out of the players' game counts, best scores, and its seed's count.
DELETE FROM games WHERE detrimental_characters;
