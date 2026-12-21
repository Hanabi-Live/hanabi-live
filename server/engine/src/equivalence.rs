//! Finds the variants that play the same game, such as two decks whose suits differ only in their
//! colors. Each game should have one variant, so that its players share their scores and history.

use crate::catalog::{
    Suit, Variant, build_variant, canonical_recipe, catalog_colors, catalog_suits,
    does_card_match_clue, find_variant_that_plays_like, is_card_touched, num_copies_of_card,
    suit_order, suits_by_id, variant_from_recipe,
};
use crate::{ClueType, int};
use anyhow::Result;
use hanabi_protocol::{Recipe, RecipeSuit, SuitFlag};
use std::collections::{HashMap, HashSet, VecDeque};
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
    /// The cards that each color clue touches (see `touched_cards`), with the suits in the order
    /// of `suits`. The clues are sorted, since a color's name does not change the game.
    color_clues: Vec<u128>,
}

/// The rules that do not depend on a suit or a color.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct Rules {
    ranks: Vec<i32>,
    clue_ranks: Vec<i32>,
    empty_clues: bool,
    clue_starved: bool,
    alternating_clues: bool,
    cow_and_pig: bool,
    duck: bool,
    color_clues_touch_nothing: bool,
    rank_clues_touch_nothing: bool,
    all_or_nothing: bool,
    deck_plays: bool,
    up_or_down: bool,
    throw_it_in_a_hole: bool,
    sudoku: bool,
    one_extra_card: bool,
    one_less_card: bool,
}

/// The rules of one suit, apart from its color clues.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
struct SuitRules {
    /// The copies of each rank.
    copies: Vec<usize>,
    reversed: bool,
    /// Whether each rank is inverted.
    inverted: Vec<bool>,
    /// The ranks that each rank clue touches (see `touched_ranks`).
    rank_clues: Vec<u16>,
}

/// The rules of one suit with its color clues, which do not depend on the names of the colors.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Signature {
    rules: SuitRules,
    /// The ranks that each color clue touches (see `touched_ranks`), sorted.
    color_clues: Vec<u16>,
}

/// The bits of `touched_ranks` for each rank. A variant has fewer ranks than this.
const RANK_BITS: usize = u16::BITS as usize;

/// The ranks of a suit that a clue touches, as bits, from the highest bit. Thus the numbers compare
/// like lists of booleans.
fn touched_ranks(touched: impl Iterator<Item = bool>) -> u16 {
    touched.enumerate().fold(0, |bits, (rank, touched)| {
        assert!(rank < RANK_BITS, "A suit has too many ranks");
        bits | u16::from(touched) << (RANK_BITS - 1 - rank)
    })
}

/// The cards that a color clue touches (see `touched_ranks`), with the suits in this order from the
/// highest bits. A variant has at most `MAX_SUITS` suits, so the bits fit.
fn touched_cards(suits: impl Iterator<Item = u16>) -> u128 {
    const _: () = assert!(hanabi_protocol::MAX_SUITS * RANK_BITS <= u128::BITS as usize);
    suits.fold(0, |bits, ranks| bits << RANK_BITS | u128::from(ranks))
}

