//! Finds the variants that play the same game, such as two decks whose suits differ only in their
//! colors. Each game should have one variant, so that its players share their scores and history.

use crate::catalog::{
    Suit, Variant, build_variant, canonical_recipe, catalog_colors, catalog_suits,
    find_variant_that_plays_like, is_card_touched, num_copies_of_card, suit_order, suits_by_id,
    variant_from_recipe,
};
use crate::{ClueType, int};
use anyhow::Result;
use hanabi_protocol::{Recipe, RecipeSuit, SuitFlag};
use std::collections::{HashSet, VecDeque};
use std::sync::OnceLock;

/// What a variant's rules do in a game, without the names or the order of its suits and colors.
/// Two variants with the same key play the same game. For example, Cobalt and Indigo each share one
/// color with Blue and have one color of their own, so "r-y-g-b-cobalt" and "r-y-g-b-indigo" have
/// the same key. The key keeps the clues and the cards that each one touches, so a rule that
/// touches cards by the order of the colors, such as Prism, still counts.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct GameKey {
    rules: Rules,
    /// Each suit's own rules, in an order that the key chooses.
    suits: Vec<SuitRules>,
    /// The cards of each suit that each color clue touches, by suit in the order of `suits`. The
    /// clues are sorted, since a color's name does not change the game.
    color_clues: Vec<Vec<Vec<bool>>>,
}

/// The rules that do not depend on a suit or a color.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Rules {
    ranks: Vec<i32>,
    clue_ranks: Vec<i32>,
    clue_starved: bool,
    color_clues_touch_nothing: bool,
    rank_clues_touch_nothing: bool,
    alternating_clues: bool,
    cow_and_pig: bool,
    duck: bool,
    up_or_down: bool,
    throw_it_in_a_hole: bool,
    sudoku: bool,
}

/// The rules of one suit, apart from its color clues.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
struct SuitRules {
    /// The copies of each rank.
    copies: Vec<usize>,
    reversed: bool,
    /// Whether each rank is inverted.
    inverted: Vec<bool>,
    /// The ranks that each rank clue touches.
    rank_clues: Vec<Vec<bool>>,
}

/// The rules of one suit with its color clues, which do not depend on the names of the colors.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Signature {
    rules: SuitRules,
    /// The ranks that each color clue touches, sorted.
    color_clues: Vec<Vec<bool>>,
}

