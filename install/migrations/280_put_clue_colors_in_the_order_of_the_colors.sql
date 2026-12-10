-- requires-stop
-- downtime-minutes: 1
-- A variant now lists its clue colors in the order of colors.json, not in the order that they first
-- appear in its suits. A color clue stores the index of its color, so this rewrites the color
-- clues of the games of each variant whose order changed.
--
-- On 2026-12-10, production had 50 such variants, with 2,621 games. Each row below maps the old
-- index of a color (its position in the list) to its new index. A variant changes only if it still
-- has its recipe from then. The color clues of the live games of these variants change too.
--
-- Stop the server before this migration (with /gracefulStop): the old server stores the clues in
-- the old order.
CREATE TEMPORARY TABLE clue_color_maps (
    variant_id  INTEGER     PRIMARY KEY,
    recipe      TEXT        NOT NULL,
    new_index   SMALLINT[]  NOT NULL
);
INSERT INTO clue_color_maps (variant_id, recipe, new_index) VALUES
    (5, 'peach-cardinal-lime-cyan-indigo', '{0,1,4,2,3}'),
    (144, 'r-y-g-b-br-pi.dark', '{0,1,2,3,5,4}'),
    (145, 'r-y-g-br-pi.dark', '{0,1,2,4,3}'),
    (184, 'peach-tangerine-magenta-violet-lime-jungle', '{0,1,3,2}'),
    (1440, 'y-tomato-mahogany-wh-pi.dark', '{1,0,2}'),
    (2070, 'berry-navy-magenta-violet-pi-wh_deckplays', '{1,0,2}'),
    (2127, 'berry-navy-sky-gold-tan-indigo_emptyclues', '{3,0,2,1,5,4}'),
    (2192, 'r-y-g-b-or-pi.dark', '{0,1,2,3,5,4}'),
    (2193, 'r-y-g-or-pi.dark', '{0,1,2,4,3}'),
    (2196, 'r-y-g-b-or-br.dark', '{0,1,2,3,5,4}'),
    (2197, 'r-y-g-or-br.dark', '{0,1,2,4,3}'),
    (2497, 'bk-r.dark-y.dark_allornothing', '{2,0,1}'),
    (2511, 'g-lime-jungle-jade-geas', '{2,1,3,0}'),
    (2518, 'gold-cardinal-lime-cyan-indigo-cobalt', '{0,2,4,1,3,5}'),
    (2537, 'y-b-ruby-peach-tangerine-yam-magenta-violet', '{1,2,0}'),
    (2543, 'tomato-ruby-cobalt-taupe_1wh', '{0,3,6,1,2,4,5}'),
    (2653, 'y-tomato-mahogany-carrot-gold', '{1,0,2}'),
    (2661, 'peach-tangerine-magenta-violet-lime-jungle_allornothing', '{0,1,3,2}'),
    (2662, 'peach-tangerine-magenta-violet-lime-jungle_deckplays', '{0,1,3,2}'),
    (2664, 'peach-cardinal-lime-cyan-indigo_1or', '{0,1,4,2,3}'),
    (2665, 'peach-tangerine-magenta-violet-lime-jungle_emptyclues_deckplays', '{0,1,3,2}'),
    (2666, 'peach-tangerine-magenta-violet-lime-jungle_emptyclues_allornothing_deckplays', '{0,1,3,2}'),
    (2668, 'peach-tangerine-magenta-violet-lime-jungle_emptyclues', '{0,1,3,2}'),
    (2669, 'peach-tangerine-magenta-violet-lime-jungle_emptyclues_allornothing', '{0,1,3,2}'),
    (2677, 'r-emerald-olive-gold-lime-om_1abundant_5abundant', '{0,2,1}'),
    (3009, 'r-y-g-b-br-pi.dark_deckplays', '{0,1,2,3,5,4}'),
    (3010, 'r-y-g-b-br-pi.dark_emptyclues_deckplays', '{0,1,2,3,5,4}'),
    (3011, 'r-y-g-b-br-pi.dark_emptyclues_allornothing_deckplays', '{0,1,2,3,5,4}'),
    (3419, 'r-y-g-b-or-br.dark_allornothing', '{0,1,2,3,5,4}'),
    (5655, 'r-y-g-br-pi.dark_allornothing', '{0,1,2,4,3}'),
    (5865, 'r-y-g-or-pi.dark_emptyclues_deckplays', '{0,1,2,4,3}'),
    (6673, 'ruby-magenta-jade-plum_emptyclues', '{0,3,1,2,4}'),
    (6838, 'y-g-b-p-ruby-beatnik_emptyclues', '{1,2,3,4,0}'),
    (6839, 'y-g-b-p-t-tomato-mahogany-indigo_deckplays', '{1,2,3,4,5,0}'),
    (6840, 'y-g-tomato-ruby-beatnik-taupe_emptyclues', '{1,2,0,3,4,5}'),
    (6842, 'peach-tangerine-magenta-violet-lime-jungle_allornothing_extracard', '{0,1,3,2}'),
    (7344, 'r-y-g-br-pi.dark_emptyclues_deckplays_extracard', '{0,1,2,4,3}'),
    (7473, 'gold-magenta-lime-cyan-indigo-ra_5or_2crit_4crit_1abundant_3abundant_5abundant', '{0,2,3,1,4}'),
    (7475, 'r-y-bk-g.dark_1abundant_2abundant_3abundant_4abundant', '{0,1,3,2}'),
    (7476, 'r-y-g-bk-b.dark-ra.dark_1abundant_2abundant_3abundant_4abundant', '{0,1,2,4,3}'),
    (7477, 'r-y-g-bk-b.dark-p.dark_1abundant_2abundant_3abundant_4abundant', '{0,1,2,5,3,4}'),
    (7478, 'r-bk-y.dark-g.dark-b.dark-p.dark_1abundant_2abundant_3abundant_4abundant_5abundant', '{0,5,1,2,3,4}'),
    (7481, 'r-y-g-bk-b.dark_1abundant_2abundant_3abundant_4abundant', '{0,1,2,4,3}'),
    (7517, 'bk-wh.rev.inv-nu.inv-whpi-ra.dark-pi.dark.rev.inv-beatnik.dark.rev_1whpi_2om_3or_5brra_3crit_2abundant_4abundant_cb_allornothing_deckplays_hole_extracard', '{4,5,0,1,2,3}'),
    (7521, 'y-g-b-p-t-tomato-mahogany-or_emptyclues', '{1,2,3,4,5,0,6}'),
    (7528, 'r-maroon-tan-bk-ra-pi-whpi-or_1abundant_extracard', '{0,2,1,3,4}'),
    (7529, 'r-y-g-bk-b.dark-p.dark_1abundant_2abundant_3abundant_4abundant_5abundant', '{0,1,2,5,3,4}'),
    (7541, 'r.rev-y.inv-bk-ra-wh-or.rev-g.dark.rev-b.dark.inv_1abundant_2abundant_3abundant_4abundant_5abundant', '{0,1,4,5,2,3}'),
    (7543, 'y-g-b-p-t-tomato-mahogany-cardinal_emptyclues', '{1,2,3,4,5,0}'),
    (7573, 'peach-magenta-cardinal-lime-indigo.rev', '{0,1,3,4,2}')
