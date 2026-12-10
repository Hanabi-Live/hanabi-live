use crate::equivalence::{GameKey, game_key, recipe_order};
use crate::recipe::{self, RecipeSuits};
use crate::{ClueType, int};
use anyhow::{Result, anyhow, ensure};
use hanabi_protocol::{
    CatalogColor, CatalogSuit, CatalogVariant, EVEN_RANK_CLUE, MAX_CLUE_COLORS, MAX_RANK, MIN_RANK,
    ODD_RANK_CLUE, Recipe, RecipeSuit, START_CARD_RANK, SuitFlag, VariantRules,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    sync::{OnceLock, RwLock},
};

/// A suit as the rules use it. The game library derives the same values in `suitsInit.ts`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Suit {
    pub name: String,
    pub clue_colors: Vec<String>,
    pub one_of_each: bool,
    pub all_clue_colors: bool,
    pub no_clue_colors: bool,
    pub all_clue_ranks: bool,
    pub no_clue_ranks: bool,
    pub prism: bool,
    pub inverted: bool,
    pub reversed: bool,
}

/// A rank with a special rule, such as how clues touch it, as the rules use it. The game library
/// derives the same values in `variantsInit.ts`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpecialRank {
    pub rank: i32,
    pub all_clue_colors: bool,
    pub all_clue_ranks: bool,
    pub no_clue_colors: bool,
    pub no_clue_ranks: bool,
    pub deceptive: bool,
    pub inverted: bool,
}

/// A variant as the rules use it. The game library derives the same values in `variantsInit.ts`;
/// the `catalog` example prints these so that its tests can compare them.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Variant {
    pub id: u32,
    pub recipe: String,
    pub name: String,
    pub suits: Vec<Suit>,
    pub ranks: Vec<i32>,
    pub clue_colors: Vec<String>,
    pub clue_ranks: Vec<i32>,
    pub stack_size: i32,
    pub max_score: i32,
    /// The ranks that clues touch in a special way, in increasing order of rank.
    pub special_ranks: Vec<SpecialRank>,
    pub critical_ranks: Vec<i32>,
    pub scarce_ones: bool,
    pub abundant_ranks: Vec<i32>,
    pub empty_clues: bool,
    pub clue_starved: bool,
    pub alternating_clues: bool,
    pub cow_and_pig: bool,
    pub duck: bool,
    pub color_clues_touch_nothing: bool,
    pub rank_clues_touch_nothing: bool,
    pub odds_and_evens: bool,
    pub synesthesia: bool,
    pub funnels: bool,
    pub chimneys: bool,
    pub all_or_nothing: bool,
    pub deck_plays: bool,
    pub up_or_down: bool,
    pub throw_it_in_a_hole: bool,
    pub sudoku: bool,
    pub one_extra_card: bool,
    pub one_less_card: bool,
    pub has_inverted: bool,
}
impl Variant {
    /// The special rule of `rank`, if it has one.
    pub fn special_rank(&self, rank: i32) -> Option<&SpecialRank> {
        self.special_ranks
            .iter()
            .find(|special| special.rank == rank)
    }

    /// Whether a play request discards the card, and a discard request plays it, as for the cards
    /// of Orange and of Orange-Ones.
    pub fn is_inverted(&self, suit_index: usize, rank: i32) -> bool {
        self.suits[suit_index].inverted
            || self
                .special_rank(rank)
                .is_some_and(|special| special.inverted)
    }

    pub fn has_reversed_suits(&self) -> bool {
        self.up_or_down || self.suits.iter().any(|s| s.reversed)
    }
}

/// Decodes a checked-in catalog file, validating each entry against its wire contract.
fn catalog<T: hanabi_protocol::JsonSchema + DeserializeOwned + 'static>(
    file: &str,
    json: &str,
) -> Vec<T> {
    let entries: Vec<Value> = serde_json::from_str(json).expect("checked-in catalog JSON");
    assert!(!entries.is_empty(), "{file} is empty.");
    entries
        .iter()
        .map(|entry| {
            hanabi_protocol::decode(entry).unwrap_or_else(|error| panic!("{file}: {error:#}"))
        })
        .collect()
}