pub fn game_key(v: &Variant) -> GameKey {
    let touches = |clue_type, value, suit_index| -> Vec<bool> {
        v.ranks
            .iter()
            .map(|&rank| is_card_touched(v, clue_type, value, suit_index, rank))
            .collect()
    };
    // The ranks of each suit that each color clue touches, by suit and then by color.
    let color_touches: Vec<Vec<Vec<bool>>> = (0..v.suits.len())
        .map(|suit| {
            (0..v.clue_colors.len())
                .map(|color| touches(ClueType::Color, int(color), suit))
                .collect()
        })
        .collect();
    let mut suits: Vec<(Signature, usize)> = v
        .suits
        .iter()
        .enumerate()
        .map(|(index, suit)| {
            let mut color_clues = color_touches[index].clone();
            color_clues.sort();
            let rules = SuitRules {
                copies: v
                    .ranks
                    .iter()
                    .map(|&rank| num_copies_of_card(v, suit, rank))
                    .collect(),
                reversed: suit.reversed,
                inverted: v
                    .ranks
                    .iter()
                    .map(|&rank| v.is_inverted(index, rank))
                    .collect(),
                rank_clues: v
                    .clue_ranks
                    .iter()
                    .map(|&value| touches(ClueType::Rank, value, index))
                    .collect(),
            };
            (Signature { rules, color_clues }, index)
        })
        .collect();
    // A change of names keeps each suit's signature, so it can only swap suits of the same
    // signature. The key tries each such order and keeps the smallest color clues.
    suits.sort_by(|a, b| a.0.cmp(&b.0));
    let mut groups: Vec<Vec<usize>> = Vec::new();
    for (position, (signature, _)) in suits.iter().enumerate() {
        match groups.last_mut() {
            Some(group) if suits[group[0]].0 == *signature => group.push(position),
            _ => groups.push(vec![position]),
        }
    }
    let mut order: Vec<usize> = suits.iter().map(|&(_, index)| index).collect();
    let mut best: Option<Vec<Vec<Vec<bool>>>> = None;
    for_each_order(&mut order, &groups, 0, &mut |order| {
        let mut columns: Vec<Vec<Vec<bool>>> = (0..v.clue_colors.len())
            .map(|color| {
                order
                    .iter()
                    .map(|&suit| color_touches[suit][color].clone())
                    .collect()
            })
            .collect();
        columns.sort();
        if best.as_ref().is_none_or(|best| columns < *best) {
            best = Some(columns);
        }
    });
    GameKey {
        rules: Rules {
            ranks: v.ranks.clone(),
            clue_ranks: v.clue_ranks.clone(),
            clue_starved: v.clue_starved,
            color_clues_touch_nothing: v.color_clues_touch_nothing,
            rank_clues_touch_nothing: v.rank_clues_touch_nothing,
            alternating_clues: v.alternating_clues,
            cow_and_pig: v.cow_and_pig,
            duck: v.duck,
            up_or_down: v.up_or_down,
            throw_it_in_a_hole: v.throw_it_in_a_hole,
            sudoku: v.sudoku,
        },
        suits: suits
            .into_iter()
            .map(|(signature, _)| signature.rules)
            .collect(),
        color_clues: best.unwrap_or_default(),
    }
}

/// The most canonical recipe that plays the same game as `variant` (see `recipe_order`). For
/// example, "r-y-g-b-cobalt" becomes "r-y-g-b-cardinal", "r-tomato-wh" becomes
/// "tomato-mahogany-wh", and "berry-navy-sky" becomes "tomato-mahogany-carrot".
///
/// It searches the recipes that play the same game and that two kinds of changes reach from
/// `variant`, and from the added variant that plays the same game. One changes a clue color for
/// another in every suit that has it, so that "r-g-b.rev" reaches "r-y-b.rev" and then "r-y-g.rev".
/// The other changes a suit for another of the same kind and clue colors (see `kind`), such as Red
/// for Tomato.
pub fn most_canonical_recipe(variant: &Variant) -> Result<String> {
    let key = game_key(variant);
    let mut best = recipe_order(&variant.recipe)?;
    let mut seen = HashSet::from([best.5.clone()]);
    let mut queue = VecDeque::from([best.5.clone()]);
    if let Some(added) = find_variant_that_plays_like(variant)? {
        best = best.min(recipe_order(&added.recipe)?);
        if seen.insert(added.recipe.clone()) {
            queue.push_back(added.recipe.clone());
        }
    }
    while let Some(text) = queue.pop_front() {
        let recipe: Recipe = text.parse()?;
        for other in suit_changes(&recipe).chain(color_changes(&recipe)) {
            let Ok(order) = recipe_order(&other.to_string()) else {
                continue;
            };
            if !seen.insert(order.5.clone())
                || build_variant(&order.5, 0, &order.5)
                    .map(|other| game_key(&other))
                    .ok()
                    != Some(key.clone())
            {
                continue;
            }
            if order < best && variant_from_recipe(&order.5, 0, &order.5).is_ok() {
                best = order.clone();
            }
            queue.push_back(order.5);
        }
    }
    Ok(best.5)
}

/// How canonical a recipe is, where less is more canonical. See `recipe_order`.
pub(crate) type RecipeOrder = (
    usize,
    usize,
    usize,
    Vec<usize>,
    Vec<(u8, usize, bool, bool)>,
    String,
);