;

DELETE FROM clue_color_maps
WHERE NOT EXISTS (
    SELECT FROM variants
    WHERE variants.id = clue_color_maps.variant_id AND variants.recipe = clue_color_maps.recipe
);

-- A live game stores each turn in a "step/N" part, and its variant in its "game/start" part. The
-- server writes a color clue as "clue":{"type":"color","color":N}.
UPDATE live_table_parts AS step
SET value = regexp_replace(
    step.value,
    '"clue":\{"type":"color","color":[0-9]+\}',
    '"clue":{"type":"color","color":'
        || clue_color_maps.new_index[
            substring(step.value FROM '"clue":\{"type":"color","color":([0-9]+)\}')::INTEGER + 1
        ]
        || '}'
)
FROM live_table_parts AS start, clue_color_maps
WHERE start.table_id = step.table_id
    AND start.part = 'game/start'
    AND start.value ~ ('"variantId":' || clue_color_maps.variant_id || '[,}]')
    AND step.part LIKE 'step/%'
    AND step.value ~ '"clue":\{"type":"color","color":[0-9]+\}';

-- Each action is 3 bytes: the type, the target, and the value. A color clue has the type 2, and its
-- value is the index of its color.
CREATE FUNCTION pg_temp.reorder_color_clues(actions BYTEA, new_index SMALLINT[]) RETURNS BYTEA
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    result BYTEA := actions;
BEGIN
    FOR position IN 0 .. octet_length(actions) / 3 - 1 LOOP
        IF get_byte(actions, position * 3) = 2 THEN
            result := set_byte(
                result,
                position * 3 + 2,
                new_index[get_byte(actions, position * 3 + 2) + 1]
            );
        END IF;
    END LOOP;
    RETURN result;
END $$;

UPDATE game_actions
SET actions = pg_temp.reorder_color_clues(game_actions.actions, clue_color_maps.new_index)
FROM games, clue_color_maps
WHERE games.id = game_actions.game_id AND clue_color_maps.variant_id = games.variant_id;
