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
const MIX_NAMES: [(&str, &str); 1] = [(
    "peach-tangerine-magenta-violet-lime-jungle",
    "Ambiguous & Dual-Color Mix",
)];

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
        RecipeFlag::EmptyClues => "Empty Clues",
        RecipeFlag::ClueStarved => "Clue Starved",
        RecipeFlag::AlternatingClues => "Alternating Clues",
        RecipeFlag::CowAndPig => "Cow and Pig",
        RecipeFlag::Duck => "Duck",
        RecipeFlag::ColorBlind => "Color Blind",
        RecipeFlag::ColorMute => "Color Mute",
        RecipeFlag::NumberBlind => "Number Blind",
        RecipeFlag::NumberMute => "Number Mute",
        RecipeFlag::OddsAndEvens => "Odds and Evens",
        RecipeFlag::Synesthesia => "Synesthesia",
        RecipeFlag::Funnels => "Funnels",
        RecipeFlag::Chimneys => "Chimneys",
        RecipeFlag::AllOrNothing => "All or Nothing",
        RecipeFlag::DeckPlays => "Bottom-Deck Blind Plays",
        RecipeFlag::UpOrDown => "Up or Down",
        RecipeFlag::ThrowItInAHole => "Throw It in a Hole",
        RecipeFlag::Sudoku => "Sudoku",
        RecipeFlag::OneExtraCard => "One Extra Card",
        RecipeFlag::OneLessCard => "One Less Card",
    }
}

/// The name of a suit as a game shows it, by its ID in `suits.json`, such as "Ice" for `iceea` or
/// "Dark Rainbow" for `ra.dark`.
fn suit_name(id: &str) -> Result<&'static str> {
    let (_, suit) = recipe_catalog_suit(id)?;
    Ok(suit.display_name.as_deref().unwrap_or(&suit.name))
}

/// The name of a suit of a recipe, such as "Dark Brown Reversed Inverted" for `br.dark.rev.inv`.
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
    if suit.flags.contains(&SuitFlag::Reversed) {
        name.push_str(hanabi_protocol::SUIT_REVERSED_SUFFIX);
    }
    if suit.flags.contains(&SuitFlag::Inverted) {
        name.push_str(hanabi_protocol::SUIT_INVERTED_SUFFIX);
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
        RankRule::Scarce => format!("Scarce {word}"),
        RankRule::Abundant => format!("Abundant {word}"),
    })
}

/// Whether a suit of a recipe is a normal suit with no flags, which a name leaves out unless
/// `named_normal_suits` needs it.
fn is_plain_normal(suit: &RecipeSuit) -> bool {
    NORMAL_SUIT_IDS.contains(&suit.id.as_str()) && suit.flags.is_empty()
}

/// The clue colors that touch a suit of a recipe. A suit that lists none has the color of its name,
/// unless every clue, no clue, or the rank of the card picks its color.
fn suit_clue_colors(suit: &RecipeSuit) -> Result<Vec<&'static str>> {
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
    let (_, entry) = recipe_catalog_suit(&id)?;
    Ok(match &entry.clue_colors {
        Some(colors) => colors.iter().map(String::as_str).collect(),
        None if entry.all_clue_colors || entry.no_clue_colors || entry.prism => Vec::new(),
        None => vec![entry.name.as_str()],
    })
}

/// The normal suits that a name gives when it does not name them: the first normal suits that the
/// named suits do not use. A normal suit of a color that a suit other than a normal one has as its
/// only color, such as red for Tomato, comes last when another named suit also has the color. The
/// most canonical recipe of a game has as few of these suits as it can (see `recipe_order`).
fn default_normal_suits(named: &[&RecipeSuit], count: usize) -> Result<Vec<&'static str>> {
    let mut shared = Vec::new();
    for (index, suit) in named.iter().enumerate() {
        if NORMAL_SUIT_IDS.contains(&suit.id.as_str()) || suit.flags.contains(&SuitFlag::Dark) {
            continue;
        }
        let [color] = suit_clue_colors(suit)?[..] else {
            continue;
        };
        for (other_index, other) in named.iter().enumerate() {
            if other_index != index && suit_clue_colors(other)?.contains(&color) {
                shared.push(color);
                break;
            }
        }
    }
    let unnamed: Vec<&'static str> = NORMAL_SUIT_IDS
        .iter()
        .copied()
        .filter(|id| !named.iter().any(|suit| suit.id == *id))
        .collect();
    let mut is_shared = Vec::with_capacity(unnamed.len());
    for id in &unnamed {
        is_shared.push(shared.contains(&suit_name(id)?));
    }
    let mut fill: Vec<&'static str> = unnamed
        .iter()
        .zip(&is_shared)
        .filter(|(_, shared)| !**shared)
        .chain(
            unnamed
                .iter()
                .zip(&is_shared)
                .filter(|(_, shared)| **shared),
        )
        .map(|(id, _)| *id)
        .take(count)
        .collect();
    fill.sort_by_key(|id| NORMAL_SUIT_IDS.iter().position(|normal| normal == id));
    Ok(fill)
}