/// How canonical a recipe is, where less is more canonical. First comes the number of suits with
/// the `inv` flag, so that a suit of the catalog comes before a flag that plays the same: "or"
/// (Orange) comes before "p.inv" (Purple Inverted). Then comes the number of normal suits
/// that have the one color of a suit that shares colors, since a color of several suits makes them
/// all ambiguous: "tomato-mahogany-wh" comes before "r-tomato-wh". Then comes the number of suits
/// that a Matryoshka suit could take the place of, in a recipe with a Matryoshka suit (see
/// `matryoshka_stand_ins`). Then come the clue colors of its suits, in the order of `colors.json`:
/// "peach-gold-magenta-lime-jade-cyan" (red, yellow, green, and blue) comes before
/// "tangerine-violet-maroon-jade-tan-cobalt" (red, yellow, blue, and black). Then comes the
/// canonical order of its suits (see `suit_order`, with a suit before its inverted version, and
/// before its reversed version), and last its text.
pub(crate) fn recipe_order(recipe: &str) -> Result<RecipeOrder> {
    let canonical = canonical_recipe(recipe)?;
    let parsed: Recipe = canonical.parse()?;
    let mut suits = Vec::with_capacity(parsed.suits.len());
    let mut normal = Vec::new();
    let mut shared = Vec::new();
    let mut colors = Vec::new();
    for suit in &parsed.suits {
        let (group, position) = suit_order(suit)?;
        suits.push((
            group,
            position,
            suit.flags.contains(&SuitFlag::Inverted),
            suit.flags.contains(&SuitFlag::Reversed),
        ));
        let entry = &catalog_suits()[position];
        if group == 0 {
            normal.push(entry.name.as_str());
            colors.push(entry.name.as_str());
        } else if let Some(listed) = entry.clue_colors.as_deref() {
            colors.extend(listed.iter().map(String::as_str));
            if let (false, [color]) = (suit.flags.contains(&SuitFlag::Dark), listed) {
                shared.push(color.as_str());
            }
        }
    }
    let twins = normal.iter().filter(|name| shared.contains(name)).count();
    let mut colors: Vec<usize> = colors
        .into_iter()
        .filter_map(|name| catalog_colors().iter().position(|color| color.name == name))
        .collect();
    colors.sort_unstable();
    colors.dedup();
    let inverted = parsed
        .suits
        .iter()
        .filter(|suit| suit.flags.contains(&SuitFlag::Inverted))
        .count();
    Ok((
        inverted,
        twins,
        matryoshka_stand_ins(&parsed),
        colors,
        suits,
        canonical,
    ))
}

/// The Matryoshka suits, each with one more clue color than the one before it.
const MATRYOSHKA_SUIT_IDS: [&str; 6] = ["ruby", "yam", "geas", "beatnik", "plum", "taupe"];

/// In a recipe with a Matryoshka suit, the number of its other suits that play like a Matryoshka
/// suit that it does not have. Thus "ruby-yam-geas" comes before "r-peach-geas", which plays the
/// same.
fn matryoshka_stand_ins(recipe: &Recipe) -> usize {
    let is_matryoshka = |suit: &RecipeSuit| {
        !suit.flags.contains(&SuitFlag::Dark) && MATRYOSHKA_SUIT_IDS.contains(&suit.id.as_str())
    };
    if !recipe.suits.iter().any(is_matryoshka) {
        return 0;
    }
    let missing: Vec<&Suit> = MATRYOSHKA_SUIT_IDS
        .iter()
        .filter(|id| !recipe.suits.iter().any(|suit| suit.id == **id))
        .filter_map(|id| recipe_suits().iter().find(|(other, _)| other == id))
        .map(|(_, suit)| suit)
        .collect();
    recipe
        .suits
        .iter()
        .filter(|suit| !is_matryoshka(suit) && !suit.flags.contains(&SuitFlag::Dark))
        .filter_map(recipe_suit)
        .filter(|version| {
            missing.iter().any(|matryoshka| {
                kind(matryoshka) == kind(&version.suit)
                    && same_colors(&matryoshka.clue_colors, &version.suit.clue_colors)
            })
        })
        .count()
}

