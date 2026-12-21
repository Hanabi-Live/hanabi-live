-- A new database no longer has a lobby chat message that says that it was initialized. Nothing
-- read it.
DELETE FROM lobby_chat
WHERE user_id IS NULL
    AND source = (SELECT id FROM chat_sources WHERE name = 'discord')
    AND discord_name = 'Hanab Live'
    AND discord_message_id IS NULL
    AND message = 'The Hanab Live database has been successfully initialized.';
