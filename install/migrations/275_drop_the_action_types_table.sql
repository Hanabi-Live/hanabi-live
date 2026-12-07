-- "action_types" named the first byte of each action in "game_actions.actions". No column refers
-- to it, so it was documentation. The comment on "game_actions.actions" lists the types instead.
-- Dropping a small table that the server does not read changes only metadata.
DROP TABLE action_types;
