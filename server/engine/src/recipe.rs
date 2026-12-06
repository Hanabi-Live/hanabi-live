//! Builds a variant's catalog entry from its recipe. `hanabi_protocol::Recipe` reads the text; this
//! module looks up its suits and applies its modifiers.

use crate::catalog::{Suit, Variant, is_card_touched, num_copies_of_card};
use crate::naming::{flag_name, rank_modifier_name, recipe_suit_name};
use crate::{ClueType, int};
use anyhow::{Result, anyhow, bail, ensure};
use hanabi_protocol::{
    EVEN_RANK_CLUE, MAX_RANK, MIN_PLAYERS, MIN_RANK, ODD_RANK_CLUE, RECIPE_ABUNDANT_RANK,
    RECIPE_CRITICAL_RANK, RECIPE_DECEPTIVE_RANK, RECIPE_SCARCE_RANK, RECIPE_SUIT_FLAG_SEPARATOR,
    RankRule, Recipe, RecipeFlag, RecipeSuit, SuitFlag, UNKNOWN_SUIT_ID,
};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};

/// The rules of a suit that a special rank can take: how clues touch it, and whether it is
/// inverted.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct Touch {
    all_clue_colors: bool,
    all_clue_ranks: bool,
    no_clue_colors: bool,
    no_clue_ranks: bool,
    inverted: bool,
}

impl Touch {
    const fn of(suit: &Suit) -> Self {
        Self {
            all_clue_colors: suit.all_clue_colors,
            all_clue_ranks: suit.all_clue_ranks,
            no_clue_colors: suit.no_clue_colors,
            no_clue_ranks: suit.no_clue_ranks,
            inverted: suit.inverted,
        }
    }

    const fn is_special(self) -> bool {
        self.all_clue_colors
            || self.all_clue_ranks
            || self.no_clue_colors
            || self.no_clue_ranks
            || self.inverted
    }

    /// Whether a rank touched like this has a rank clue of its own that would be pointless or too
    /// easy, so that the variant removes it.
    const fn removes_rank_clue(self) -> bool {
        self.all_clue_ranks || self.no_clue_ranks
    }
}

/// The suits that recipes name, by ID.
pub(crate) struct RecipeSuits {
    names: HashMap<String, String>,
    /// The suits whose ID a special rank may use, such as `ra` in `1ra`.
    special: HashMap<String, Touch>,
}

impl RecipeSuits {
    /// The IDs of the suits that a special rank may use.
    pub(crate) fn special_ids(&self) -> impl Iterator<Item = &str> {
        self.special.keys().map(String::as_str)
    }

    /// Checks the suits' IDs, and indexes them. `suits` pairs each ID with its suit.
    pub(crate) fn new(suits: &[(String, Suit)]) -> Result<Self> {
        let by_id: HashMap<&str, &Suit> =
            suits.iter().map(|(id, suit)| (id.as_str(), suit)).collect();
        ensure!(by_id.len() == suits.len(), "Two suits have the same ID.");
        let mut names = HashMap::new();
        let mut special = HashMap::new();
        for (id, suit) in suits {
            if id == UNKNOWN_SUIT_ID {
                continue;
            }
            let dark_suffix = format!("{RECIPE_SUIT_FLAG_SEPARATOR}{}", SuitFlag::Dark.name());
            // The catalog makes each dark suit from its light suit, so only a light ID needs a
            // check.
            if !id.ends_with(&dark_suffix) {
                ensure!(
                    !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_lowercase()),
                    "Suit ID {id} is not lowercase letters with an optional suffix: {dark_suffix}"
                );
                ensure!(
                    ![
                        RECIPE_DECEPTIVE_RANK,
                        RECIPE_CRITICAL_RANK,
                        RECIPE_ABUNDANT_RANK,
                        RECIPE_SCARCE_RANK
                    ]
                    .contains(&id.as_str()),
                    "Suit ID {id} is a rank modifier."
                );
                let touch = Touch::of(suit);
                if touch.is_special() && !suit.one_of_each && !suit.prism {
                    ensure!(
                        !special.values().any(|other| *other == touch),
                        "Suit {id} is touched like another suit, so a special rank would have two recipes."
                    );
                    special.insert(id.clone(), touch);
                }
            }
            names.insert(id.clone(), suit.name.clone());
        }
        Ok(Self { names, special })
    }

    /// The name of a suit as a variant lists it, such as "Rainbow Reversed Inverted" for
    /// `ra.rev.inv`.
    fn suit_name(&self, id: &str, flags: &[SuitFlag]) -> Result<String> {
        let mut key = id.to_owned();
        let mut suffix = String::new();
        for flag in flags {
            match flag {
                SuitFlag::Dark => {
                    key = format!("{key}{RECIPE_SUIT_FLAG_SEPARATOR}{}", flag.name());
                }
                SuitFlag::Reversed => suffix.push_str(hanabi_protocol::SUIT_REVERSED_SUFFIX),
                SuitFlag::Inverted => suffix.push_str(hanabi_protocol::SUIT_INVERTED_SUFFIX),
            }
        }
        let name = self
            .names
            .get(&key)
            .ok_or_else(|| anyhow!("Unknown suit ID: {key}"))?;
        Ok(format!("{name}{suffix}"))
    }
}

