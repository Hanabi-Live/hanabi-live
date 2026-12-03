-- With one type of clue, Cow and Pig plays the same game as Duck, and the server now keeps Duck.
-- On 2026-12-03, production had these 5 variants with Cow and Pig and one type of clue. Each takes
-- the recipe with Duck. Its suits and clue colors keep their indices, so its games stay the same.
-- The startup check gives them their new names.
UPDATE variants SET recipe = renamed.recipe, name = NULL
FROM (VALUES
    (2460, 'r_cm_cowpig', 'r_cm_duck'),
    (2461, 'r-y-g-b-p_cm_cowpig', 'r-y-g-b-p_cm_duck'),
    (2462, 'r-y-g-b-p_nm_cowpig', 'r-y-g-b-p_nm_duck'),
    (2467, 'r-y-g-b-p_cowpig_syn', 'r-y-g-b-p_duck_syn'),
    (2482, 'r-y_cowpig_syn', 'r-y_duck_syn')
) AS renamed (id, old_recipe, recipe)
WHERE variants.id = renamed.id AND variants.recipe = renamed.old_recipe;
