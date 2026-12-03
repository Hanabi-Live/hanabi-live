//! Finds the variants that play the same game, such as two decks whose suits differ only in their
//! colors. Each game should have one variant, so that its players share their scores and history.

use crate::catalog::{Variant, is_card_touched, num_copies_of_card};
use crate::{ClueType, int};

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
    inverted: bool,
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
                inverted: suit.inverted,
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
        let variant = crate::variant_from_recipe(recipe, 0, recipe)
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
        ] {
            let first = key(group[0]);
            for recipe in &group[1..] {
                assert!(key(recipe) == first, "{recipe} differs from {}", group[0]);
            }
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
        ];
        for (index, a) in recipes.iter().enumerate() {
            for b in &recipes[index + 1..] {
                assert!(key(a) != key(b), "{a} and {b} have the same key");
            }
        }
    }
}
