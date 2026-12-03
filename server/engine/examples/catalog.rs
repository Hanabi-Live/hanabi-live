//! Prints the test variants, and the rules that clients build each one from, as JSON. A test
//! compares them with the game library's.

#[path = "../tests/support/test_variants.rs"]
#[expect(dead_code, reason = "Each test uses only some of the helpers.")]
mod test_variants;

fn main() -> anyhow::Result<()> {
    let variants = test_variants::test_variants();
    let rules = variants
        .iter()
        .map(|variant| hanabi_engine::variant_rules(variant))
        .collect::<anyhow::Result<Vec<_>>>()?;
    println!(
        "{}",
        serde_json::json!({
            "variants": variants,
            "rules": rules,
        })
    );
    Ok(())
}
