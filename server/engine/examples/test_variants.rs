//! Prints the catalog entries of the variants that the TypeScript tests use, as JSON: each curated
//! variant, and each recipe of `packages/game/test/variants.txt`. Only the engine turns a recipe
//! into its rules, so the tests read these entries. `scripts/dev/generate-test-variants.sh` writes
//! them to `packages/game/test/variants.json`.

use anyhow::Context;

/// The curated variants, which the lobby's tests show by their names.
const CURATED: &str = include_str!("../../../packages/data/src/json/curatedVariants.json");
/// The other recipes that the tests use.
const RECIPES: &str = include_str!("../../../packages/game/test/variants.txt");

fn main() -> anyhow::Result<()> {
    let groups: serde_json::Value = serde_json::from_str(CURATED)?;
    let curated = groups
        .as_array()
        .context("The curated variants are a list of groups.")?
        .iter()
        .flat_map(|group| group["recipes"].as_array().into_iter().flatten())
        .map(|recipe| recipe.as_str().context("A curated recipe is a string."))
        .collect::<anyhow::Result<Vec<_>>>()?;
    let mut recipes: Vec<&str> = Vec::new();
    for recipe in curated.into_iter().chain(RECIPES.lines()) {
        anyhow::ensure!(
            !recipes.contains(&recipe),
            "The recipe \"{recipe}\" is listed twice. Each curated variant is in the tests already."
        );
        recipes.push(recipe);
    }
    // A variant that the catalog does not have gets an ID as the server would give it.
    let mut next_id = u32::try_from(hanabi_engine::FIRST_CREATED_VARIANT_ID)?;
    let mut entries = Vec::with_capacity(recipes.len());
    for recipe in recipes {
        let rules = if let Some(variant) = hanabi_engine::find_variant_by_recipe(recipe)? {
            hanabi_engine::variant_rules(variant)?
        } else {
            let name = hanabi_engine::recipe_name(recipe)?;
            let variant = hanabi_engine::variant_from_recipe(recipe, next_id, &name)?;
            next_id += 1;
            hanabi_engine::variant_rules(&variant)?
        };
        entries.push(rules.variant);
    }
    println!("{}", serde_json::to_string(&entries)?);
    Ok(())
}