pub fn game_key(v: &Variant) -> GameKey {
    // A clue touches the cards that it matches, unless the variant is blind to its type, which
    // `Rules` keeps. Without Empty Clues, a clue must match a card, so the key uses the matches.
    let touches = |clue_type, value, suit_index| -> u16 {
        touched_ranks(v.ranks.iter().map(|&rank| {
            if v.empty_clues {
                is_card_touched(v, clue_type, value, suit_index, rank)
            } else {
                does_card_match_clue(v, clue_type, value, suit_index, rank)
            }
        }))
    };
    // The ranks of each suit that each color clue touches, by suit and then by color.
    let color_touches: Vec<Vec<u16>> = (0..v.suits.len())
        .map(|suit| {
            (0..v.clue_colors.len())
                .map(|color| touches(ClueType::Color, int(color), suit))
                .collect()
        })
        .collect();
    let signatures: Vec<Signature> = v
        .suits
        .iter()
        .enumerate()
        .map(|(index, suit)| {
            let mut color_clues = color_touches[index].clone();
            color_clues.sort_unstable();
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
            Signature { rules, color_clues }
        })
        .collect();
    // A change of names keeps each suit's signature, so it can only swap suits of the same
    // signature. The suits come in the order of their classes (see `suit_classes`), and the key
    // tries each order of the suits of a class, and keeps the smallest color clues.
    let classes = suit_classes(&signatures, &color_touches);
    let mut order: Vec<usize> = (0..v.suits.len()).collect();
    order.sort_by_key(|&suit| classes[suit]);
    let mut groups: Vec<Vec<usize>> = Vec::new();
    for (position, &suit) in order.iter().enumerate() {
        match groups.last_mut() {
            Some(group) if classes[order[group[0]]] == classes[suit] => group.push(position),
            _ => groups.push(vec![position]),
        }
    }
    // Some suits of a class can change places with their colors and keep the game the same, so
    // their order does not matter. These are the suits that have their own colors: no other suit
    // has a color clue that touches a card of the suit. The key keeps one order of them.
    let has_own_colors = |suit: usize| {
        (0..v.clue_colors.len()).all(|color| {
            color_touches[suit][color] == 0
                || (0..v.suits.len()).all(|other| other == suit || color_touches[other][color] == 0)
        })
    };
    groups.retain(|group| {
        !group
            .iter()
            .all(|&position| has_own_colors(order[position]))
    });
    let mut best: Option<Vec<u128>> = None;
    let mut columns = vec![0; v.clue_colors.len()];
    for_each_order(&mut order, &groups, 0, &mut |order| {
        for (color, column) in columns.iter_mut().enumerate() {
            *column = touched_cards(order.iter().map(|&suit| color_touches[suit][color]));
        }
        columns.sort_unstable();
        if best.as_ref().is_none_or(|best| columns < *best) {
            best = Some(columns.clone());
        }
    });
    let mut suits: Vec<SuitRules> = Vec::with_capacity(order.len());
    for suit in order {
        suits.push(signatures[suit].rules.clone());
    }
    GameKey {
        rules: Rules {
            ranks: v.ranks.clone(),
            clue_ranks: v.clue_ranks.clone(),
            empty_clues: v.empty_clues,
            clue_starved: v.clue_starved,
            alternating_clues: v.alternating_clues,
            cow_and_pig: v.cow_and_pig,
            duck: v.duck,
            color_clues_touch_nothing: v.color_clues_touch_nothing,
            rank_clues_touch_nothing: v.rank_clues_touch_nothing,
            all_or_nothing: v.all_or_nothing,
            deck_plays: v.deck_plays,
            up_or_down: v.up_or_down,
            throw_it_in_a_hole: v.throw_it_in_a_hole,
            sudoku: v.sudoku,
            one_extra_card: v.one_extra_card,
            one_less_card: v.one_less_card,
        },
        suits,
        color_clues: best.unwrap_or_default(),
    }
}