/// The suits that a recipe can use, each with its ID in `suits.json`, such as `ra.dark`.
fn recipe_suits() -> &'static [(String, Suit)] {
    static SUITS: OnceLock<Vec<(String, Suit)>> = OnceLock::new();
    SUITS.get_or_init(|| {
        suits_by_id()
            .into_iter()
            .filter(|(id, _)| id != hanabi_protocol::UNKNOWN_SUIT_ID)
            .collect()
    })
}

/// What a suit does apart from its name, its clue colors, and whether it is reversed. Red and
/// Tomato are of the same kind, and Rainbow is of another.
fn kind(suit: &Suit) -> Suit {
    Suit {
        name: String::new(),
        clue_colors: Vec::new(),
        reversed: false,
        ..suit.clone()
    }
}

/// A suit of `suits.json` as a recipe can use it: its ID, such as `ra.dark`, whether the recipe
/// gives it the `inv` flag, and its rules with that flag.
struct SuitVersion {
    id: &'static str,
    inverted_flag: bool,
    suit: Suit,
}

/// Each suit that a recipe can use, and its inverted version, unless the suit is inverted already.
fn suit_versions() -> impl Iterator<Item = SuitVersion> {
    recipe_suits().iter().flat_map(|(id, suit)| {
        let inverted = (!suit.inverted).then(|| SuitVersion {
            id,
            inverted_flag: true,
            suit: Suit {
                inverted: true,
                ..suit.clone()
            },
        });
        std::iter::once(SuitVersion {
            id,
            inverted_flag: false,
            suit: suit.clone(),
        })
        .chain(inverted)
    })
}

/// The version of a recipe's suit (see `SuitVersion`).
fn recipe_suit(suit: &RecipeSuit) -> Option<SuitVersion> {
    let dark = suit.flags.contains(&SuitFlag::Dark);
    let inverted_flag = suit.flags.contains(&SuitFlag::Inverted);
    let (id, catalog_suit) = recipe_suits().iter().find(|(id, _)| {
        match id.split_once(hanabi_protocol::RECIPE_SUIT_FLAG_SEPARATOR) {
            Some((light, _)) => dark && light == suit.id,
            None => !dark && *id == suit.id,
        }
    })?;
    Some(SuitVersion {
        id,
        inverted_flag,
        suit: Suit {
            inverted: catalog_suit.inverted || inverted_flag,
            ..catalog_suit.clone()
        },
    })
}

/// A recipe suit for a version of a suit of `suits.json`, with the flags of `like`, apart from
/// whether it is inverted or reversed.
fn with_version(like: &RecipeSuit, version: &SuitVersion, reversed: bool) -> RecipeSuit {
    let light = version
        .id
        .split_once(hanabi_protocol::RECIPE_SUIT_FLAG_SEPARATOR)
        .map_or(version.id, |(light, _)| light);
    let mut flags: Vec<SuitFlag> = like
        .flags
        .iter()
        .copied()
        .filter(|flag| *flag == SuitFlag::Dark)
        .collect();
    if version.inverted_flag {
        flags.push(SuitFlag::Inverted);
    }
    if reversed {
        flags.push(SuitFlag::Reversed);
    }
    RecipeSuit {
        id: light.to_owned(),
        flags,
    }
}

/// Whether two lists of clue colors have the same colors.
fn same_colors(a: &[String], b: &[String]) -> bool {
    let sorted = |colors: &[String]| {
        let mut colors = colors.to_vec();
        colors.sort();
        colors
    };
    sorted(a) == sorted(b)
}

