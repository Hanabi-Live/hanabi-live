-- A user cannot friend, link, or block themselves. The server already refuses it, and these checks
-- also refuse it in the database.
--
-- On 2026-12-06, production had no such rows, with 15,330 friends, 101 links, and 15 blocks.

ALTER TABLE user_friends
    ADD CONSTRAINT user_friends_other_check CHECK (user_id <> friend_id);

ALTER TABLE user_linkages
    ADD CONSTRAINT user_linkages_other_check CHECK (user_id <> linked_id);

ALTER TABLE user_blocks
    ADD CONSTRAINT user_blocks_other_check CHECK (user_id <> blocked_id);