fn suit(entry: CatalogSuit, colors: &[CatalogColor]) -> Suit {
    let clue_colors = entry.clue_colors.unwrap_or_else(|| {
        if entry.all_clue_colors || entry.no_clue_colors || entry.prism {
            vec![]
        } else {
            assert!(
                colors.iter().any(|color| color.name == entry.name),
                "The {} suit has no clue colors and no color of the same name.",
                entry.name
            );
            vec![entry.name.clone()]
        }
    });
    Suit {
        name: entry.name,
        clue_colors,
        one_of_each: entry.one_of_each,
        all_clue_colors: entry.all_clue_colors,
        no_clue_colors: entry.no_clue_colors,
        all_clue_ranks: entry.all_clue_ranks,
        no_clue_ranks: entry.no_clue_ranks,
        prism: entry.prism,
        inverted: entry.inverted,
        reversed: false,
    }
}

fn variant(entry: CatalogVariant, suits: &HashMap<String, Suit>) -> Variant {
    let variant_suits: Vec<Suit> = entry
        .suits
        .iter()
        .map(|name| {
            suits
                .get(name)
                .unwrap_or_else(|| panic!("The {} variant has an unknown suit: {name}", entry.name))
                .clone()
        })
        .collect();
    // The clue colors of the suits, in the order of `colors.json`.
    let clue_colors = entry.clue_colors.unwrap_or_else(|| {
        catalog_colors()
            .iter()
            .map(|color| &color.name)
            .filter(|&color| {
                variant_suits
                    .iter()
                    .any(|suit| !suit.all_clue_colors && suit.clue_colors.contains(color))
            })
            .cloned()
            .collect()
    });
    let stack_size = entry.stack_size.map_or(MAX_RANK, |size| size.get().into());
    let mut ranks: Vec<i32> = (MIN_RANK..=stack_size).collect();
    if entry.up_or_down {
        ranks.push(START_CARD_RANK);
    }
    Variant {
        id: entry.id.get(),
        recipe: entry.recipe,
        name: entry.name,
        max_score: int(variant_suits.len()) * stack_size,
        has_inverted: variant_suits.iter().any(|suit| suit.inverted)
            || entry.special_ranks.iter().any(|special| special.inverted),
        suits: variant_suits,
        ranks,
        clue_colors,
        clue_ranks: entry.clue_ranks.map_or_else(
            || (MIN_RANK..=MAX_RANK).collect(),
            |ranks| ranks.into_iter().map(i32::from).collect(),
        ),
        stack_size,
        special_ranks: entry
            .special_ranks
            .into_iter()
            .map(|special| SpecialRank {
                rank: special.rank.into(),
                all_clue_colors: special.all_clue_colors,
                all_clue_ranks: special.all_clue_ranks,
                no_clue_colors: special.no_clue_colors,
                no_clue_ranks: special.no_clue_ranks,
                deceptive: special.deceptive,
                inverted: special.inverted,
            })
            .collect(),
        critical_ranks: entry.critical_ranks.into_iter().map(i32::from).collect(),
        scarce_ones: entry.scarce_ones,
        abundant_ranks: entry.abundant_ranks.into_iter().map(i32::from).collect(),
        empty_clues: entry.empty_clues,
        clue_starved: entry.clue_starved,
        alternating_clues: entry.alternating_clues,
        cow_and_pig: entry.cow_and_pig,
        duck: entry.duck,
        color_clues_touch_nothing: entry.color_clues_touch_nothing,
        rank_clues_touch_nothing: entry.rank_clues_touch_nothing,
        odds_and_evens: entry.odds_and_evens,
        synesthesia: entry.synesthesia,
        funnels: entry.funnels,
        chimneys: entry.chimneys,
        all_or_nothing: entry.all_or_nothing,
        deck_plays: entry.deck_plays,
        up_or_down: entry.up_or_down,
        throw_it_in_a_hole: entry.throw_it_in_a_hole,
        sudoku: entry.sudoku,
        one_extra_card: entry.one_extra_card,
        one_less_card: entry.one_less_card,
    }
}

pub(crate) fn catalog_colors() -> &'static [CatalogColor] {
    static DATA: OnceLock<Vec<CatalogColor>> = OnceLock::new();
    DATA.get_or_init(|| {
        let colors: Vec<CatalogColor> = catalog(
            "colors.json",
            include_str!("../../../packages/game/src/json/colors.json"),
        );
        // A clue names its color by an index below this limit.
        assert!(
            colors.len() <= MAX_CLUE_COLORS,
            "colors.json has more than {MAX_CLUE_COLORS} colors"
        );
        colors
    })
}

