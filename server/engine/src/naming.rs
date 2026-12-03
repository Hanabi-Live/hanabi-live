//! The names that the server gives variants that the catalog does not have.

use crate::catalog::catalog_suits;
use anyhow::{Context, Result};
use hanabi_protocol::{RankRule, Recipe, RecipeFlag, RecipeSuit, SuitFlag};

/// The suits that fill a deck beside its other suits. A name leaves them out, unless they are
/// reversed.
const NORMAL_SUIT_IDS: [&str; 6] = ["r", "y", "g", "b", "p", "t"];

/// The Matryoshka suits, in order. Each one takes one more clue color than the one before it.
const MATRYOSHKA_SUIT_IDS: [&str; 6] = ["ruby", "yam", "geas", "beatnik", "plum", "taupe"];
/// The name of a deck's Matryoshka suits when they are the first ones of `MATRYOSHKA_SUIT_IDS`.
const MATRYOSHKA: &str = "Matryoshka";
/// The fewest Matryoshka suits that the name calls "Matryoshka". Ruby alone is a red suit.
const MIN_MATRYOSHKA_SUITS: usize = 2;

/// The name of a deck whose last normal suit plays from 5 down to 1.
const REVERSED: &str = "Reversed";

/// The words for the ranks in a name, such as "Ones" in "Pink-Ones".
const RANK_WORDS: [&str; 5] = ["Ones", "Twos", "Threes", "Fours", "Fives"];

fn rank_word(rank: i32) -> String {
    usize::try_from(rank - 1)
        .ok()
        .and_then(|index| RANK_WORDS.get(index))
        .map_or_else(|| format!("{rank}s"), |word| (*word).to_owned())
}

const fn flag_name(flag: RecipeFlag) -> &'static str {
    match flag {
        RecipeFlag::ClueStarved => "Clue Starved",
        RecipeFlag::ColorBlind => "Color Blind",
        RecipeFlag::NumberBlind => "Number Blind",
        RecipeFlag::ColorMute => "Color Mute",
        RecipeFlag::NumberMute => "Number Mute",
        RecipeFlag::AlternatingClues => "Alternating Clues",
        RecipeFlag::CowAndPig => "Cow and Pig",
        RecipeFlag::Duck => "Duck",
        RecipeFlag::OddsAndEvens => "Odds and Evens",
        RecipeFlag::Synesthesia => "Synesthesia",
        RecipeFlag::UpOrDown => "Up or Down",
        RecipeFlag::ThrowItInAHole => "Throw It in a Hole",
        RecipeFlag::Funnels => "Funnels",
        RecipeFlag::Chimneys => "Chimneys",
        RecipeFlag::Sudoku => "Sudoku",
    }
}

/// The name of a suit as a game shows it, by its ID in `suits.json`, such as "Ice" for `iceea` or
/// "Dark Rainbow" for `ra.dark`.
fn suit_name(id: &str) -> Result<&'static str> {
    let suit = catalog_suits()
        .iter()
        .find(|suit| suit.id == id)
        .with_context(|| format!("There is no suit with the ID {id}"))?;
    Ok(suit.display_name.as_deref().unwrap_or(&suit.name))
}

/// The name of the rules that together blind both kinds of clue.
const TOTALLY_BLIND: &str = "Totally Blind";