/// The recipes that change one suit of `recipe` for another of the same kind and clue colors.
fn suit_changes(recipe: &Recipe) -> impl Iterator<Item = Recipe> + '_ {
    recipe
        .suits
        .iter()
        .enumerate()
        .flat_map(move |(index, suit)| {
            let current = recipe_suit(suit);
            suit_versions()
                .filter(move |other| {
                    current.as_ref().is_some_and(|current| {
                        kind(&current.suit) == kind(&other.suit)
                            && same_colors(&current.suit.clue_colors, &other.suit.clue_colors)
                    })
                })
                .map(move |other| {
                    let mut changed = recipe.clone();
                    changed.suits[index] =
                        with_version(suit, &other, suit.flags.contains(&SuitFlag::Reversed));
                    changed
                })
        })
}

/// The recipes that change one clue color of `recipe` for another in every suit that has it, such
/// as Berry, Navy, and Sky for Tomato, Mahogany, and Carrot.
fn color_changes(recipe: &Recipe) -> impl Iterator<Item = Recipe> + '_ {
    let suits: Vec<Option<SuitVersion>> = recipe.suits.iter().map(recipe_suit).collect();
    let mut colors: Vec<String> = suits
        .iter()
        .flatten()
        .flat_map(|version| version.suit.clue_colors.iter().cloned())
        .collect();
    colors.sort_unstable();
    colors.dedup();
    let pairs: Vec<(String, String)> = colors
        .iter()
        .flat_map(|from| {
            catalog_colors()
                .iter()
                .filter(|to| !colors.contains(&to.name))
                .map(|to| (from.clone(), to.name.clone()))
        })
        .collect();
    pairs.into_iter().filter_map(move |(from, to)| {
        let mut changed = recipe.clone();
        let mut used: Vec<&str> = Vec::new();
        for (index, suit) in suits.iter().enumerate() {
            let current = suit.as_ref()?;
            if !current.suit.clue_colors.contains(&from) {
                used.push(current.id);
                continue;
            }
            let mut wanted: Vec<&str> = current
                .suit
                .clue_colors
                .iter()
                .map(|color| {
                    if *color == from {
                        to.as_str()
                    } else {
                        color.as_str()
                    }
                })
                .collect();
            wanted.sort_unstable();
            let other = suit_versions().find(|other| {
                let mut colors: Vec<&str> =
                    other.suit.clue_colors.iter().map(String::as_str).collect();
                colors.sort_unstable();
                colors == wanted
                    && kind(&other.suit) == kind(&current.suit)
                    && other
                        .id
                        .contains(hanabi_protocol::RECIPE_SUIT_FLAG_SEPARATOR)
                        == recipe.suits[index].flags.contains(&SuitFlag::Dark)
                    && !used.contains(&other.id)
            })?;
            used.push(other.id);
            changed.suits[index] = with_version(
                &recipe.suits[index],
                &other,
                recipe.suits[index].flags.contains(&SuitFlag::Reversed),
            );
        }
        Some(changed)
    })
}

/// Calls `visit` with each order of the suits that keeps each one in its group of positions.
fn for_each_order(
    order: &mut [usize],
    groups: &[Vec<usize>],
    group: usize,
    visit: &mut impl FnMut(&[usize]),
) {
    let Some(positions) = groups.get(group) else {
        visit(order);
        return;
    };
    permute(order, positions, 0, groups, group, visit);
}

