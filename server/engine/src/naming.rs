//! The name of each variant, which the server makes from its recipe.

use crate::catalog::recipe_catalog_suit;
use anyhow::Result;
use hanabi_protocol::{
    NORMAL_SUIT_IDS, RankModifier, RankRule, Recipe, RecipeFlag, RecipeSuit, SuitFlag,
};

/// The sets of suits that a name calls by one name, such as "Matryoshka" for Ruby, Yam, and Geas.
/// A deck takes the name when its suits from these sets are exactly one of them and it has no
/// normal suits. A set's name does not tell how many of its suits a deck has, so a deck with normal
/// suits names each of the set's suits. Otherwise, "r-g-b-ruby-yam-geas" and
/// "ruby-yam-geas-beatnik-plum-taupe" would both be "Matryoshka (6 Suits)".
const SUIT_SETS: [(&str, &[&str]); 15] = [
    ("Ambiguous", &["tomato", "mahogany"]),
    ("Ambiguous", &["tomato", "mahogany", "emerald", "olive"]),
    (
        "Ambiguous",
        &["tomato", "mahogany", "emerald", "olive", "berry", "navy"],
    ),
    ("Very Ambiguous", &["tomato", "mahogany", "carrot"]),
    (
        "Very Ambiguous",
        &["tomato", "mahogany", "carrot", "berry", "navy", "sky"],
    ),
    (
        "Extremely Ambiguous",
        &["tomato", "mahogany", "carrot", "ruby"],
    ),
    (
        "Extremely Ambiguous",
        &["berry", "navy", "sky", "iceea", "aquaea"],
    ),
    (
        "Extremely Ambiguous",
        &["berry", "navy", "sky", "iceea", "aquaea", "oceanea"],
    ),
    ("Matryoshka", &["ruby", "yam", "geas"]),
    ("Matryoshka", &["ruby", "yam", "geas", "beatnik"]),
    ("Matryoshka", &["ruby", "yam", "geas", "beatnik", "plum"]),
    (
        "Matryoshka",
        &["ruby", "yam", "geas", "beatnik", "plum", "taupe"],
    ),
    ("Dual-Color", &["peach", "gold", "lime"]),
    (
        "Dual-Color",
        &["peach", "cardinal", "lime", "cyan", "indigo"],
    ),
    (
        "Dual-Color",
        &["peach", "gold", "magenta", "lime", "jade", "cyan"],
    ),
];

/// The names of the curated variants whose suits were picked by hand, which no rule makes.
const MIX_NAMES: [(&str, &str); 2] = [
    (
        "peach-tangerine-magenta-violet-lime-jungle",
        "Ambiguous & Dual-Color Mix",
    ),
    ("r-y-emerald-olive-wh-whpi", "Holiday Mix (6 Suits)"),
];

/// The words for the ranks in a name, such as "Ones" in "Pink-Ones".
const RANK_WORDS: [&str; 5] = ["Ones", "Twos", "Threes", "Fours", "Fives"];

fn rank_word(rank: i32) -> String {
    usize::try_from(rank - 1)
        .ok()
        .and_then(|index| RANK_WORDS.get(index))
        .map_or_else(|| format!("{rank}s"), |word| (*word).to_owned())
}

pub(crate) const fn flag_name(flag: RecipeFlag) -> &'static str {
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
        RecipeFlag::DeckPlays => "Bottom-Deck Blind Plays",
        RecipeFlag::EmptyClues => "Empty Clues",
        RecipeFlag::OneExtraCard => "One Extra Card",
        RecipeFlag::OneLessCard => "One Less Card",
        RecipeFlag::AllOrNothing => "All or Nothing",
    }
}

/// The name of a suit as a game shows it, by its ID in `suits.json`, such as "Ice" for `iceea` or
/// "Dark Rainbow" for `ra.dark`.
fn suit_name(id: &str) -> Result<&'static str> {
    let (_, suit) = recipe_catalog_suit(id)?;
    Ok(suit.display_name.as_deref().unwrap_or(&suit.name))
}

/// The name of a suit of a recipe, such as "Dark Brown Inverted Reversed" for `br.dark.inv.rev`.
pub(crate) fn recipe_suit_name(suit: &RecipeSuit) -> Result<String> {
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
    let mut name = suit_name(&id)?.to_owned();
    if suit.flags.contains(&SuitFlag::Inverted) {
        name.push_str(hanabi_protocol::SUIT_INVERTED_SUFFIX);
    }
    if suit.flags.contains(&SuitFlag::Reversed) {
        name.push_str(hanabi_protocol::SUIT_REVERSED_SUFFIX);
    }
    Ok(name)
}

