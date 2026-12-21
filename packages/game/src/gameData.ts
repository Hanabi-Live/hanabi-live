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
const variantsByRecipe = new Map<string, Variant>();

/** The rules that built each variant that `addVariant` added, as JSON, by the variant's recipe. */
const rulesByRecipe = new Map<string, string>();

/** Adds a variant, in the place of the variant with the same recipe. */
function register(variant: Variant) {
  variantsByRecipe.set(variant.recipe, variant);
  rulesByRecipe.delete(variant.recipe);
}

/**
 * Builds a variant from the rules that the server sends, and adds it to the variants that
 * `getVariantByRecipe` finds. It takes the place of the variant with the same recipe. When the
 * server sends the same rules again, the variant stays the same object, so that the screens that
 * find their parts by its suits still find them.
 */
export function addVariant(rules: VariantRules): Variant {
  const { recipe } = rules.variant;
  const rulesJson = JSON.stringify(rules);
  const existing = variantsByRecipe.get(recipe);
  if (existing !== undefined && rulesByRecipe.get(recipe) === rulesJson) {
    return existing;
  }

  const colors = colorsInit(rules.colors);
  const suits = suitsInit(colors, rules.suits);
  const variant = createVariant(
    colors,
    suits,
    rules.variant,
    rules.variant.id,
    recipe,
  );
  register(variant);
  rulesByRecipe.set(recipe, rulesJson);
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
  assertDefined(suit, `Failed to find the "${suitName}" suit in "SUITS_MAP".`);

  return suit;
}

/** The variant of a game, from its metadata or from other data that has its options. */
export function getMetadataVariant(metadata: {
  readonly options: { readonly variantRecipe: string };
}): Variant {
  return getVariantByRecipe(metadata.options.variantRecipe);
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
