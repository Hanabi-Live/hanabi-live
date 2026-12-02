-- The recipes of 10 variants list their suits out of the canonical order (Ambiguous Mix, Candy Corn
-- Mix, Holiday Mix, Valentine Mix (6 Suits), RGB Mix, and White Reversed & Rainbow). Their suits
-- move to that order, which deals other decks from the same seeds, so their games are deleted. This
-- migration and the next two each delete about a third of them, so that none holds the locks on the
-- players' rows for long. Deleting a game takes it out of its players' statistics. On 2026-12-02,
-- production had 7,461 such games, played by 1,216 people.
DELETE FROM games
WHERE variant_id IN (20, 2016, 2017, 2018, 2019, 2070, 2071, 2127, 2128, 2129) AND id < 901128;