/// A class for each suit, which a change of names keeps, so that the key needs to try only the
/// orders of the suits of a class. The classes come in the order of the suits' signatures. Then
/// they tell apart the suits by the colors that touch them, and those colors by the suits that
/// they touch, until no more suits are told apart. For example, in "r-y-g-tomato", Red and Tomato
/// share a color, so they are in another class than Yellow and Green.
fn suit_classes(signatures: &[Signature], color_touches: &[Vec<u16>]) -> Vec<usize> {
    /// Gives each value its place among the different values, so that the same values get the
    /// same number, and the order of the numbers is the order of the values.
    fn number<T: Ord>(values: &[T]) -> Vec<usize> {
        let mut sorted: Vec<&T> = values.iter().collect();
        sorted.sort_unstable();
        sorted.dedup();
        values
            .iter()
            .map(|value| sorted.partition_point(|other| *other < value))
            .collect()
    }
    let count = |classes: &[usize]| classes.iter().max().map_or(0, |max| max + 1);
    let num_colors = color_touches.first().map_or(0, Vec::len);
    let mut suits = number(signatures);
    let mut colors = vec![0; num_colors];
    loop {
        let color_values: Vec<(usize, Vec<(usize, u16)>)> = (0..num_colors)
            .map(|color| {
                let mut touched: Vec<(usize, u16)> = suits
                    .iter()
                    .zip(color_touches)
                    .map(|(&suit, touches)| (suit, touches[color]))
                    .collect();
                touched.sort_unstable();
                (colors[color], touched)
            })
            .collect();
        let new_colors = number(&color_values);
        let suit_values: Vec<(usize, Vec<(usize, u16)>)> = suits
            .iter()
            .zip(color_touches)
            .map(|(&suit, touches)| {
                let mut touching: Vec<(usize, u16)> = new_colors
                    .iter()
                    .copied()
                    .zip(touches.iter().copied())
                    .collect();
                touching.sort_unstable();
                (suit, touching)
            })
            .collect();
        let new_suits = number(&suit_values);
        let done = count(&new_suits) == count(&suits) && count(&new_colors) == count(&colors);
        suits = new_suits;
        colors = new_colors;
        if done {
            return suits;
        }
    }
}

/// The most canonical recipe that plays the same game as `variant` (see `recipe_order`). For
/// example, "r-y-g-b-cobalt" becomes "r-y-g-b-cardinal", "r-tomato-wh" becomes
/// "tomato-mahogany-wh", and "berry-navy-sky" becomes "tomato-mahogany-carrot".
///
/// It searches the recipes that play the same game and that three kinds of changes reach from
/// `variant`, and from the added variant that plays the same game. One changes a clue color for
/// another in every suit that has it, so that "r-g-b.rev" reaches "r-y-b.rev" and then "r-y-g.rev".
/// Another changes a suit for another of the same kind and clue colors (see `kind`), such as Red
/// for Tomato. The last changes a suit for Rainbow, such as Beatnik in "r-y-g-b-beatnik", which
/// every color clue touches.
///
/// The search can take seconds, so it calls `stopped` before each recipe that it changes, and
/// returns `None` once that returns true.
pub fn most_canonical_recipe(
    variant: &Variant,
    stopped: impl Fn() -> bool,
) -> Result<Option<String>> {
    let key = game_key(variant);
    let mut best = recipe_order(&variant.recipe)?;
    let mut seen = HashSet::from([best.recipe.clone()]);
    let mut queue = VecDeque::from([best.recipe.clone()]);
    let mut tried = HashSet::new();
    if let Some(added) = find_variant_that_plays_like(variant)? {
        best = best.min(recipe_order(&added.recipe)?);
        if seen.insert(added.recipe.clone()) {
            queue.push_back(added.recipe.clone());
        }
    }
    while let Some(text) = queue.pop_front() {
        if stopped() {
            return Ok(None);
        }
        let recipe: Recipe = text.parse()?;
        for other in suit_changes(&recipe)
            .chain(color_changes(&recipe))
            .chain(rainbow_changes(&recipe))
        {
            // Many changes reach the same text, and its order is slow to find.
            let other = other.to_string();
            if !tried.insert(other.clone()) {
                continue;
            }
            let Ok(order) = recipe_order(&other) else {
                continue;
            };
            if !seen.insert(order.recipe.clone())
                || build_variant(&order.recipe, 0, &order.recipe)
                    .map(|other| game_key(&other))
                    .ok()
                    != Some(key.clone())
            {
                continue;
            }
            if order < best && variant_from_recipe(&order.recipe, 0, &order.recipe).is_ok() {
                best = order.clone();
            }
            queue.push_back(order.recipe);
        }
    }
    Ok(Some(best.recipe))
}