/// The ranks that players can clue when special ranks remove their own rank clues.
fn clue_ranks_without(removed: &[i32]) -> Vec<i32> {
    (MIN_RANK..=MAX_RANK)
        .filter(|clue| !removed.contains(clue))
        .collect()
}

/// The error of a variant whose rules do not work together. Its name goes on the first line and
/// the problem on the second, so that a long name does not run into the problem.
fn invalid_variant(name: &str, problem: &str) -> anyhow::Error {
    anyhow!("Invalid variant: {name}\n{problem}")
}

/// The fields of the `CatalogVariant` entry that `recipe` describes, apart from `id` and `name`.
/// Each modifier sets its own fields, and two modifiers may not set the same one, so that the order
/// of the modifiers never changes the result. The rank clues come from several modifiers, so they
/// are set once, after all of them.
pub(crate) fn catalog_fields(
    recipe: &str,
    name: &str,
    suits: &RecipeSuits,
) -> Result<Map<String, Value>> {
    let parsed: Recipe = recipe.parse()?;
    let mut fields = Map::new();
    let mut set = |field: &str, value: Value| -> Result<()> {
        if fields.insert(field.to_owned(), value).is_some() {
            bail!("Two modifiers of recipe \"{recipe}\" set the same field: {field}");
        }
        Ok(())
    };

    let names = parsed
        .suits
        .iter()
        .map(|suit| suits.suit_name(&suit.id, &suit.flags))
        .collect::<Result<Vec<_>>>()
        .map_err(|error| anyhow!("Recipe \"{recipe}\": {error}"))?;
    let num_suits = names.len();
    for (index, suit) in parsed.suits.iter().enumerate() {
        ensure!(
            parsed.suits[..index]
                .iter()
                .all(|other| other.id != suit.id),
            "Recipe \"{recipe}\" has the suit \"{}\" twice.",
            suit.id
        );
    }
    set("suits", json!(names))?;

    let mut special_ranks = Vec::new();
    let mut removed_clue_ranks = Vec::new();
    let mut critical_ranks = Vec::new();
    let mut abundant_ranks = Vec::new();
    for modifier in &parsed.ranks {
        let rank = modifier.rank;
        match &modifier.rule {
            RankRule::Suit(id) => {
                let touch = suits.special.get(id).ok_or_else(|| {
                    anyhow!("Recipe \"{recipe}\" has an unknown rank modifier: \"{rank}{id}\"")
                })?;
                let mut special = Map::new();
                special.insert("rank".to_owned(), json!(rank));
                for (field, value) in [
                    ("allClueColors", touch.all_clue_colors),
                    ("allClueRanks", touch.all_clue_ranks),
                    ("noClueColors", touch.no_clue_colors),
                    ("noClueRanks", touch.no_clue_ranks),
                    ("inverted", touch.inverted),
                ] {
                    if value {
                        special.insert(field.to_owned(), json!(true));
                    }
                }
                special_ranks.push(Value::Object(special));
                if touch.removes_rank_clue() {
                    removed_clue_ranks.push(rank);
                }
            }
            RankRule::Deceptive => {
                special_ranks.push(json!({ "rank": rank, "deceptive": true }));
                removed_clue_ranks.push(rank);
            }
            RankRule::Critical => critical_ranks.push(rank),
            RankRule::Scarce => set("scarceOnes", json!(true))?,
            RankRule::Abundant => abundant_ranks.push(rank),
        }
    }
    if !special_ranks.is_empty() {
        set("specialRanks", Value::Array(special_ranks))?;
    }
    if !critical_ranks.is_empty() {
        set("criticalRanks", json!(critical_ranks))?;
    }
    if !abundant_ranks.is_empty() {
        set("abundantRanks", json!(abundant_ranks))?;
    }

    for flag in &parsed.flags {
        match flag {
            RecipeFlag::EmptyClues => set("emptyClues", json!(true))?,
            RecipeFlag::ClueStarved => set("clueStarved", json!(true))?,
            RecipeFlag::AlternatingClues => set("alternatingClues", json!(true))?,
            RecipeFlag::CowAndPig => set("cowAndPig", json!(true))?,
            RecipeFlag::Duck => set("duck", json!(true))?,
            RecipeFlag::ColorBlind => set("colorCluesTouchNothing", json!(true))?,
            RecipeFlag::ColorMute => set("clueColors", json!([]))?,
            RecipeFlag::NumberBlind => set("rankCluesTouchNothing", json!(true))?,
            // These and Sudoku change the rank clues, which are set below.
            RecipeFlag::NumberMute => {}
            RecipeFlag::OddsAndEvens => set("oddsAndEvens", json!(true))?,
            RecipeFlag::Synesthesia => set("synesthesia", json!(true))?,
            RecipeFlag::Funnels => set("funnels", json!(true))?,
            RecipeFlag::Chimneys => set("chimneys", json!(true))?,
            RecipeFlag::AllOrNothing => set("allOrNothing", json!(true))?,
            RecipeFlag::DeckPlays => set("deckPlays", json!(true))?,
            RecipeFlag::UpOrDown => set("upOrDown", json!(true))?,
            RecipeFlag::ThrowItInAHole => set("throwItInAHole", json!(true))?,
            RecipeFlag::Sudoku => {
                set("sudoku", json!(true))?;
                if num_suits > usize::try_from(MAX_RANK)? {
                    return Err(invalid_variant(
                        name,
                        &format!(
                            "Sudoku cannot have more than {MAX_RANK} suits, because a Sudoku stack has one rank for each suit."
                        ),
                    ));
                }
                // A Sudoku stack has one card of each rank for each suit.
                let stack_size = i32::try_from(num_suits)?;
                if stack_size != MAX_RANK {
                    set("stackSize", json!(stack_size))?;
                }
            }
            RecipeFlag::OneExtraCard => set("oneExtraCard", json!(true))?,
            RecipeFlag::OneLessCard => set("oneLessCard", json!(true))?,
        }
    }

    let has = |flag| parsed.flags.contains(&flag);
    let top_rank = if has(RecipeFlag::Sudoku) {
        i32::try_from(num_suits)?.min(MAX_RANK)
    } else {
        MAX_RANK
    };
    let clue_ranks: Vec<i32> = if has(RecipeFlag::NumberMute) || has(RecipeFlag::Synesthesia) {
        Vec::new()
    } else if has(RecipeFlag::OddsAndEvens) {
        vec![ODD_RANK_CLUE, EVEN_RANK_CLUE]
    } else {
        let clue_ranks: Vec<i32> = (MIN_RANK..=top_rank)
            .filter(|rank| !removed_clue_ranks.contains(rank))
            .collect();
        if clue_ranks.is_empty() {
            return Err(invalid_variant(
                name,
                "The special ranks remove every rank clue.",
            ));
        }
        clue_ranks
    };
    if clue_ranks != clue_ranks_without(&[]) {
        set("clueRanks", json!(clue_ranks))?;
    }
    Ok(fields)
}

