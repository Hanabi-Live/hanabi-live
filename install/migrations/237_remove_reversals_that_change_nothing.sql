-- A reversed suit plays like the normal suit with its ranks swapped end to end, when no rule tells
-- its ranks apart, such as Dark Brown. The server now refuses such a reversal. On 2026-12-03,
-- production had 2 variants with one.
--
-- Variant 2463 had no games, so it takes the recipe without the reversal of Null. The startup check
-- gives it its new name.
UPDATE variants
SET recipe = 'tomato-mahogany-carrot-emerald-olive-nu-pi.dark.rev-wh.dark.rev_syn', name = NULL
WHERE id = 2463
    AND recipe = 'tomato-mahogany-carrot-emerald-olive-nu.rev-pi.dark.rev-wh.dark.rev_syn'
    AND NOT EXISTS (SELECT FROM games WHERE variant_id = 2463);

-- Variant 2472 has 4 games, which play Dark Brown from 5 down to 1. Without the reversal, a seed
-- deals the same deck, but these plays would be misplays, so the games cannot be read. It is
-- deleted with its games and statistics. A live table that uses it stops this migration.
DO $$
BEGIN
    IF EXISTS (
        SELECT FROM live_tables WHERE payload ~ '"variantId":2472[,}]'
    ) OR EXISTS (
        SELECT FROM live_table_parts WHERE value ~ '"variantId":2472[,}]'
    ) THEN
        RAISE EXCEPTION 'A live table uses variant 2472, which this migration deletes.';
    END IF;
END $$;

CREATE TEMPORARY TABLE deleted_variants (id SMALLINT PRIMARY KEY);
INSERT INTO deleted_variants (id)
SELECT id FROM variants
WHERE id = 2472 AND recipe = 'y-tomato-mahogany.rev-pi-or-br.dark.rev';

-- Without these rows, deleting a game does not search for the next best score of its players.
DELETE FROM user_stats WHERE variant_id IN (SELECT id FROM deleted_variants);
DELETE FROM games WHERE variant_id IN (SELECT id FROM deleted_variants);
DELETE FROM seeds
WHERE num_games <= 0
    AND substring(seed FROM '^p[0-9]+v([0-9]+)s')::INTEGER IN (SELECT id FROM deleted_variants);
DELETE FROM variants WHERE id IN (SELECT id FROM deleted_variants);
