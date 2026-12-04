-- requires-stop
-- Give Extremely Ambiguous (6 Suits) Ocean EA in place of Sky EA. Sky EA shows the name "Sky", which
-- the deck's Sky suit also shows, so players saw two suits named Sky. The most canonical recipe of
-- a game now never repeats a suit's name (see "recipe_order" in server/engine/src/equivalence.rs).
--
-- On 2026-12-04, variant 288 was the only production variant with two suits that show the same
-- name. Ocean EA plays like Sky EA, and it stays at the same index, so each seed deals the same deck
-- and the games stay the same.
--
-- Stop the server before this migration (with /gracefulStop): the old server would create a new
-- variant for the old recipe.
UPDATE variants SET recipe = 'berry-navy-sky-iceea-aquaea-oceanea'
WHERE id = 288 AND recipe = 'berry-navy-sky-iceea-aquaea-skyea';