/// What a variant does in a game. Two variants that do the same thing have the same behavior, even
/// when their rules are written differently.
#[derive(PartialEq, Eq)]
struct Behavior {
    ranks: Vec<i32>,
    /// The copies of each card, by suit and then by rank.
    copies: Vec<usize>,
    /// Whether each suit plays from the top down.
    reversed: Vec<bool>,
    /// Whether each card is inverted, by suit and then by rank.
    inverted: Vec<bool>,
    num_clue_colors: usize,
    clue_ranks: Vec<i32>,
    /// Whether each clue touches each card, by suit, then rank, then clue.
    touches: Vec<bool>,
    /// How much of a clue the other players see: all of it, its type, or nothing.
    hidden: u8,
    empty_clues: bool,
    clue_starved: bool,
    alternating_clues: bool,
    all_or_nothing: bool,
    deck_plays: bool,
    up_or_down: bool,
    throw_it_in_a_hole: bool,
    sudoku: bool,
    one_extra_card: bool,
    one_less_card: bool,
}

impl Behavior {
    fn of(variant: &Variant) -> Self {
        let clues: Vec<(ClueType, i32)> = (0..variant.clue_colors.len())
            .map(|color| (ClueType::Color, int(color)))
            .chain(
                variant
                    .clue_ranks
                    .iter()
                    .map(|&rank| (ClueType::Rank, rank)),
            )
            .collect();
        let mut copies = Vec::new();
        let mut touches = Vec::new();
        let mut inverted = Vec::new();
        for (index, suit) in variant.suits.iter().enumerate() {
            for &rank in &variant.ranks {
                copies.push(num_copies_of_card(variant, suit, rank));
                inverted.push(variant.is_inverted(index, rank));
                for &(clue_type, value) in &clues {
                    touches.push(is_card_touched(variant, clue_type, value, index, rank));
                }
            }
        }
        Self {
            ranks: variant.ranks.clone(),
            copies,
            reversed: variant
                .suits
                .iter()
                .map(|suit| suit.reversed && !variant.up_or_down)
                .collect(),
            inverted,
            num_clue_colors: variant.clue_colors.len(),
            clue_ranks: variant.clue_ranks.clone(),
            touches,
            hidden: if variant.duck {
                2
            } else {
                u8::from(variant.cow_and_pig)
            },
            empty_clues: variant.empty_clues,
            clue_starved: variant.clue_starved,
            alternating_clues: variant.alternating_clues,
            all_or_nothing: variant.all_or_nothing,
            deck_plays: variant.deck_plays,
            up_or_down: variant.up_or_down,
            throw_it_in_a_hole: variant.throw_it_in_a_hole,
            sudoku: variant.sudoku,
            one_extra_card: variant.one_extra_card,
            one_less_card: variant.one_less_card,
        }
    }
}