/// How canonical a recipe is, where less is more canonical. The fields compare in their order.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct RecipeOrder {
    /// The number of suits with the `inv` flag, so that a suit of the catalog comes before a flag
    /// that plays the same: "or" (Orange) comes before "p.inv" (Purple Inverted).
    inverted: usize,
    /// The number of suits that play like Rainbow (see `rainbow_stand_ins`), so that "r-y-ra"
    /// comes before "r-y-peach".
    rainbow_stand_ins: usize,
    /// The number of normal suits that have the one color of a suit that shares colors, since a
    /// color of several suits makes them all ambiguous: "tomato-mahogany-wh" comes before
    /// "r-tomato-wh".
    twins: usize,
    /// The number of suits that a Matryoshka suit could take the place of, in a recipe with a
    /// Matryoshka suit (see `matryoshka_stand_ins`).
    matryoshka_stand_ins: usize,
    /// The number of dark suits, so that Black comes before a dark suit with a color of its own:
    /// "r-y-g-b-bk-pi.dark" comes before "r-y-g-b-p.dark-pi.dark".
    dark: usize,
    /// The clue colors of its suits, in the order of `colors.json`:
    /// "peach-gold-magenta-lime-jade-cyan" (red, yellow, green, and blue) comes before
    /// "tangerine-violet-maroon-jade-tan-cobalt" (red, yellow, blue, and black).
    colors: Vec<usize>,
    /// The canonical order of its suits (see `suit_order`, with a suit before its inverted
    /// version, and before its reversed version).
    suits: Vec<(u8, usize, bool, bool)>,
    /// Its canonical text.
    recipe: String,
}

/// How canonical a recipe is, where less is more canonical.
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
    let dark = parsed
        .suits
        .iter()
        .filter(|suit| suit.flags.contains(&SuitFlag::Dark))
        .count();
    Ok(RecipeOrder {
        inverted,
        rainbow_stand_ins: rainbow_stand_ins(&parsed),
        twins,
        matryoshka_stand_ins: matryoshka_stand_ins(&parsed),
        dark,
        colors,
        suits,
        recipe: canonical,
    })
}

/// The clue colors of the suits of a recipe, sorted, without repeats.
fn recipe_clue_colors(recipe: &Recipe) -> Vec<&'static String> {
    let mut colors: Vec<&String> = recipe
        .suits
        .iter()
        .filter_map(recipe_suit)
        .flat_map(|version| &version.suit.clue_colors)
        .collect();
    colors.sort_unstable();
    colors.dedup();
    colors
}

/// In a recipe with more than one clue color, the number of its suits that every clue color
/// touches, such as Peach in "r-y-peach". Each plays like Rainbow. With one clue color, the
/// Ambiguous suits stay, so this is 0.
fn rainbow_stand_ins(recipe: &Recipe) -> usize {
    let colors = recipe_clue_colors(recipe);
    if colors.len() <= 1 {
        return 0;
    }
    recipe
        .suits
        .iter()
        .filter_map(recipe_suit)
        .filter(|version| {
            colors
                .iter()
                .all(|color| version.suit.clue_colors.contains(color))
        })
        .count()
}

/// The Matryoshka suits, each with one more clue color than the one before it: the largest
/// Matryoshka set of `SUIT_SETS`.
fn matryoshka_suit_ids() -> &'static [&'static str] {
    hanabi_protocol::SUIT_SETS
        .iter()
        .filter(|(name, _)| *name == "Matryoshka")
        .map(|(_, ids)| *ids)
        .max_by_key(|ids| ids.len())
        .expect("SUIT_SETS has the Matryoshka suits")
}

/// In a recipe with a Matryoshka suit, the number of its other suits that play like a Matryoshka
/// suit that it does not have. Thus "ruby-yam-geas" comes before "r-peach-geas", which plays the
/// same.
fn matryoshka_stand_ins(recipe: &Recipe) -> usize {
    let is_matryoshka = |suit: &RecipeSuit| {
        !suit.flags.contains(&SuitFlag::Dark) && matryoshka_suit_ids().contains(&suit.id.as_str())
    };
    if !recipe.suits.iter().any(is_matryoshka) {
        return 0;
    }
    let missing: Vec<&Suit> = matryoshka_suit_ids()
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
    /// The version's kind (see `kind`), as an index in a list of the kinds.
    kind: usize,
    /// Its clue colors, sorted.
    colors: Vec<String>,
}

