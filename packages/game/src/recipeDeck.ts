import { COLORS_MAP, SUITS_MAP } from "./gameData.ts";
import {
  DEFAULT_VARIANT_ID,
  DEFAULT_VARIANT_NAME,
  DEFAULT_VARIANT_RECIPE,
  RECIPE_SUIT_FLAG_SEPARATOR,
  SUIT_INVERTED_SUFFIX,
  SUIT_REVERSED_SUFFIX,
  suitFlagSchema,
} from "./generated/protocol.ts";
import type { Suit } from "./interfaces/Suit.ts";
import type { Variant } from "./interfaces/Variant.ts";
import type { RecipeSuit, SuitFlag } from "./recipe.ts";
import { parseRecipe } from "./recipe.ts";
import type { VariantId } from "./types/VariantId.ts";
import { createVariant } from "./variantsInit.ts";

let suitsById: ReadonlyMap<string, Suit> | undefined;

/** The suits that are not reversed, by their IDs in recipes, such as "ra.dark" for Dark Rainbow. */
export function getSuitsById(): ReadonlyMap<string, Suit> {
  suitsById ??= new Map(
    [...SUITS_MAP.values()]
      .filter((suit) => !suit.reversed)
      .map((suit) => [suit.id, suit]),
  );
  return suitsById;
}

/**
 * The ID of a suit of a recipe in `getSuitsById`, which names a dark suit by its flag, such as
 * "ra.dark" for Dark Rainbow.
 */
export function getRecipeSuitKey(suit: RecipeSuit): string {
  return suit.flags.includes(suitFlagSchema.enum.dark)
    ? `${suit.id}${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`
    : suit.id;
}

/**
 * The suit of a recipe that a key of `getSuitsById` names, with these other flags, such as "ra" and
 * the flag `dark` for "ra.dark". The reverse of `getRecipeSuitKey`.
 */
export function getKeyRecipeSuit(
  key: string,
  flags: readonly SuitFlag[] = [],
): RecipeSuit {
  const darkSuffix = `${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`;
  const dark = key.endsWith(darkSuffix);
  return {
    id: dark ? key.slice(0, -darkSuffix.length) : key,
    flags: [
      ...(dark ? [suitFlagSchema.enum.dark] : []),
      ...flags.filter((flag) => flag !== suitFlagSchema.enum.dark),
    ],
  };
}

/**
 * What follows the name of a suit with these flags of a recipe, such as " Inverted Reversed" for
 * `ra.inv.rev`.
 */
export function getSuitFlagsSuffix(flags: readonly string[]): string {
  return [
    flags.includes(suitFlagSchema.enum.inv) ? SUIT_INVERTED_SUFFIX : "",
    flags.includes(suitFlagSchema.enum.rev) ? SUIT_REVERSED_SUFFIX : "",
  ].join("");
}

/**
 * A variant with the suits of a recipe, for drawing its cards, such as on a profile page. It leaves
 * out the recipe's rules, such as a special rank. Only the server knows the variants and their
 * rules, so a game reads its variant from the rules that the server sends.
 */
export function getRecipeDeck(recipe: string): Variant {
  return createVariantOfSuits(recipe, recipe, DEFAULT_VARIANT_ID);
}

/**
 * The default variant, which a game shows before the server sends its variant. It has no rules
 * other than its suits, so the suits of its recipe make all of it.
 */
export function getDefaultVariant(): Variant {
  return createVariantOfSuits(
    DEFAULT_VARIANT_RECIPE,
    DEFAULT_VARIANT_NAME,
    DEFAULT_VARIANT_ID,
  );
}

function createVariantOfSuits(
  recipe: string,
  name: string,
  id: VariantId,
): Variant {
  const suits = parseRecipe(recipe).suits.map((recipeSuit) => {
    const key = getRecipeSuitKey(recipeSuit);
    const suit = getSuitsById().get(key);
    if (suit === undefined) {
      throw new Error(`There is no suit with the ID "${key}".`);
    }
    return `${suit.name}${getSuitFlagsSuffix(recipeSuit.flags)}`;
  });
  return createVariant(
    COLORS_MAP,
    SUITS_MAP,
    {
      name,
      suits,
    },
    id,
    recipe,
  );
}