impl Behavior {
    /// The behavior with the ranks of a suit swapped end to end, and its direction swapped. A
    /// reversed suit has the copies of a normal one in this order and plays in this order, so the
    /// two play the same game when no rule tells their ranks apart.
    fn mirrored(mut self, suit: usize) -> Self {
        let num_ranks = self.ranks.len();
        let num_clues = self.num_clue_colors + self.clue_ranks.len();
        let start = suit * num_ranks;
        self.copies[start..start + num_ranks].reverse();
        self.inverted[start..start + num_ranks].reverse();
        if num_clues > 0 {
            let cards = &mut self.touches[start * num_clues..(start + num_ranks) * num_clues];
            let mut ranks: Vec<&[bool]> = cards.chunks(num_clues).collect();
            ranks.reverse();
            let swapped = ranks.concat();
            cards.copy_from_slice(&swapped);
        }
        self.reversed[suit] = !self.reversed[suit];
        self
    }
}

/// Checks that the parts of a variant's recipe work together, and that each modifier changes the
/// game. Otherwise, two recipes would describe the same game. `build` builds the variant of a
/// recipe without these checks.
pub(crate) fn check_rules(
    variant: &Variant,
    build: impl Fn(&str) -> Result<Variant>,
) -> Result<()> {
    let v = variant;
    let name = &v.name;
    let has_rank_clue_rule = v
        .special_ranks
        .iter()
        .any(|special| special.all_clue_ranks || special.no_clue_ranks || special.deceptive);
    // The fewest cards that a game deals: two players, with One Less Card. A deck needs one more
    // card, or the deal starts the final round.
    let fewest_dealt = MIN_PLAYERS * (crate::normal_hand_size(MIN_PLAYERS) - 1);
    let cards = crate::deck_size(v);
    if cards <= fewest_dealt {
        return Err(invalid_variant(
            name,
            &format!(
                "The deck has {cards} {}, too few to deal to {MIN_PLAYERS} players.",
                if cards == 1 { "card" } else { "cards" }
            ),
        ));
    }
    for (broken, problem) in [
        (
            v.one_extra_card && v.one_less_card,
            "One Extra Card and One Less Card together leave the usual hand size",
        ),
        (
            v.sudoku && v.has_reversed_suits(),
            "Sudoku cannot have reversed suits or Up or Down",
        ),
        (
            v.scarce_ones && v.abundant_ranks.contains(&MIN_RANK),
            "Scarce Ones and Abundant Ones together leave the usual number of ones",
        ),
        (
            v.up_or_down && v.suits.iter().any(|suit| suit.reversed),
            "In Up or Down, a reversed suit is the same as a normal one",
        ),
        (
            v.clue_colors.is_empty() && v.clue_ranks.is_empty(),
            "There are no clues to give",
        ),
        (
            v.alternating_clues && (v.clue_colors.is_empty() || v.clue_ranks.is_empty()),
            "Alternating Clues needs color clues and rank clues",
        ),
        (
            v.synesthesia && v.color_clues_touch_nothing,
            "Synesthesia needs color clues that touch cards",
        ),
        (
            v.rank_clues_touch_nothing && (v.odds_and_evens || has_rank_clue_rule),
            "Rank clues touch nothing, so a rule for which cards they touch changes nothing",
        ),
        (
            (v.funnels || v.chimneys) && (v.odds_and_evens || has_rank_clue_rule),
            "Funnels and Chimneys decide which cards a rank clue touches, so no other rule may",
        ),
        (
            v.cow_and_pig && (v.clue_colors.is_empty() || v.clue_ranks.is_empty()),
            "With one type of clue, Cow and Pig changes nothing that Duck does not",
        ),
        (
            v.duck && v.clue_colors.len() + v.clue_ranks.len() <= 1,
            "With one clue, Duck changes nothing",
        ),
        (
            v.cow_and_pig && v.clue_colors.len() <= 1 && v.clue_ranks.len() <= 1,
            "With at most one clue of each type, Cow and Pig changes nothing",
        ),
    ] {
        if broken {
            return Err(invalid_variant(name, &format!("{problem}.")));
        }
    }

    let recipe: Recipe = v.recipe.parse()?;
    check_clue_rules_reach_cards(v, &recipe)?;
    check_shared_colors(v, &recipe)?;
    let behavior = Behavior::of(v);
    let changes_nothing = |without: Recipe| {
        build(&without.to_string()).is_ok_and(|other| Behavior::of(&other) == behavior)
    };
    for index in 0..recipe.ranks.len() {
        let mut without = recipe.clone();
        let modifier = without.ranks.remove(index);
        if changes_nothing(without) {
            let modifier = rank_modifier_name(&modifier)?;
            return Err(invalid_variant(
                name,
                &format!("{modifier} changes nothing."),
            ));
        }
    }
    for index in 0..recipe.flags.len() {
        let mut without = recipe.clone();
        let flag = without.flags.remove(index);
        if changes_nothing(without) {
            let flag = flag_name(flag);
            return Err(invalid_variant(name, &format!("{flag} changes nothing.")));
        }
    }
    for (index, suit) in recipe.suits.iter().enumerate() {
        if !suit.flags.contains(&SuitFlag::Inverted) {
            continue;
        }
        // Orange is inverted already, and so is a suit whose every rank is an inverted special
        // rank.
        let mut without = recipe.clone();
        without.suits[index]
            .flags
            .retain(|flag| *flag != SuitFlag::Inverted);
        if changes_nothing(without) {
            let suit = recipe_suit_name(suit)?;
            return Err(invalid_variant(name, &format!("{suit} changes nothing.")));
        }
    }
    for (index, suit) in recipe.suits.iter().enumerate() {
        if !suit.flags.contains(&SuitFlag::Reversed) {
            continue;
        }
        let mut without = recipe.clone();
        without.suits[index]
            .flags
            .retain(|flag| *flag != SuitFlag::Reversed);
        let plays_the_same = build(&without.to_string())
            .is_ok_and(|other| Behavior::of(&other).mirrored(index) == behavior);
        if plays_the_same {
            let suit = recipe_suit_name(suit)?;
            return Err(invalid_variant(name, &format!("{suit} changes nothing.")));
        }
    }
    Ok(())
}

