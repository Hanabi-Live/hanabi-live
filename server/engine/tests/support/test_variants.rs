//! The variants that the tests use. The engine knows only "No Variant" until a variant is added, as
//! the server adds the variants of its database, so the tests add the ones that they use.

use anyhow::{Context, Result, ensure};
use hanabi_engine::Variant;
use std::sync::{Mutex, OnceLock};

/// The curated variants, which the lobby's tests show by their names.
const CURATED: &str = include_str!("../../../../packages/data/src/json/curatedVariants.json");
/// The other recipes that the tests use.
const RECIPES: &str = include_str!("../../../../packages/game/test/variants.txt");

/// The test recipes: the curated ones, then the others.
fn test_recipes() -> Result<Vec<String>> {
    let groups: serde_json::Value = serde_json::from_str(CURATED)?;
    let curated = groups
        .as_array()
        .context("The curated variants are a list of groups.")?
        .iter()
        .flat_map(|group| group["recipes"].as_array().into_iter().flatten())
        .map(|recipe| {
            recipe
                .as_str()
                .map(str::to_owned)
                .context("A curated recipe is a string.")
        })
        .collect::<Result<Vec<_>>>()?;
    let mut recipes: Vec<String> = Vec::new();
    for recipe in curated
        .into_iter()
        .chain(RECIPES.lines().map(str::to_owned))
    {
        ensure!(
            !recipes.contains(&recipe),
            "The recipe \"{recipe}\" is listed twice. Each curated variant is in the tests already."
        );
        recipes.push(recipe);
    }
    Ok(recipes)
}

/// The variant of a recipe. A recipe that no variant has gets the next free ID after "No Variant",
/// as the server would give it. Tests that add a variant with an ID of their own use IDs far above
/// these.
pub fn variant(recipe: &str) -> &'static Variant {
    // One addition at a time, so that two tests never take the same ID.
    static NEXT_ID: Mutex<u32> = Mutex::new(hanabi_protocol::DEFAULT_VARIANT_ID.get() + 1);
    let mut next_id = NEXT_ID
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(variant) = hanabi_engine::find_variant_by_recipe(recipe).expect("a recipe") {
        return variant;
    }
    let recipe = hanabi_engine::canonical_recipe(recipe).expect("a recipe");
    while hanabi_engine::get_variant_by_id(*next_id).is_ok() {
        *next_id += 1;
    }
    let id = *next_id;
    let name = hanabi_engine::recipe_name(&recipe).expect("a recipe has a name");
    hanabi_engine::variant_from_recipe(&recipe, id, &name)
        .and_then(hanabi_engine::add_variant)
        .unwrap_or_else(|error| panic!("{recipe}: {error:#}"))
}

/// The name of a recipe's variant, for the options of a game.
pub fn name(recipe: &str) -> String {
    variant(recipe).name.clone()
}

/// Adds each curated variant and each recipe of `packages/game/test/variants.txt` once, and returns
/// them in that order.
pub fn test_variants() -> &'static [&'static Variant] {
    static VARIANTS: OnceLock<Vec<&'static Variant>> = OnceLock::new();
    VARIANTS.get_or_init(|| {
        test_recipes()
            .expect("the test recipes")
            .iter()
            .map(|recipe| variant(recipe))
            .collect()
    })
}
