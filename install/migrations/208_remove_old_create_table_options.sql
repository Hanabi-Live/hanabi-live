-- The Speedrun and Detrimental Characters options were removed. Settings that older servers stored
-- still have them in the table that the "Create Game" form starts from, so the server does not
-- accept that table and the form starts from the default one. Remove them, so that the rest of the
-- table loads. On production, about 14,000 users have them.
UPDATE users SET settings = settings
    #- '{createTable,options,speedrun}'
    #- '{createTable,options,detrimentalCharacters}'
WHERE settings->'createTable'->'options' ?| ARRAY['speedrun', 'detrimentalCharacters'];