/// Checks that each rule for which cards a type of clue touches, such as Rainbow's color rule, is
/// in a variant whose clues of that type touch cards. Otherwise, the rule changes nothing: without
/// color clues, Rainbow plays like a normal suit, and Omni like Pink.
fn check_clue_rules_reach_cards(v: &Variant, recipe: &Recipe) -> Result<()> {
    let has = |flag| recipe.flags.contains(&flag);
    let no_color_touch = has(RecipeFlag::ColorBlind) || has(RecipeFlag::ColorMute);
    let no_rank_touch = has(RecipeFlag::NumberBlind) || has(RecipeFlag::NumberMute);
    let moot = |part: &str, color_rule: bool, rank_rule: bool| {
        let (kind, rule) = if no_color_touch && color_rule {
            ("color", true)
        } else {
            ("rank", no_rank_touch && rank_rule)
        };
        if rule {
            Err(invalid_variant(
                &v.name,
                &format!(
                    "No {kind} clue touches a card, so the {kind} rule of {part} changes nothing."
                ),
            ))
        } else {
            Ok(())
        }
    };
    for (suit, part) in v.suits.iter().zip(&recipe.suits) {
        let color_rule =
            suit.all_clue_colors || suit.no_clue_colors || suit.prism || shares_clue_colors(part);
        moot(
            &suit.name,
            color_rule,
            suit.all_clue_ranks || suit.no_clue_ranks,
        )?;
    }
    for modifier in &recipe.ranks {
        if let RankRule::Suit(id) = &modifier.rule {
            let suit = catalog_suit(id)?;
            // A special rank's rank rule changes the rank clues, so `catalog_fields` checks it.
            moot(
                &rank_modifier_name(modifier)?,
                suit.all_clue_colors || suit.no_clue_colors,
                false,
            )?;
        }
    }
    Ok(())
}

/// The ID of the Rainbow suit, which every color clue touches.
const RAINBOW_SUIT_ID: &str = "ra";

/// Checks that each suit that shares its clue colors with other suits plays unlike a simpler suit.
/// A suit whose one color no other suit has plays like a normal suit, such as Emerald without
/// Green. A suit that each of several color clues touches, and that has no color of its own, plays
/// like Rainbow, such as Magenta with Red and Blue.
fn check_shared_colors(v: &Variant, recipe: &Recipe) -> Result<()> {
    for (index, (suit, part)) in v.suits.iter().zip(&recipe.suits).enumerate() {
        if !shares_clue_colors(part) {
            continue;
        }
        // Rainbow, White, and Prism have no color of their own, so a normal suit shares theirs too.
        let others: HashSet<&String> = v
            .suits
            .iter()
            .enumerate()
            .filter(|&(other, _)| other != index)
            .flat_map(|(_, other)| &other.clue_colors)
            .collect();
        let own = suit
            .clue_colors
            .iter()
            .filter(|color| !others.contains(color))
            .count();
        let problem = if suit.clue_colors.len() == 1 && own == 1 {
            format!(
                "{} shares its clue color with no other suit, so it plays like a normal suit.",
                suit.name
            )
        } else if own == 0
            // With one clue color, every suit that it touches is like Rainbow, such as in the
            // Ambiguous variants. Those keep their suits.
            && v.clue_colors.len() > 1
            && v.clue_colors.iter().all(|color| suit.clue_colors.contains(color))
            // A deck has one Rainbow suit, so a second suit like it stays.
            && recipe.suits.iter().all(|other| other.id != RAINBOW_SUIT_ID)
        {
            format!(
                "Every color clue touches {}, so it plays like Rainbow.",
                suit.name
            )
        } else {
            continue;
        };
        return Err(invalid_variant(&v.name, &problem));
    }
    Ok(())
}

