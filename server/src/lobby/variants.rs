//! Which variant a recipe, an ID, or a name is.

use super::{Effect, refused};
use anyhow::Result;
use hanabi_engine::Variant;
use hanabi_protocol::{Score, VariantPreview, VariantPreviewRequest};

/// The variant that a name or the start of one names, in any case. An exact name comes first.
pub fn find_by_name(text: &str) -> Option<&'static Variant> {
    let text = text.trim().to_lowercase();
    let variants = hanabi_engine::every_variant();
    variants
        .iter()
        .find(|variant| variant.name.to_lowercase() == text)
        .or_else(|| {
            variants
                .iter()
                .find(|variant| variant.name.to_lowercase().starts_with(&text))
        })
        .copied()
}

/// The preview of a variant.
fn preview_of(variant: &Variant) -> Result<VariantPreview> {
    Ok(VariantPreview {
        name: variant.name.clone(),
        recipe: variant.recipe.clone(),
        max_score: Score::try_from(variant.max_score)?,
    })
}

pub fn preview(request: &VariantPreviewRequest) -> Result<Vec<Effect>> {
    match look_up(request)? {
        Ok(preview) => Ok(vec![Effect::Reply(
            hanabi_protocol::reply::VARIANT_PREVIEW.data(preview),
        )]),
        Err(message) => refused(message),
    }
}

/// The variant that a request names, or why there is none.
fn look_up(request: &VariantPreviewRequest) -> Result<Result<VariantPreview, String>> {
    let variant = match request {
        VariantPreviewRequest::Recipe { recipe } => {
            if let Some(variant) = hanabi_engine::find_variant_by_recipe(recipe).ok().flatten() {
                variant
            } else {
                // A recipe that no variant has. Its variant is created when a table uses it.
                let built = hanabi_engine::canonical_recipe(recipe).and_then(|recipe| {
                    let name = hanabi_engine::recipe_name(&recipe)?;
                    hanabi_engine::variant_from_recipe(&recipe, 0, &name)
                });
                return Ok(match built {
                    Ok(variant) => Ok(preview_of(&variant)?),
                    Err(error) => Err(format!("{error:#}")),
                });
            }
        }
        VariantPreviewRequest::Name { name } => match find_by_name(name) {
            Some(variant) => variant,
            None => {
                return Ok(Err(format!(
                    "There is no variant named \"{}\".",
                    name.trim()
                )));
            }
        },
    };
    Ok(Ok(preview_of(variant)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn preview(request: &VariantPreviewRequest) -> Result<VariantPreview, String> {
        look_up(request).unwrap()
    }

    #[test]
    fn previews_a_variant_by_its_recipe_or_its_name() {
        crate::accounts::test_support::test_variants::test_variants();
        let black = hanabi_engine::get_variant("Black (6 Suits)").unwrap();
        let reordered = VariantPreviewRequest::Recipe {
            recipe: "bk-r-y-g-b-p".into(),
        };
        assert_eq!(preview(&reordered).unwrap().name, black.name);
        let by_start = VariantPreviewRequest::Name {
            name: "black (6".into(),
        };
        assert_eq!(preview(&by_start).unwrap().name, black.name);
    }

    #[test]
    fn a_new_recipe_has_a_name() {
        let new = preview(&VariantPreviewRequest::Recipe {
            recipe: "r-y-g-b-wh-ra_2crit_nb".into(),
        })
        .unwrap();
        assert_eq!(
            new.name,
            "Critical Twos & Number Blind & Rainbow & White (6 Suits)"
        );
    }

    #[test]
    fn a_recipe_whose_parts_conflict_is_refused() {
        let conflict = preview(&VariantPreviewRequest::Recipe {
            recipe: "r-y-g-b-p_cm_nm".into(),
        });
        assert!(conflict.is_err(), "{conflict:?}");
    }
}