/// Tries each suit of a group at the group's position `next`, then the group's later positions.
fn permute(
    order: &mut [usize],
    positions: &[usize],
    next: usize,
    groups: &[Vec<usize>],
    group: usize,
    visit: &mut impl FnMut(&[usize]),
) {
    if next == positions.len() {
        for_each_order(order, groups, group + 1, visit);
        return;
    }
    for candidate in next..positions.len() {
        order.swap(positions[next], positions[candidate]);
        permute(order, positions, next + 1, groups, group, visit);
        order.swap(positions[next], positions[candidate]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(recipe: &str) -> GameKey {
        let variant = variant_from_recipe(recipe, 0, recipe)
            .unwrap_or_else(|error| panic!("{recipe} was rejected: {error}"));
        game_key(&variant)
    }

    #[test]
    fn finds_the_decks_that_play_the_same() {
        for group in [
            // Each shares one color with Blue or Red and has one color of its own.
            &["r-y-g-b-cobalt", "r-y-g-b-indigo", "r-y-g-b-maroon"][..],
            // Suits of the same colors, such as Tomato and Mahogany, differ only in their look.
            &["tomato-mahogany-wh", "r-tomato-wh", "carrot-ruby-wh"],
            // With one clue color, Rainbow plays like the other suits of that color.
            &["berry-navy-sky", "ra-navy-sky", "b-iceea-oceanea"],
            // Prism touches by the order of the colors, which a change of names keeps.
            &["r-y-g-b-pr", "r-y-g-p-pr"],
            &["r-y-g-b-p_syn", "r-y-g-b-t_syn"],
            // An inverted suit plays like Orange, unless clues tell the two apart.
            &["r-y-g-b-p.inv", "r-y-g-b-or"],
        ] {
            let first = key(group[0]);
            for recipe in &group[1..] {
                assert!(key(recipe) == first, "{recipe} differs from {}", group[0]);
            }
        }
    }

    #[test]
    fn finds_the_most_canonical_recipe_of_a_game() {
        for (recipe, canonical) in [
            // The first colors of the catalog, then its first suits.
            ("r-g-b.rev", "r-y-g.rev"),
            ("r-y-g-b-cobalt", "r-y-g-b-cardinal"),
            (
                "tangerine-violet-maroon-jade-tan-cobalt",
                "peach-gold-magenta-lime-jade-cyan",
            ),
            // A color of several suits makes them all ambiguous.
            ("r-tomato-wh", "tomato-mahogany-wh"),
            ("berry-navy-sky", "tomato-mahogany-carrot"),
            // Red has only four ambiguous suits.
            (
                "iceea-aquaea-oceanea-berry-navy-sky",
                "berry-navy-sky-iceea-aquaea-oceanea",
            ),
            // Rainbow does not take the place of a suit of the only color.
            ("ra-navy-sky", "tomato-mahogany-ra"),
            // Orange is the inverted suit with a color of its own.
            ("r-y-g-b-p.inv", "r-y-g-b-or"),
            ("r-y-g-b-p.inv.rev", "r-y-g-b-or.rev"),
            // Tomato's inverted version plays like Red's.
            ("r-tomato.inv-wh", "tomato-mahogany.inv-wh"),
        ] {
            let variant = variant_from_recipe(recipe, 0, recipe).unwrap();
            assert_eq!(
                most_canonical_recipe(&variant).unwrap(),
                canonical,
                "{recipe}"
            );
        }
    }

    #[test]
    fn tells_apart_the_decks_that_play_differently() {
        let recipes = [
            "r-y-g-b-p",
            "r-y-g-b-p.rev",
            "r-y-g-b-or",
            "r-y-g-b-cobalt",
            "r-y-g-b-magenta",
            "r-y-g-b-ra",
            "r-y-g-b-pr",
            "r-y-g-b-p_cowpig",
            "r-y-g-b-p_duck",
            "r-y-g-b-p_1de",
            "r-y-g-b-p_2de",
            "r-y-g-b-p_cb",
            "r-y-g-b-p_cm",
            "berry-navy-sky",
            "berry-navy-wh",
            "r-y-g-b-bk",
            "r-y-g-b-ra.dark",
            "r-y-g-b-ra.inv",
            "r-y-g-b-p.inv.rev",
        ];
        for (index, a) in recipes.iter().enumerate() {
            for b in &recipes[index + 1..] {
                assert!(key(a) != key(b), "{a} and {b} have the same key");
            }
        }
    }
}