/// The name of the variant that a recipe describes, for a variant that the catalog does not have.
/// It names the rank rules, then the other rules in the order of the recipe, then each suit other
/// than the normal ones, then the number of suits, such as "Pink-Ones & Throw It in a Hole & Black
/// & Rainbow (6 Suits)". A reversed suit is named even when it is a normal one, such as "Purple
/// Reversed". Color Blind and Number Blind together are "Totally Blind", and the default recipe is
/// "No Variant".
pub fn recipe_name(recipe: &str) -> Result<String> {
    if recipe == hanabi_protocol::DEFAULT_VARIANT_RECIPE {
        return Ok(hanabi_protocol::DEFAULT_VARIANT_NAME.to_owned());
    }
    let recipe: Recipe = recipe.parse()?;
    let mut names = Vec::new();
    for modifier in &recipe.ranks {
        let word = rank_word(modifier.rank);
        names.push(match &modifier.rule {
            RankRule::Suit(id) => format!("{}-{word}", suit_name(id)?.replace(' ', "-")),
            RankRule::Deceptive => format!("Deceptive-{word}"),
            RankRule::Critical => format!("Critical {word}"),
            RankRule::Scarce => format!("Scarce {word}"),
        });
    }
    let totally_blind = recipe.flags.contains(&RecipeFlag::ColorBlind)
        && recipe.flags.contains(&RecipeFlag::NumberBlind);
    for flag in &recipe.flags {
        match flag {
            // "Totally Blind" takes the place of the first of the two.
            RecipeFlag::ColorBlind if totally_blind => names.push(TOTALLY_BLIND.to_owned()),
            RecipeFlag::NumberBlind if totally_blind => {}
            _ => names.push(flag_name(*flag).to_owned()),
        }
    }
    let is_normal = |suit: &&RecipeSuit| NORMAL_SUIT_IDS.contains(&suit.id.as_str());
    let is_reversed = |suit: &&RecipeSuit| suit.flags.contains(&SuitFlag::Reversed);
    // When the last normal suit is the only reversed normal one, the name says only "Reversed".
    let last_normal = recipe.suits.iter().rfind(is_normal);
    let only_last_reversed = last_normal.is_some_and(|last| {
        recipe
            .suits
            .iter()
            .filter(is_normal)
            .filter(is_reversed)
            .all(|suit| std::ptr::eq(suit, last))
    });
    // When the deck's Matryoshka suits are the first ones, in any place, the name says only
    // "Matryoshka", where the first of them is.
    let matryoshka: Vec<&str> = recipe
        .suits
        .iter()
        .map(|suit| suit.id.as_str())
        .filter(|id| MATRYOSHKA_SUIT_IDS.contains(id))
        .collect();
    let named_matryoshka = matryoshka.len() >= MIN_MATRYOSHKA_SUITS
        && MATRYOSHKA_SUIT_IDS[..matryoshka.len()]
            .iter()
            .all(|id| matryoshka.contains(id));
    let mut matryoshka_named = false;
    for suit in &recipe.suits {
        if named_matryoshka && MATRYOSHKA_SUIT_IDS.contains(&suit.id.as_str()) {
            if !matryoshka_named {
                names.push(MATRYOSHKA.to_owned());
                matryoshka_named = true;
            }
            continue;
        }
        let reversed = suit.flags.contains(&SuitFlag::Reversed);
        if NORMAL_SUIT_IDS.contains(&suit.id.as_str()) {
            if reversed && only_last_reversed {
                names.push(REVERSED.to_owned());
                continue;
            }
            if !reversed {
                continue;
            }
        }
        let id = if suit.flags.contains(&SuitFlag::Dark) {
            format!(
                "{}{}{}",
                suit.id,
                hanabi_protocol::RECIPE_SUIT_FLAG_SEPARATOR,
                SuitFlag::Dark.name()
            )
        } else {
            suit.id.clone()
        };
        let name = suit_name(&id)?;
        names.push(if reversed {
            format!("{name}{}", hanabi_protocol::SUIT_REVERSED_SUFFIX)
        } else {
            name.to_owned()
        });
    }
    let count = recipe.suits.len();
    let suits = format!("{count} {}", if count == 1 { "Suit" } else { "Suits" });
    Ok(if names.is_empty() {
        suits
    } else {
        format!("{} ({suits})", names.join(" & "))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_each_rule_then_each_suit_that_is_not_normal() {
        for (recipe, name) in [
            ("r-y-g-b-p", "No Variant"),
            ("r-y-g-b-p-t", "6 Suits"),
            ("r-y-g-b-p_cb_nb", "Totally Blind (5 Suits)"),
            (
                "r-y-g-b-p_starved_cb_nb_alt",
                "Clue Starved & Totally Blind & Alternating Clues (5 Suits)",
            ),
            ("r-y-g-b-p_cb", "Color Blind (5 Suits)"),
            ("r", "1 Suit"),
            ("r-y-g-b-p-bk", "Black (6 Suits)"),
            ("r-y-g-b-ra.dark", "Dark Rainbow (5 Suits)"),
            ("ruby-yam-geas-beatnik-plum-taupe", "Matryoshka (6 Suits)"),
            ("ruby-yam-geas-pi", "Matryoshka & Pink (4 Suits)"),
            ("r-ruby-yam-bk-ra", "Matryoshka & Black & Rainbow (5 Suits)"),
            ("ruby-geas-pi", "Ruby & Geas & Pink (3 Suits)"),
            ("r-y-ruby-bk", "Ruby & Black (4 Suits)"),
            ("r-y-g-b-p.rev", "Reversed (5 Suits)"),
            ("r-g-b.rev", "Reversed (3 Suits)"),
            ("r-y-g-b.rev-ra", "Reversed & Rainbow (5 Suits)"),
            ("r.rev-y-g-b-p", "Red Reversed (5 Suits)"),
            (
                "r-y-g-b.rev-p.rev",
                "Blue Reversed & Purple Reversed (5 Suits)",
            ),
            ("r-y-g-b-iceea", "Ice (5 Suits)"),
            (
                "r-y-g-b-bk-ra_1pi_hole",
                "Pink-Ones & Throw It in a Hole & Black & Rainbow (6 Suits)",
            ),
            ("r-y-g-b-p_2crit", "Critical Twos (5 Suits)"),
            (
                "r-y-g-b-p_1scarce_cb",
                "Scarce Ones & Color Blind (5 Suits)",
            ),
            ("r-y-g-b-p_5de", "Deceptive-Fives (5 Suits)"),
        ] {
            assert_eq!(recipe_name(recipe).unwrap(), name, "{recipe}");
        }
    }
}