/// The name of a rank modifier, such as "Pink-Ones" or "Critical Fours".
pub(crate) fn rank_modifier_name(modifier: &RankModifier) -> Result<String> {
    let word = rank_word(modifier.rank);
    Ok(match &modifier.rule {
        RankRule::Suit(id) => format!("{}-{word}", suit_name(id)?.replace(' ', "-")),
        RankRule::Deceptive => format!("Deceptive-{word}"),
        RankRule::Critical => format!("Critical {word}"),
        RankRule::Abundant => format!("Abundant {word}"),
        RankRule::Scarce => format!("Scarce {word}"),
    })
}

/// The name of the rules that together blind both kinds of clue.
const TOTALLY_BLIND: &str = "Totally Blind";

/// The name of the variant that a recipe describes. It names the game rules in the order of the
/// recipe, then the rank rules, then each suit other than the normal ones, then the number of
/// suits unless it is `USUAL_SUITS`, such as "Throw It in a Hole & Pink-Ones & Black & Rainbow (6
/// Suits)" or "Black". A deck of only normal suits is named by its number of suits, such as "6
/// Suits". A dark, inverted, or reversed suit is named even when it is a normal one, such as
/// "Purple Reversed". Color Blind and Number Blind together are "Totally Blind", a set of
/// `SUIT_SETS` takes its one name, and the default recipe is "No Variant".
pub fn recipe_name(recipe: &str) -> Result<String> {
    if recipe == hanabi_protocol::DEFAULT_VARIANT_RECIPE {
        return Ok(hanabi_protocol::DEFAULT_VARIANT_NAME.to_owned());
    }
    if let Some((_, name)) = MIX_NAMES.iter().find(|(mix, _)| *mix == recipe) {
        return Ok((*name).to_owned());
    }
    let recipe: Recipe = recipe.parse()?;
    let mut names = Vec::new();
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
    for modifier in &recipe.ranks {
        names.push(rank_modifier_name(modifier)?);
    }
    // An inverted or reversed suit is named by itself, so that the name tells what it does.
    let in_set = |suit: &RecipeSuit| {
        !suit.flags.contains(&SuitFlag::Inverted)
            && !suit.flags.contains(&SuitFlag::Reversed)
            && SUIT_SETS
                .iter()
                .any(|(_, set)| set.contains(&suit.id.as_str()))
    };
    let set_suits: Vec<&str> = recipe
        .suits
        .iter()
        .filter(|suit| in_set(suit))
        .map(|suit| suit.id.as_str())
        .collect();
    let has_normal_suit = recipe
        .suits
        .iter()
        .any(|suit| NORMAL_SUIT_IDS.contains(&suit.id.as_str()));
    let set_name = SUIT_SETS
        .iter()
        .find(|(_, set)| {
            !has_normal_suit
                && set.len() == set_suits.len()
                && set.iter().all(|id| set_suits.contains(id))
        })
        .map(|(name, _)| *name);
    let mut set_named = false;
    for suit in &recipe.suits {
        if let Some(set_name) = set_name
            && in_set(suit)
        {
            // The set's name goes where its first suit is.
            if !set_named {
                names.push(set_name.to_owned());
                set_named = true;
            }
            continue;
        }
        if NORMAL_SUIT_IDS.contains(&suit.id.as_str()) && suit.flags.is_empty() {
            continue;
        }
        names.push(recipe_suit_name(suit)?);
    }
    let count = recipe.suits.len();
    let suits = format!("{count} {}", if count == 1 { "Suit" } else { "Suits" });
    Ok(if names.is_empty() {
        suits
    } else if count == hanabi_protocol::USUAL_SUITS {
        names.join(" & ")
    } else {
        format!("{} ({suits})", names.join(" & "))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gives_each_suit_its_own_name() {
        // Players tell the suits of a deck apart by their names, such as two shades of blue.
        let mut names = std::collections::HashSet::new();
        for (id, _) in crate::catalog::suits_by_id() {
            if id == hanabi_protocol::UNKNOWN_SUIT_ID {
                continue;
            }
            let name = suit_name(&id).unwrap();
            assert!(names.insert(name), "Two suits show the name \"{name}\".");
        }
    }

    #[test]
    fn names_each_rule_then_each_suit_that_is_not_normal() {
        for (recipe, name) in [
            ("r-y-g-b-p", "No Variant"),
            ("r-y-g-b-p-t", "6 Suits"),
            ("r-y-g-b-p_cb_nb", "Totally Blind"),
            (
                "r-y-g-b-p_starved_cb_nb_alt",
                "Clue Starved & Totally Blind & Alternating Clues",
            ),
            ("r-y-g-b-p_cb", "Color Blind"),
            ("r", "1 Suit"),
            ("r-y-g-b-p-bk", "Black (6 Suits)"),
            ("r-y-g-b-ra.dark", "Dark Rainbow"),
            ("r-y-bk-g.dark-b.dark", "Black & Dark Green & Dark Blue"),
            ("r-y-g-b.dark-p.dark", "Dark Blue & Dark Purple"),
            ("ruby-yam-geas-beatnik-plum-taupe", "Matryoshka (6 Suits)"),
            ("ruby-yam-geas-pi", "Matryoshka & Pink (4 Suits)"),
            ("r-ruby-yam-bk-ra", "Ruby & Yam & Black & Rainbow"),
            ("ruby-geas-pi", "Ruby & Geas & Pink (3 Suits)"),
            ("r-y-ruby-bk", "Ruby & Black (4 Suits)"),
            ("peach-gold-lime-br", "Dual-Color & Brown (4 Suits)"),
            (
                "tomato-mahogany-navy-sky-bk-wh",
                "Tomato & Mahogany & Navy & Sky & Black & White (6 Suits)",
            ),
            ("r-y-g-peach-gold-lime", "Peach & Gold & Lime (6 Suits)"),
            ("r-y-g-b-p.rev", "Purple Reversed"),
            ("ruby-yam-geas.rev", "Ruby & Yam & Geas Reversed (3 Suits)"),
            ("r-y-g-b.rev-ra", "Blue Reversed & Rainbow"),
            ("r-g-b-ra-wh.rev", "Rainbow & White Reversed"),
            ("r.rev-y-g-b-p", "Red Reversed"),
            ("r-y-g-b.rev-p.rev", "Blue Reversed & Purple Reversed"),
            ("r-y-g-b-p.inv", "Purple Inverted"),
            ("r-y-g-b-ra.dark.inv.rev", "Dark Rainbow Inverted Reversed"),
            ("ruby-yam-geas.inv", "Ruby & Yam & Geas Inverted (3 Suits)"),
            ("r-y-g-b-iceea", "Ice"),
            (
                "r-y-g-b-bk-ra_1pi_hole",
                "Throw It in a Hole & Pink-Ones & Black & Rainbow (6 Suits)",
            ),
            ("r-y-g-b-p_2crit", "Critical Twos"),
            ("r-y-g-b-p_2crit_4crit", "Critical Twos & Critical Fours"),
            (
                "r-y-g-b-p_4crit_2abundant",
                "Critical Fours & Abundant Twos",
            ),
            (
                "r-y-g-b-p-t_4crit_1scarce",
                "Critical Fours & Scarce Ones (6 Suits)",
            ),
            ("r-y-g-b-p_1scarce_cb", "Color Blind & Scarce Ones"),
            ("r-y-g-b-p_5de", "Deceptive-Fives"),
            ("r-y-g-b-p_1pi_5br", "Pink-Ones & Brown-Fives"),
        ] {
            assert_eq!(recipe_name(recipe).unwrap(), name, "{recipe}");
        }
    }

    #[test]
    fn gives_each_deck_with_one_special_suit_its_own_name() {
        // Every suit, with each flag, joins the first normal suits. Two such decks with one name
        // would make the server give one of them a name with its ID, such as "Black #2696".
        let mut recipes = std::collections::BTreeMap::<String, String>::new();
        for (id, _) in crate::catalog::suits_by_id() {
            if id == hanabi_protocol::UNKNOWN_SUIT_ID {
                continue;
            }
            let base = id.split('.').next().unwrap_or_default();
            for flags in ["", ".inv", ".rev", ".inv.rev"] {
                for num_normal in [
                    hanabi_protocol::USUAL_SUITS - 1,
                    hanabi_protocol::USUAL_SUITS,
                ] {
                    let mut suits: Vec<&str> = NORMAL_SUIT_IDS
                        .iter()
                        .copied()
                        .filter(|normal| *normal != base)
                        .take(num_normal)
                        .collect();
                    let suit = format!("{id}{flags}");
                    suits.push(&suit);
                    let Ok(recipe) = crate::catalog::canonical_recipe(&suits.join("-")) else {
                        continue;
                    };
                    let name = recipe_name(&recipe).unwrap();
                    if let Some(other) = recipes.insert(name.clone(), recipe.clone()) {
                        assert_eq!(other, recipe, "Both are named \"{name}\".");
                    }
                }
            }
        }
    }

    #[test]
    fn gives_decks_with_part_of_a_set_other_names() {
        for recipes in [
            ["r-y-g-b-ruby-yam", "r-g-b-ruby-yam-geas"],
            ["y-g-b-p-tomato-mahogany", "y-g-tomato-mahogany-berry-navy"],
            ["y-g-b-peach-gold-lime", "peach-gold-magenta-lime-jade-cyan"],
            ["ruby-yam-geas", "ruby-yam-geas.rev"],
        ] {
            let names = recipes.map(|recipe| recipe_name(recipe).unwrap());
            assert_ne!(names[0], names[1], "{recipes:?}");
        }
    }
}
