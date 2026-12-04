//! Prints the catalog entries of the variants that the TypeScript tests use, as JSON. Only the
//! engine turns a recipe into its rules, so the tests read these entries.
//! `scripts/dev/generate-test-variants.sh` writes them to `packages/game/test/testVariants.json`.

#[path = "../tests/support/test_variants.rs"]
#[expect(dead_code, reason = "Each test uses only some of the helpers.")]
mod test_variants;

fn main() -> anyhow::Result<()> {
    let entries = test_variants::test_variants()
        .iter()
        .map(|variant| Ok(hanabi_engine::variant_rules(variant)?.variant))
        .collect::<anyhow::Result<Vec<_>>>()?;
    println!("{}", serde_json::to_string(&entries)?);
    Ok(())
}