/// The suits of `suits.json`, then the dark version of each suit that has one, in the same order.
/// The game library adds them the same way in `suitsInit.ts`.
pub(crate) fn catalog_suits() -> &'static [CatalogSuit] {
    static DATA: OnceLock<Vec<CatalogSuit>> = OnceLock::new();
    DATA.get_or_init(|| {
        let entries: Vec<CatalogSuit> = catalog(
            "suits.json",
            include_str!("../../../packages/game/src/json/suits.json"),
        );
        let dark: Vec<CatalogSuit> = entries
            .iter()
            .filter_map(|light| dark_suit(light, catalog_colors()))
            .collect();
        entries.into_iter().chain(dark).collect()
    })
}

/// The dark version of a suit, if it has one: its rules, with one card of each rank. See
/// `CatalogDarkSuit`.
fn dark_suit(light: &CatalogSuit, colors: &[CatalogColor]) -> Option<CatalogSuit> {
    let look = light.dark.as_ref()?;
    assert!(
        look.fill.is_some() != look.fill_colors.is_some(),
        "The dark version of {} must have a fill or fill colors, but not both.",
        light.name
    );
    // A suit without clue colors takes the color of its name, which the dark name does not have.
    let clue_colors = light.clue_colors.clone().or_else(|| {
        (!light.all_clue_colors && !light.no_clue_colors && !light.prism)
            .then(|| vec![light.name.clone()])
    });
    let abbreviation = look
        .abbreviation
        .clone()
        .or_else(|| light.abbreviation.clone())
        // As `suitsInit.ts` does: the abbreviation of the color of the same name, or else the
        // first letter of the name.
        .or_else(|| {
            colors
                .iter()
                .find(|color| color.name == light.name)
                .and_then(|color| color.abbreviation.clone())
        })
        .unwrap_or_else(|| light.name.chars().take(1).collect());
    Some(CatalogSuit {
        name: look
            .name
            .clone()
            .unwrap_or_else(|| format!("Dark {}", light.name)),
        id: format!(
            "{}{}{}",
            light.id,
            hanabi_protocol::RECIPE_SUIT_FLAG_SEPARATOR,
            SuitFlag::Dark.name()
        ),
        abbreviation: Some(abbreviation),
        display_name: match (&look.name, &light.display_name) {
            (None, Some(name)) => Some(format!("Dark {name}")),
            _ => None,
        },
        fill: look.fill.clone(),
        fill_colors: look.fill_colors.clone(),
        one_of_each: true,
        clue_colors,
        dark: None,
        ..light.clone()
    })
}

/// The suits of `suits.json`, each with its ID.
pub(crate) fn suits_by_id() -> Vec<(String, Suit)> {
    catalog_suits()
        .iter()
        .map(|entry| (entry.id.clone(), suit(entry.clone(), catalog_colors())))
        .collect()
}

/// The suits that recipes use: by name, including each suit's reversed and inverted versions, and
/// by ID.
struct RecipeData {
    by_name: HashMap<String, Suit>,
    by_id: RecipeSuits,
}

fn recipe_data() -> &'static RecipeData {
    static DATA: OnceLock<RecipeData> = OnceLock::new();
    DATA.get_or_init(|| {
        let suits_by_id = suits_by_id();
        let by_id = RecipeSuits::new(&suits_by_id).unwrap_or_else(|error| {
            panic!("suits.json: {error:#}");
        });
        let mut by_name = HashMap::new();
        for (_, suit) in suits_by_id {
            for reversed in [false, true] {
                for inverted in [false, true] {
                    let mut name = suit.name.clone();
                    if reversed {
                        name.push_str(hanabi_protocol::SUIT_REVERSED_SUFFIX);
                    }
                    if inverted {
                        name.push_str(hanabi_protocol::SUIT_INVERTED_SUFFIX);
                    }
                    by_name.insert(
                        name,
                        Suit {
                            inverted: suit.inverted || inverted,
                            reversed,
                            ..suit.clone()
                        },
                    );
                }
            }
        }
        RecipeData { by_name, by_id }
    })
}

/// Builds the variant that a recipe describes, without checking that its parts work together.
pub(crate) fn build_variant(recipe: &str, id: u32, name: &str) -> Result<Variant> {
    let data = recipe_data();
    let mut fields = recipe::catalog_fields(recipe, name, &data.by_id)?;
    fields.insert("id".into(), id.into());
    fields.insert("recipe".into(), recipe.into());
    fields.insert("name".into(), name.into());
    let entry: CatalogVariant = hanabi_protocol::decode(&Value::Object(fields))?;
    Ok(variant(entry, &data.by_name))
}