/// The suit versions that a recipe can use, with the lookups that the search makes for each recipe
/// that it tries. They are made once, since the search tries many thousands of recipes.
struct SuitVersions {
    all: Vec<SuitVersion>,
    /// The version of each light suit ID, whether the suit is dark, and whether it has the `inv`
    /// flag.
    by_recipe_suit: HashMap<(&'static str, bool, bool), usize>,
    /// The versions that the search can change a suit to, by kind and sorted clue colors, in the
    /// order of `suits.json`. An inverted suit of `suits.json` has no version with the `inv` flag.
    by_kind_and_colors: HashMap<(usize, Vec<String>), Vec<usize>>,
}

/// Each suit that a recipe can use, with and without the `inv` flag (see `SuitVersions`).
fn suit_versions() -> &'static SuitVersions {
    static VERSIONS: OnceLock<SuitVersions> = OnceLock::new();
    VERSIONS.get_or_init(|| {
        let mut kinds: Vec<Suit> = Vec::new();
        let mut versions = SuitVersions {
            all: Vec::new(),
            by_recipe_suit: HashMap::new(),
            by_kind_and_colors: HashMap::new(),
        };
        for (id, catalog_suit) in recipe_suits() {
            let (light, dark) = hanabi_protocol::split_dark_suit_id(id);
            for inverted_flag in [false, true] {
                let suit = Suit {
                    inverted: catalog_suit.inverted || inverted_flag,
                    ..catalog_suit.clone()
                };
                let suit_kind = kind(&suit);
                let kind = kinds
                    .iter()
                    .position(|other| *other == suit_kind)
                    .unwrap_or_else(|| {
                        kinds.push(suit_kind);
                        kinds.len() - 1
                    });
                let mut colors = suit.clue_colors.clone();
                colors.sort();
                let index = versions.all.len();
                versions
                    .by_recipe_suit
                    .entry((light, dark, inverted_flag))
                    .or_insert(index);
                if !(inverted_flag && catalog_suit.inverted) {
                    versions
                        .by_kind_and_colors
                        .entry((kind, colors.clone()))
                        .or_default()
                        .push(index);
                }
                versions.all.push(SuitVersion {
                    id,
                    inverted_flag,
                    suit,
                    kind,
                    colors,
                });
            }
        }
        versions
    })
}

/// The version of a recipe's suit (see `SuitVersion`).
fn recipe_suit(suit: &RecipeSuit) -> Option<&'static SuitVersion> {
    let versions = suit_versions();
    let key = (
        suit.id.as_str(),
        suit.flags.contains(&SuitFlag::Dark),
        suit.flags.contains(&SuitFlag::Inverted),
    );
    // The map is covariant in its keys, so it can take an ID that lives shorter than the catalog.
    let by_recipe_suit: &HashMap<(&str, bool, bool), usize> = &versions.by_recipe_suit;
    let index = by_recipe_suit.get(&key).copied();
    index.map(|index| &versions.all[index])
}

/// The versions that the search can change a suit of this version to: the ones of the same kind
/// and clue colors.
fn same_kind_and_colors(version: &SuitVersion, colors: Vec<String>) -> &'static [usize] {
    suit_versions()
        .by_kind_and_colors
        .get(&(version.kind, colors))
        .map_or(&[], Vec::as_slice)
}

