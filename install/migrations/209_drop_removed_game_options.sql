-- Speedruns and Detrimental Characters were removed, and no running server uses their columns.
ALTER TABLE games DROP COLUMN speedrun, DROP COLUMN detrimental_characters;