/// The variant's entry, from its recipe. See `CatalogVariant`.
fn catalog_entry(variant: &Variant) -> Result<CatalogVariant> {
    let mut fields = recipe::catalog_fields(&variant.recipe, &variant.name, &recipe_data().by_id)?;
    fields.insert("id".into(), variant.id.into());
    fields.insert("recipe".into(), variant.recipe.as_str().into());
    fields.insert("name".into(), variant.name.as_str().into());
    hanabi_protocol::decode(&Value::Object(fields))
}

/// The rules that a client builds a variant from. See `VariantRules`.
pub fn variant_rules(variant: &Variant) -> Result<VariantRules> {
    let mut suits: Vec<CatalogSuit> = Vec::new();
    for suit in &variant.suits {
        if suits.iter().all(|entry| entry.name != suit.name) {
            let entry = catalog_suits()
                .iter()
                .find(|entry| entry.name == suit.name)
                .ok_or_else(|| anyhow!("No suit has this name: {}", suit.name))?;
            // The rules list a dark suit as a suit of its own.
            suits.push(CatalogSuit {
                dark: None,
                ..entry.clone()
            });
        }
    }
    // A suit takes the color of its own name, unless it lists its clue colors.
    let used: HashSet<&str> = suits
        .iter()
        .flat_map(|entry| {
            std::iter::once(entry.name.as_str())
                .chain(entry.clue_colors.iter().flatten().map(String::as_str))
        })
        .chain(variant.clue_colors.iter().map(String::as_str))
        .collect();
    let colors = catalog_colors()
        .iter()
        .filter(|color| used.contains(color.name.as_str()))
        .cloned()
        .collect();
    Ok(VariantRules {
        variant: catalog_entry(variant)?,
        suits,
        colors,
    })
}

/// The variant that a recipe describes. It fails for a recipe whose parts do not work together, or
/// that has a modifier that changes nothing.
pub fn variant_from_recipe(recipe: &str, id: u32, name: &str) -> Result<Variant> {
    let variant = build_variant(recipe, id, name)?;
    recipe::check_rules(&variant, |other| build_variant(other, id, name))?;
    Ok(variant)
}

/// The groups of suits in the canonical order of a recipe: normal suits, then the suits that share
/// clue colors (such as the Ambiguous, Dual-Color, and Matryoshka suits), then special suits, then
/// dark suits.
fn suit_group(suit: &CatalogSuit, dark: bool) -> u8 {
    if dark {
        3
    } else if suit.one_of_each
        || suit.all_clue_colors
        || suit.no_clue_colors
        || suit.all_clue_ranks
        || suit.no_clue_ranks
        || suit.prism
        || suit.inverted
    {
        2
    } else {
        // The suits that share clue colors list them, and normal suits do not.
        u8::from(suit.clue_colors.is_some())
    }
}

/// Where a suit comes in the canonical order: by `suit_group`, and in each group in the order of
/// `suits.json`.
pub(crate) fn suit_order(suit: &RecipeSuit) -> Result<(u8, usize)> {
    let dark = suit.flags.contains(&SuitFlag::Dark);
    let id = if dark {
        format!(
            "{}{}{}",
            suit.id,
            hanabi_protocol::RECIPE_SUIT_FLAG_SEPARATOR,
            SuitFlag::Dark.name()
        )
    } else {
        suit.id.clone()
    };
    let (position, entry) = recipe_catalog_suit(&id)?;
    Ok((suit_group(entry, dark), position))
}

/// The entry of `suits.json` that a suit ID of a recipe names, such as `ra.dark`, with its
/// position. A recipe cannot use the suit of unknown cards.
pub(crate) fn recipe_catalog_suit(id: &str) -> Result<(usize, &'static CatalogSuit)> {
    catalog_suits()
        .iter()
        .enumerate()
        .find(|(_, entry)| entry.id == id && id != hanabi_protocol::UNKNOWN_SUIT_ID)
        .ok_or_else(|| anyhow!("Unknown suit ID: {id}"))
}

/// A recipe with its suits in the canonical order (see `suit_order`). Every variant's recipe is
/// canonical, so the recipes with the same suits in any order are the same variant.
pub fn canonical_recipe(recipe: &str) -> Result<String> {
    let mut recipe: Recipe = recipe.parse()?;
    let keys = recipe
        .suits
        .iter()
        .map(suit_order)
        .collect::<Result<Vec<_>>>()?;
    let mut suits: Vec<_> = keys.into_iter().zip(recipe.suits).collect();
    suits.sort_by_key(|(key, _)| *key);
    recipe.suits = suits.into_iter().map(|(_, suit)| suit).collect();
    Ok(recipe.to_string())
}

