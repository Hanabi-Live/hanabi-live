import { assertDefined } from "complete-common";
import { colorsInit } from "./colorsInit.ts";
import type { Suit } from "./interfaces/Suit.ts";
import type { Variant } from "./interfaces/Variant.ts";
import type { VariantJson } from "./interfaces/VariantJson.ts";
import type { VariantRules } from "./interfaces/VariantRules.ts";
import { suitsInit } from "./suitsInit.ts";
import { createVariant } from "./variantsInit.ts";

/** Indexed by color name. */
export const COLORS_MAP = colorsInit();

/** Indexed by suit name. */
export const SUITS_MAP = suitsInit(COLORS_MAP);

/**
 * The variants that the client knows: the ones whose rules the server sent. The game library has no
 * catalog, because the server creates variants.
 */
const variantsByName = new Map<string, Variant>();
const variantsByRecipe = new Map<string, Variant>();

/** Adds a variant, in the place of the variant with the same recipe. */
function register(variant: Variant) {
  const previous = variantsByRecipe.get(variant.recipe);
  if (previous !== undefined) {
    variantsByName.delete(previous.name);
  }
  variantsByRecipe.set(variant.recipe, variant);
  variantsByName.set(variant.name, variant);
}

/**
 * Builds a variant from the rules that the server sends, and adds it to the variants that
 * `getVariant` and `getVariantByRecipe` find. It takes the place of the variant with the same
 * recipe.
 */
export function addVariant(rules: VariantRules): Variant {
  const colors = colorsInit(rules.colors);
  const suits = suitsInit(colors, rules.suits);
  const variant = createVariant(
    colors,
    suits,
    rules.variant,
    rules.variant.id,
    rules.variant.recipe,
  );
  register(variant);
  return variant;
}

/**
 * Adds variants whose suits and colors are the library's own, such as the entries of the server's
 * catalog for tests.
 */
export function addCatalogVariants(entries: readonly VariantJson[]): void {
  for (const entry of entries) {
    register(
      createVariant(COLORS_MAP, SUITS_MAP, entry, entry.id, entry.recipe),
    );
  }
}

export function getSuit(suitName: string): Suit {
  const suit = SUITS_MAP.get(suitName);
  assertDefined(
    suit,
    `Failed to find the "${suitName}" suit in the "SUITS" map.`,
  );

  return suit;
}

export function getVariant(variantName: string): Variant {
  const variant = variantsByName.get(variantName);
  assertDefined(
    variant,
    `Failed to find the "${variantName}" variant in the "VARIANTS" map.`,
  );

  return variant;
}

/** The variant with this recipe, which must be in its canonical order, as the server sends it. */
export function getVariantByRecipe(recipe: string): Variant {
  const variant = variantsByRecipe.get(recipe);
  assertDefined(
    variant,
    `Failed to find the variant with the recipe "${recipe}".`,
  );

  return variant;
}
