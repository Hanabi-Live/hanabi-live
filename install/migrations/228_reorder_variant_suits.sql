-- Write the suits of the 10 variants whose games migrations 225 to 227 deleted in the canonical
-- order, as "variants.json" now has them. A variant keeps its ID and name. Games that finished since
-- migration 227 are deleted too, because the running server dealt them in the old order.
DELETE FROM games
WHERE variant_id IN (20, 2016, 2017, 2018, 2019, 2070, 2071, 2127, 2128, 2129);
UPDATE variants SET recipe = new.recipe
FROM (VALUES
    (20, 'tomato-mahogany-navy-sky-bk-wh'),
    (2016, 'r-y-tangerine-wh-br'),
    (2017, 'r-y-tangerine-wh-br-brra.dark'),
    (2018, 'g-navy-sky-wh-pi.dark'),
    (2019, 'r-g-navy-sky-wh-whpi'),
    (2070, 'r-pi-wh-nu-whpi-brra.dark'),
    (2071, 'r-g-b-gold-violet-cyan'),
    (2127, 'r-y-g-b-ra-wh.rev'),
    (2128, 'r-g-b-ra-wh.rev'),
    (2129, 'r-b-ra-wh.rev')
) AS new(id, recipe)
WHERE variants.id = new.id;