/// The codes that a special rank can use: the suits that a special rank can be touched like, such
/// as `pi` in `1pi`, and the deceptive rank.
pub fn special_rank_codes() -> Vec<String> {
    let mut codes: Vec<String> = recipe_data()
        .by_id
        .special_ids()
        .map(str::to_owned)
        .collect();
    codes.sort();
    codes.push(hanabi_protocol::RECIPE_DECEPTIVE_RANK.to_owned());
    codes
}

/// The variants that games can use: "No Variant", and each variant that `add_variant` added.
struct Registry {
    names: HashMap<String, &'static Variant>,
    ids: HashMap<u32, &'static Variant>,
    recipes: HashMap<String, &'static Variant>,
    /// The most canonical variant added for each game. See `find_variant_that_plays_like`.
    games: HashMap<GameKey, &'static Variant>,
}

impl Registry {
    fn insert(&mut self, variant: Variant) -> &'static Variant {
        let leaked: &'static Variant = Box::leak(Box::new(variant));
        self.names.insert(leaked.name.clone(), leaked);
        self.ids.insert(leaked.id, leaked);
        self.recipes.insert(leaked.recipe.clone(), leaked);
        let order = |variant: &Variant| recipe_order(&variant.recipe).ok();
        let best = self.games.entry(game_key(leaked)).or_insert(leaked);
        if order(leaked) < order(best) {
            *best = leaked;
        }
        leaked
    }
}

fn registry() -> &'static RwLock<Registry> {
    static REGISTRY: OnceLock<RwLock<Registry>> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        let mut registry = Registry {
            names: HashMap::new(),
            ids: HashMap::new(),
            recipes: HashMap::new(),
            games: HashMap::new(),
        };
        registry.insert(
            variant_from_recipe(
                hanabi_protocol::DEFAULT_VARIANT_RECIPE,
                hanabi_protocol::DEFAULT_VARIANT_ID.get(),
                hanabi_protocol::DEFAULT_VARIANT_NAME,
            )
            .expect("the default recipe is a variant"),
        );
        RwLock::new(registry)
    })
}

fn read_registry() -> Result<std::sync::RwLockReadGuard<'static, Registry>> {
    registry()
        .read()
        .map_err(|_| anyhow!("The variant registry is poisoned."))
}

pub fn get_variant(name: &str) -> Result<&'static Variant> {
    read_registry()?
        .names
        .get(name)
        .copied()
        .ok_or_else(|| anyhow!("Unknown game variant: {name}"))
}

pub fn get_variant_by_id(id: u32) -> Result<&'static Variant> {
    read_registry()?
        .ids
        .get(&id)
        .copied()
        .ok_or_else(|| anyhow!("Unknown game variant ID: {id}"))
}

/// The added variant of a recipe, whose suits can be in any order. See `canonical_recipe`.
pub fn find_variant_by_recipe(recipe: &str) -> Result<Option<&'static Variant>> {
    let recipe = canonical_recipe(recipe)?;
    Ok(read_registry()?.recipes.get(&recipe).copied())
}

/// The most canonical added variant that plays the same game as `variant`, such as one whose suits
/// differ only in their colors. See `game_key` and `recipe_order`.
pub fn find_variant_that_plays_like(variant: &Variant) -> Result<Option<&'static Variant>> {
    Ok(read_registry()?.games.get(&game_key(variant)).copied())
}

/// Adds a variant, such as one from `variant_from_recipe`, so that games can use it by name and by
/// ID. Adding the same variant again does nothing. It fails for a name or an ID that another
/// variant has, or for the suits and rules of another variant.
pub fn add_variant(variant: Variant) -> Result<&'static Variant> {
    ensure!(
        canonical_recipe(&variant.recipe)? == variant.recipe,
        "The suits of the recipe \"{}\" are not in the canonical order.",
        variant.recipe
    );
    let mut registry = registry()
        .write()
        .map_err(|_| anyhow!("The variant registry is poisoned."))?;
    let existing = [
        registry.names.get(&variant.name),
        registry.ids.get(&variant.id),
        registry.recipes.get(&variant.recipe),
    ];
    if let Some(&existing) = existing.into_iter().flatten().next() {
        ensure!(
            existing.name == variant.name
                && existing.id == variant.id
                && existing.recipe == variant.recipe,
            "The variant {} ({}, ID {}) has the name, ID, or suits of {} ({}, ID {}).",
            variant.name,
            variant.recipe,
            variant.id,
            existing.name,
            existing.recipe,
            existing.id
        );
        return Ok(existing);
    }
    Ok(registry.insert(variant))
}

