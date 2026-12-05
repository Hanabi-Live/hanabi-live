-- Remove the "reverseHands" setting, which the server no longer has. The server rejects stored
-- settings with a name that it does not know, so this runs before the new server starts. The old
-- server reads a missing setting as its default, so it can run after this.
--
-- On 2026-12-04, 281 users had this setting stored.
UPDATE users SET settings = settings - 'reverseHands' WHERE settings ? 'reverseHands';