/// Whether a suit of a recipe shares its clue colors with other suits, such as Tomato, which red
/// clues touch. Each such suit lists its colors in `suits.json`. A dark suit lists its own color.
fn shares_clue_colors(part: &RecipeSuit) -> bool {
    !part.flags.contains(&SuitFlag::Dark)
        && catalog_suit(&part.id).is_ok_and(|suit| suit.clue_colors.is_some())
}

fn catalog_suit(id: &str) -> Result<&'static hanabi_protocol::CatalogSuit> {
    Ok(crate::catalog::recipe_catalog_suit(id)?.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_recipes_whose_modifiers_conflict_or_do_not_exist() -> Result<()> {
        let suits = RecipeSuits::new(&crate::catalog::suits_by_id())?;
        assert!(catalog_fields("r-g-b_1ra_cb_nb", "test", &suits).is_ok());
        for recipe in [
            // Special ranks may not remove every rank clue.
            "r-g-b_1de_2pi_3br_4de_5de",
            // Black is not touched in a special way, and dark suits are not rank modifiers.
            "r-g-b_1bk",
            "r-g-b_1x",
            // There is no dark Black.
            "r-g-b-bk.dark",
            "r-g-b-x",
            // A suit may appear once, even with other flags.
            "r-g-r",
            "r-g-b-ra-ra.dark",
            // A Sudoku stack has one rank for each suit, and there are only five ranks.
            "r-y-g-b-p-ra_sudoku",
        ] {
            assert!(
                catalog_fields(recipe, recipe, &suits).is_err(),
                "{recipe} was accepted"
            );
        }
        Ok(())
    }
    #[test]
    fn rejects_parts_that_break_the_game_or_change_nothing() {
        for recipe in [
            "r-y-g-b-p_1ra_hole",
            "r-y-g-b-p.rev_1scarce",
            // A rule for some ranks tells the ranks of a suit apart, even when no clue does.
            "r-y-g-b-br.rev_1scarce",
            "r-y-g-b-br.rev_4crit",
            "r-y-g-b-br.rev_1ra",
            // Synesthesia makes color clues touch Pink by rank.
            "r-y-g-b-pi.rev_syn",
            // Sudoku leaves 3 ranks, and Synesthesia takes away their rank clues.
            "r-y-g_syn_sudoku",
            "r-y-g_1de_sudoku",
            "r-y-g-b-p_cb_nb",
            "r-y-g-b-ra_4crit_updown_hole",
            "r-y-g-b-p_starved_alt_duck_funnels",
            // Duck hides which rank a clue names.
            "r-y-g-b-p_duck_cm",
            "r-y-g-b-p_duck_syn",
            "r-y-g-b_sudoku",
            "r-y-g-b-p_1pi_3de_5br_4crit",
            "r-y-g-b-ra.inv",
            "r-y-g-b-bk.rev.inv",
            "r-y-g-b-or_1or_2or_3or_4or",
        ] {
            if let Err(error) = crate::variant_from_recipe(recipe, 0, recipe) {
                panic!("{recipe} was rejected: {error}");
            }
        }
        for (recipe, problem) in [
            // Sudoku plays each stack up from any rank, so it cannot play one down.
            ("r-y-g-b-p.rev_sudoku", "Sudoku cannot"),
            ("r-y-g-b-p_updown_sudoku", "Sudoku cannot"),
            ("r-g-b_1de_2pi_3br_4de_5de", "remove every rank clue"),
            ("r-y-g-b-p-ra_sudoku", "Sudoku cannot have more than"),
            // Up or Down plays every suit both ways.
            ("r-y-g-b-p.rev_updown", "In Up or Down"),
            ("r-y-g-b-p_cm_nm", "no clues"),
            ("r-y-g-b-p_alt_nm", "Alternating Clues"),
            ("r-y-g-b-p_cb_syn", "Synesthesia"),
            ("r-y-g-b-p_nb_oe", "Rank clues touch nothing"),
            ("r-y-g-b-p_1pi_nb", "Rank clues touch nothing"),
            ("r-y-g-b-p_oe_funnels", "Funnels and Chimneys"),
            ("r-y-g-b-p_1de_chimneys", "Funnels and Chimneys"),
            ("r-y-g-b-p_funnels_chimneys", "Chimneys changes nothing"),
            ("r-y-g-b-p_cowpig_duck", "Cow and Pig changes nothing"),
            // No clue tells the ranks of these suits apart, so a reversed one plays like a normal
            // one with its ranks swapped.
            // Orange is inverted already.
            ("r-y-g-b-or.inv", "Orange Inverted changes nothing"),
            // Each rank of Purple is inverted already.
            (
                "r-y-g-b-p.inv_1or_2or_3or_4or_5or",
                "Purple Inverted changes nothing",
            ),
            ("r-y-g-b-br.rev", "Brown Reversed changes nothing"),
            (
                "r-y-g-b-p-nu.dark.rev",
                "Dark Null Reversed changes nothing",
            ),
            ("r-y-g-b-pi.rev_1de", "Pink Reversed changes nothing"),
            // The odd clue touches 1s, 3s, and 5s, and the even clue 2s and 4s, the same from
            // either end.
            ("r-y-g-b-p.rev_oe", "Purple Reversed changes nothing"),
            // Synesthesia and Number Mute each take away the rank clues.
            ("r-y-g-b-p_nm_syn", "Number Mute changes nothing"),
            ("r-b_oe_syn", "Odds and Evens changes nothing"),
            ("r-b_nm_oe", "Odds and Evens changes nothing"),
            ("r-y-g-b-p_1de_nm", "Deceptive-Ones changes nothing"),
            ("r-g-b_1pi_nm", "Pink-Ones changes nothing"),
            // With one type of clue, players know the type of each clue, so Cow and Pig shows
            // them only the touched cards, as Duck does.
            ("r-y-g-b-p_cowpig_cm", "With one type of clue, Cow and Pig"),
            ("r-y-g-b-p_cowpig_nm", "With one type of clue, Cow and Pig"),
            ("r-y-g-b-p_cowpig_syn", "With one type of clue, Cow and Pig"),
            // Deceptive removes the clues of its ranks, so only the 5 clue is left.
            (
                "r_1de_2de_3de_4de_cowpig",
                "With at most one clue of each type, Cow and Pig changes nothing",
            ),
            ("r_duck_nm", "With one clue, Duck changes nothing"),
            ("r-y-g-b-p_cb_cm", "Color Blind changes nothing"),
            ("r-y-g-b-p_1scarce_updown", "Scarce Ones changes nothing"),
            // Each 1 already has one copy.
            ("r-y-g-b-p_1crit_1scarce", "Scarce Ones changes nothing"),
            (
                "r-y-g-b-p_1scarce_1abundant",
                "Scarce Ones and Abundant Ones",
            ),
            // A critical rank has one copy, abundant or not.
            ("r-y-g-b-p_2crit_2abundant", "Abundant Twos changes nothing"),
            // A dark suit has one copy of each card, abundant or not.
            (
                "ra.dark-pi.dark-wh.dark_3abundant",
                "Abundant Threes changes nothing",
            ),
            // Each dark suit already has one copy of each card.
            (
                "ra.dark-pi.dark-wh.dark_4crit",
                "Critical Fours changes nothing",
            ),
            // Each 5 already has one copy.
            ("r-y-ra.dark_1crit_5crit", "Critical Fives changes nothing"),
            // A Sudoku stack of four suits has no fives.
            ("r-y-g-b_5ra_sudoku", "Rainbow-Fives changes nothing"),
        ] {
            assert_rejected(recipe, problem);
        }
    }

    fn assert_rejected(recipe: &str, problem: &str) {
        let name = crate::recipe_name(recipe).expect("the recipe has a name");
        let error = crate::variant_from_recipe(recipe, 0, &name)
            .err()
            .unwrap_or_else(|| panic!("{recipe} was accepted"));
        let message = error.to_string();
        assert!(
            message.starts_with(&format!("Invalid variant: {name}\n")),
            "{recipe}: {error}"
        );
        assert!(message.contains(problem), "{recipe}: {error}");
    }

    #[test]
    fn rejects_clue_rules_of_a_clue_type_that_touches_nothing() {
        // Each rule changes cards that clues of the other type still touch.
        for recipe in [
            "r-y-g-b-pi_cm",
            "r-y-g-b-br_cb",
            "r-y-g-b-ra_nm",
            "r-y-g-b-wh.dark_nb",
            "r-y-g-b-p_1pi_cm",
            "r-y-g-b-p_1br_cb",
        ] {
            if let Err(error) = crate::variant_from_recipe(recipe, 0, recipe) {
                panic!("{recipe} was rejected: {error}");
            }
        }
        for (recipe, problem) in [
            // Without color clues, Rainbow plays like a normal suit, and Omni like Pink.
            ("r-y-g-b-ra_cm", "the color rule of Rainbow changes nothing"),
            ("r-y-g-b-wh_cb", "the color rule of White changes nothing"),
            ("r-y-g-b-om_cm", "the color rule of Omni changes nothing"),
            ("r-y-g-b-pr_cm", "the color rule of Prism changes nothing"),
            (
                "r-y-g-b-tomato_cb",
                "the color rule of Tomato changes nothing",
            ),
            (
                "r-y-g-b-ra.dark_cm",
                "the color rule of Dark Rainbow changes nothing",
            ),
            // Without rank clues, Pink plays like a normal suit, and Omni like Rainbow.
            ("r-y-g-b-pi_nm", "the rank rule of Pink changes nothing"),
            ("r-y-g-b-om_nb", "the rank rule of Omni changes nothing"),
            (
                "r-y-g-b-br.dark_nm",
                "the rank rule of Dark Brown changes nothing",
            ),
            // Omni-Ones play like Pink-Ones, and Null-Ones like Brown-Ones.
            (
                "r-y-g-b-p_1om_cm",
                "the color rule of Omni-Ones changes nothing",
            ),
            (
                "r-y-g-b-p_1nu_cb",
                "the color rule of Null-Ones changes nothing",
            ),
        ] {
            assert_rejected(recipe, problem);
        }
    }

    #[test]
    fn rejects_a_suit_with_shared_colors_that_plays_like_a_simpler_suit() {
        for recipe in [
            // Tomato shares red with Red, and Emerald green with Green.
            "r-y-g-b-tomato",
            "r-g-emerald",
            // Cobalt shares blue with Blue but also has black.
            "r-y-g-b-cobalt",
            // Magenta has two of the three colors.
            "r-g-b-magenta",
            // The deck already has Rainbow, so Magenta cannot become it.
            "r-b-ra-magenta",
            "r-b-ra.dark-magenta",
            // With one clue color, the Ambiguous suits stay.
            "berry-navy-sky",
            "tomato-mahogany-wh",
        ] {
            if let Err(error) = crate::variant_from_recipe(recipe, 0, recipe) {
                panic!("{recipe} was rejected: {error}");
            }
        }
        for (recipe, problem) in [
            // Emerald is the only green suit, so it plays like Green.
            (
                "r-b-emerald",
                "Emerald shares its clue color with no other suit",
            ),
            (
                "ruby-pi-wh",
                "Ruby shares its clue color with no other suit",
            ),
            // Every color clue touches Magenta, as it touches Rainbow.
            ("r-b-magenta", "Every color clue touches Magenta"),
            ("r-y-g-b-beatnik", "Every color clue touches Beatnik"),
        ] {
            assert_rejected(recipe, problem);
        }
    }

    #[test]
    fn rejects_the_suit_of_unknown_cards() {
        let recipe = format!("r-y-g-b-{UNKNOWN_SUIT_ID}");
        for error in [
            crate::variant_from_recipe(&recipe, 0, "Unknown").err(),
            crate::recipe_name(&recipe).err(),
        ] {
            let error = error.unwrap_or_else(|| panic!("{recipe} was accepted"));
            assert!(error.to_string().contains("Unknown suit ID"), "{error}");
        }
    }

    #[test]
    fn rejects_a_deck_too_small_for_any_game() {
        // Two players hold 8 cards with One Less Card, so the deck needs 9. Two dark suits have 10.
        if let Err(error) = crate::variant_from_recipe("bk-ra.dark", 0, "test") {
            panic!("bk-ra.dark was rejected: {error}");
        }
        for recipe in ["r_1crit_2crit_3crit_4crit", "bk"] {
            assert_rejected(recipe, "too few to deal to 2 players");
        }
    }

    #[test]
    fn a_deck_of_one_card_is_singular() {
        assert_rejected(
            "bk_sudoku",
            "The deck has 1 card, too few to deal to 2 players.",
        );
    }

    #[test]
    fn the_largest_deck_has_max_deck_size_cards() -> Result<()> {
        // Eight suits, with one more copy of every rank. A reversed suit has as many cards.
        for recipe in [
            "r-y-g-b-p-t-pi-ra_1abundant_2abundant_3abundant_4abundant_5abundant",
            "r-y-g-b-p-t-pi-ra.rev_1abundant_2abundant_3abundant_4abundant_5abundant",
        ] {
            let variant = crate::variant_from_recipe(recipe, 0, "test")?;
            assert_eq!(crate::deck_size(&variant), hanabi_protocol::MAX_DECK_SIZE);
        }
        Ok(())
    }

    #[test]
    fn gives_each_abundant_rank_one_more_copy() -> Result<()> {
        let variant = crate::variant_from_recipe("r-y-g-b-p.rev_1abundant_5abundant", 0, "test")?;
        assert_eq!(variant.abundant_ranks, [1, 5]);
        let copies =
            |suit: usize, rank: i32| num_copies_of_card(&variant, &variant.suits[suit], rank);
        assert_eq!((copies(0, 1), copies(0, 3), copies(0, 5)), (4, 2, 2));
        // A reversed suit has one 1 and three 5s, so it gets two 1s and four 5s.
        assert_eq!((copies(4, 1), copies(4, 5)), (2, 4));
        assert_eq!(crate::deck_size(&variant), 50 + 2 * 5);
        Ok(())
    }

    #[test]
    fn makes_each_critical_rank_one_copy() -> Result<()> {
        let variant = crate::variant_from_recipe("r-y-g-b-p_2crit_4crit", 0, "test")?;
        assert_eq!(variant.critical_ranks, [2, 4]);
        // Each suit loses one 2 and one 4.
        assert_eq!(crate::deck_size(&variant), 50 - 2 * 5);
        Ok(())
    }
}
