-- Games have at most 5 players. Settings that older servers stored can still start the "Create
-- Game" form with room for 6, so the server does not accept that table and the form starts from the
-- default one. Give those tables room for 5. On production, 1,065 users have them.
UPDATE users SET settings = jsonb_set(settings, '{createTable,maxPlayers}', '5')
WHERE settings->'createTable'->'maxPlayers' = '6'::jsonb;
