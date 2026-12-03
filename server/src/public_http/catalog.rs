use hanabi_engine::Variant;
use hanabi_protocol::{PublicVariant, PublicVariants, VariantList, VariantListEntry};

// Metadata only: deck construction and card counts belong to the engine adapter.
/// The catalog's variants, without the ones that the server created. The pages that measure how
/// much of the catalog a player finished use these.
pub(super) fn variants() -> &'static [Variant] {
    hanabi_engine::variants()
}
pub(super) fn variant(id: i64) -> Option<&'static Variant> {
    let id = u32::try_from(id).ok()?;
    hanabi_engine::get_variant_by_id(id).ok()
}
pub(super) fn list() -> VariantList {
    VariantList(
        hanabi_engine::every_variant()
            .into_iter()
            .map(|v| {
                let entry = VariantListEntry {
                    name: v.name.clone(),
                    recipe: v.recipe.clone(),
                };
                (v.id.to_string(), entry)
            })
            .collect(),
    )
}
pub(super) fn metadata() -> PublicVariants {
    PublicVariants(
        hanabi_engine::every_variant()
            .into_iter()
            .map(|v| {
                let variant = PublicVariant {
                    name: v.name.clone(),
                    // The catalog names each reversed suit by its suit's name with this suffix.
                    suits: v
                        .suits
                        .iter()
                        .map(|suit| {
                            if suit.reversed {
                                format!("{}{}", suit.name, hanabi_protocol::SUIT_REVERSED_SUFFIX)
                            } else {
                                suit.name.clone()
                            }
                        })
                        .collect(),
                    stack_size: hanabi_protocol::StackSize::new(v.stack_size)
                        .expect("catalog stack size"),
                    max_score: hanabi_protocol::Score::new(v.max_score).expect("catalog max score"),
                };
                (v.id.to_string(), variant)
            })
            .collect(),
    )
}