/// A recipe suit for a version of a suit of `suits.json`. The version's ID says whether it is
/// dark, so that a dark suit can change to a suit with one card of each rank, such as Black.
fn with_version(version: &SuitVersion, reversed: bool) -> RecipeSuit {
    let (light, dark) = hanabi_protocol::split_dark_suit_id(version.id);
    let mut flags = Vec::new();
    if dark {
        flags.push(SuitFlag::Dark);
    }
    // The flags are in the order of a recipe.
    if reversed {
        flags.push(SuitFlag::Reversed);
    }
    if version.inverted_flag {
        flags.push(SuitFlag::Inverted);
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
            let others = recipe_suit(suit).map_or(&[][..], |current| {
                same_kind_and_colors(current, current.colors.clone())
            });
            others.iter().map(move |&other| {
                let mut changed = recipe.clone();
                changed.suits[index] = with_version(
                    &suit_versions().all[other],
                    suit.flags.contains(&SuitFlag::Reversed),
                );
                changed
            })
        })
}

/// The ID of the Rainbow suit, which every color clue touches.
const RAINBOW_SUIT_ID: &str = "ra";

/// The recipes that change one suit of `recipe` for Rainbow, with the same flags. A suit that
/// every color clue touches, such as Magenta in "r-b-magenta", plays like Rainbow, but it is not of
/// the same kind (see `kind`), so `suit_changes` cannot reach Rainbow. With one clue color, the
/// Ambiguous suits stay, so there is no change.
fn rainbow_changes(recipe: &Recipe) -> impl Iterator<Item = Recipe> + '_ {
    let several_colors = recipe_clue_colors(recipe).len() > 1;
    recipe
        .suits
        .iter()
        .enumerate()
        .filter(move |(_, suit)| several_colors && suit.id != RAINBOW_SUIT_ID)
        .map(|(index, suit)| {
            let mut changed = recipe.clone();
            changed.suits[index] = RecipeSuit {
                id: RAINBOW_SUIT_ID.to_owned(),
                flags: suit.flags.clone(),
            };
            changed
        })
}

/// The recipes that change one clue color of `recipe` for another in every suit that has it, such
/// as Berry, Navy, and Sky for Tomato, Mahogany, and Carrot.
fn color_changes(recipe: &Recipe) -> impl Iterator<Item = Recipe> + '_ {
    let suits: Vec<Option<&SuitVersion>> = recipe.suits.iter().map(recipe_suit).collect();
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
            let wanted = wanted.into_iter().map(str::to_owned).collect();
            let other = same_kind_and_colors(current, wanted)
                .iter()
                .map(|&other| &suit_versions().all[other])
                .find(|other| !used.contains(&other.id))?;
            used.push(other.id);
            changed.suits[index] = with_version(
                other,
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
            ("r-y-g-b-p.rev.inv", "r-y-g-b-or.rev"),
            // Tomato's inverted version plays like Red's.
            ("r-tomato.inv-wh", "tomato-mahogany.inv-wh"),
            // A dark suit with a color of its own plays like Black.
            ("r-y-g-b-p.dark", "r-y-g-b-bk"),
            ("r-y-g-b-p.dark-pi.dark", "r-y-g-b-bk-pi.dark"),
            // A suit that shares its one color with no other suit plays like a normal suit.
            ("tomato-y-g-b-p", "r-y-g-b-p"),
            // Every color clue touches Beatnik and Magenta, as they touch Rainbow.
            ("r-y-g-b-beatnik", "r-y-g-b-ra"),
            ("r-b-magenta", "r-y-ra"),
            // A suit that is reversed and inverted changes like any other.
            ("r-y-g-b-cobalt.rev.inv", "r-y-g-b-cardinal.rev.inv"),
            // Every color clue touches Dark Magenta, as they touch Dark Rainbow.
            ("r-b-magenta.dark", "r-y-ra.dark"),
        ] {
            let variant = variant_from_recipe(recipe, 0, recipe).unwrap();
            assert_eq!(
                most_canonical_recipe(&variant, || false)
                    .unwrap()
                    .as_deref(),
                Some(canonical),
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
            "r-y-g-b-p.rev.inv",
        ];
        for (index, a) in recipes.iter().enumerate() {
            for b in &recipes[index + 1..] {
                assert!(key(a) != key(b), "{a} and {b} have the same key");
            }
        }
    }
}