/// Whether a name names the normal suits of a recipe with no flags. It does when they are not the
/// ones that `default_normal_suits` gives. Otherwise, two games that differ only in their normal
/// suits would have the same name, such as "r-y-g-b-jade-pr" and "r-y-g-p-jade-pr".
fn named_normal_suits(recipe: &Recipe) -> Result<bool> {
    let named: Vec<&RecipeSuit> = recipe
        .suits
        .iter()
        .filter(|suit| !is_plain_normal(suit))
        .collect();
    let mut plain: Vec<&str> = recipe
        .suits
        .iter()
        .filter(|suit| is_plain_normal(suit))
        .map(|suit| suit.id.as_str())
        .collect();
    plain.sort_by_key(|id| NORMAL_SUIT_IDS.iter().position(|normal| normal == id));
    Ok(default_normal_suits(&named, plain.len())? != plain)
}

/// The name of the rules that together blind both kinds of clue.
const TOTALLY_BLIND: &str = "Totally Blind";

/// The name of the variant that a recipe describes. It names the game rules in the order of the
/// recipe, then the rank rules, then each suit other than the normal ones, then the number of
/// suits unless it is `USUAL_SUITS`, such as "Throw It in a Hole & Pink-Ones & Black & Rainbow (6
/// Suits)" or "Black". A deck of only normal suits is named by its number of suits, such as "6
/// Suits". A dark, reversed, or inverted suit is named even when it is a normal one, such as
/// "Purple Reversed". A name names the normal suits too when the other suits would not give them
/// (see `default_normal_suits`), such as "Green & Lime & Jungle & Jade & Geas". Color Blind and
/// Number Blind together are "Totally Blind", a set of `SUIT_SETS` takes its one name, and the
/// default recipe is "No Variant".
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
    // A dark, reversed, or inverted suit is named by itself, so that the name tells what it does.
    let in_set = |suit: &RecipeSuit| {
        suit.flags.is_empty()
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
    let name_normal_suits = named_normal_suits(&recipe)?;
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
        if is_plain_normal(suit) && !name_normal_suits {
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
                "r-y-g-b-p_starved_alt_cb_nb",
                "Clue Starved & Alternating Clues & Totally Blind",
            ),
            ("r-y-g-b-p_cb", "Color Blind"),
            ("r", "1 Suit"),
            ("r-y-g-b-p-bk", "Black (6 Suits)"),
            ("r-y-g-b-ra.dark", "Dark Rainbow"),
            ("r-y-bk-g.dark-b.dark", "Black & Dark Green & Dark Blue"),
            ("r-y-g-b.dark-p.dark", "Dark Blue & Dark Purple"),
            ("ruby-yam-geas-beatnik-plum-taupe", "Matryoshka (6 Suits)"),
            ("ruby-yam-geas-pi", "Matryoshka & Pink (4 Suits)"),
            // Ruby and Yam share red, so the name gives Yellow unless it names Red.
            ("r-ruby-yam-bk-ra", "Red & Ruby & Yam & Black & Rainbow"),
            ("y-ruby-yam-bk-ra", "Ruby & Yam & Black & Rainbow"),
            (
                "y-tomato-mahogany-emerald-olive",
                "Tomato & Mahogany & Emerald & Olive",
            ),
            ("r-y-g-b-jade-pr", "Jade & Prism (6 Suits)"),
            (
                "r-y-g-p-jade-pr",
                "Red & Yellow & Green & Purple & Jade & Prism (6 Suits)",
            ),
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
            ("r-y-g-ra-wh.rev", "Rainbow & White Reversed"),
            ("r.rev-y-g-b-p", "Red Reversed"),
            ("r-y-g-b.rev-p.rev", "Blue Reversed & Purple Reversed"),
            ("r-y-g-b-p.inv", "Purple Inverted"),
            ("r-y-g-b-ra.dark.rev.inv", "Dark Rainbow Reversed Inverted"),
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
    fn names_a_mix_only_when_it_is_curated() {
        let curated = include_str!("../../../packages/data/src/json/curatedVariants.json");
        for (recipe, name) in MIX_NAMES {
            assert!(
                curated.contains(&format!("\"{recipe}\"")),
                "\"{name}\" is not a curated variant."
            );
        }
        assert_eq!(
            recipe_name("r-y-emerald-olive-wh-whpi").unwrap(),
            "Emerald & Olive & White & Light Pink (6 Suits)"
        );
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
            for flags in ["", ".rev", ".inv", ".rev.inv"] {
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
            [
                "peach-gold-lime-pi.dark",
                "peach-pi.dark-gold.dark-lime.dark",
            ],
        ] {
            let names = recipes.map(|recipe| recipe_name(recipe).unwrap());
            assert_ne!(names[0], names[1], "{recipes:?}");
        }
    }
}
