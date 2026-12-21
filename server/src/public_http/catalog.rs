use hanabi_engine::Variant;
use hanabi_protocol::{VariantList, VariantListEntry};

// Metadata only: deck construction and card counts belong to the engine adapter.
pub(super) fn variant(id: i64) -> Option<&'static Variant> {
    let id = u32::try_from(id).ok()?;
    hanabi_engine::get_variant_by_id(id).ok()
}
pub(super) fn list() -> anyhow::Result<VariantList> {
    Ok(VariantList(
        hanabi_engine::every_variant()?
            .into_iter()
            .map(|v| VariantListEntry {
                name: v.name.clone(),
                recipe: v.recipe.clone(),
            })
            .collect(),
    ))
}