/// Every variant that games can use, by ID.
pub fn every_variant() -> Vec<&'static Variant> {
    let mut variants: Vec<&'static Variant> = read_registry().map_or_else(
        |_| Vec::new(),
        |registry| registry.ids.values().copied().collect(),
    );
    variants.sort_by_key(|variant| variant.id);
    variants
}

/// The number of cards in a variant's deck.
pub fn deck_size(variant: &Variant) -> usize {
    variant
        .suits
        .iter()
        .flat_map(|suit| {
            variant
                .ranks
                .iter()
                .map(move |&rank| num_copies_of_card(variant, suit, rank))
        })
        .sum()
}

pub fn num_copies_of_card(variant: &Variant, suit: &Suit, rank: i32) -> usize {
    if suit.one_of_each || variant.critical_ranks.contains(&rank) {
        return 1;
    }
    let copies = match rank {
        _ if variant.sudoku => 2,
        MIN_RANK if variant.up_or_down || suit.reversed => 1,
        MIN_RANK if variant.scarce_ones => 2,
        MIN_RANK => 3,
        _ if (MIN_RANK..MAX_RANK).contains(&rank) => 2,
        MAX_RANK if suit.reversed => 3,
        MAX_RANK => 1,
        START_CARD_RANK if variant.up_or_down => 1,
        _ => return 0,
    };
    // An abundant rank has one more copy in each suit.
    copies + usize::from(variant.abundant_ranks.contains(&rank))
}

/// Whether a clue touches a card. In Color Blind and Number Blind variants, the blind clues touch
/// nothing.
pub fn is_card_touched(
    variant: &Variant,
    clue_type: ClueType,
    value: i32,
    suit_index: usize,
    rank: i32,
) -> bool {
    let blind = match clue_type {
        ClueType::Color => variant.color_clues_touch_nothing,
        ClueType::Rank => variant.rank_clues_touch_nothing,
    };
    !blind && does_card_match_clue(variant, clue_type, value, suit_index, rank)
}

/// Whether a card matches a clue: the clue would touch the card if the variant were not Color
/// Blind or Number Blind. A clue must match a card in the hand, unless the variant has Empty Clues.
pub fn does_card_match_clue(
    variant: &Variant,
    clue_type: ClueType,
    value: i32,
    suit_index: usize,
    rank: i32,
) -> bool {
    let Some(suit) = variant.suits.get(suit_index) else {
        return false;
    };
    match clue_type {
        ClueType::Color => {
            let Some(color) = usize::try_from(value)
                .ok()
                .and_then(|i| variant.clue_colors.get(i))
            else {
                return false;
            };
            if variant.synesthesia
                && !suit.no_clue_ranks
                && (rank - MIN_RANK) % int(variant.clue_colors.len()) == value
            {
                return true;
            }
            if suit.all_clue_colors {
                return true;
            }
            if suit.no_clue_colors {
                return false;
            }
            if let Some(special) = variant.special_rank(rank) {
                if special.all_clue_colors {
                    return true;
                }
                if special.no_clue_colors {
                    return false;
                }
            }
            if suit.prism {
                return value
                    == if rank == START_CARD_RANK {
                        int(variant.clue_colors.len()) - 1
                    } else {
                        (rank - MIN_RANK) % int(variant.clue_colors.len())
                    };
            }
            suit.clue_colors.contains(color)
        }
        ClueType::Rank => {
            if suit.all_clue_ranks {
                return true;
            }
            if suit.no_clue_ranks {
                return false;
            }
            if variant.funnels {
                return rank <= value;
            }
            if variant.chimneys {
                return rank >= value;
            }
            if variant.odds_and_evens {
                // The odd clue touches the odd ranks and the even clue the even ones, but not a
                // start card.
                let odd = match value {
                    ODD_RANK_CLUE => true,
                    EVEN_RANK_CLUE => false,
                    _ => return false,
                };
                return (MIN_RANK..=MAX_RANK).contains(&rank) && (rank % 2 == 1) == odd;
            }
            if let Some(special) = variant.special_rank(rank) {
                if special.all_clue_ranks {
                    return true;
                }
                if special.no_clue_ranks {
                    return false;
                }
                if special.deceptive {
                    return value == variant.clue_ranks[suit_index % variant.clue_ranks.len()];
                }
            }
            rank == value
        }
    }
}
