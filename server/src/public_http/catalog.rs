use hanabi_protocol::{VariantList, VariantListEntry};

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
