import { COLORS_MAP, SUITS_MAP } from "./gameData.ts";
import {
  DEFAULT_VARIANT_ID,
  RECIPE_MODIFIER_SEPARATOR,
  RECIPE_SUIT_FLAG_SEPARATOR,
  RECIPE_SUIT_SEPARATOR,
  SUIT_REVERSED_SUFFIX,
  suitFlagSchema,
} from "./generated/protocol.ts";
import type { Suit } from "./interfaces/Suit.ts";
import type { Variant } from "./interfaces/Variant.ts";
import { createVariant } from "./variantsInit.ts";

let suitsById: ReadonlyMap<string, Suit> | undefined;

/** The suits that are not reversed, by their IDs in recipes, such as "ra.dark" for Dark Rainbow. */
function getSuitsById(): ReadonlyMap<string, Suit> {
  suitsById ??= new Map(
    [...SUITS_MAP.values()]
      .filter((suit) => !suit.reversed)
      .map((suit) => [suit.id, suit]),
  );
  return suitsById;
}

/**
 * A variant with the suits of a recipe, for drawing its cards, such as on a profile page. It leaves
 * out the recipe's rules, such as a special rank. Only the server knows the variants and their
 * rules, so a game reads its variant from the rules that the server sends.
 */
export function getRecipeDeck(recipe: string): Variant {
  const [suitsText = ""] = recipe.split(RECIPE_MODIFIER_SEPARATOR);
  const suits = suitsText.split(RECIPE_SUIT_SEPARATOR).map((text) => {
    const [id = "", ...flags] = text.split(RECIPE_SUIT_FLAG_SEPARATOR);
    const dark = flags.includes(suitFlagSchema.enum.dark);
    const key = dark
      ? `${id}${RECIPE_SUIT_FLAG_SEPARATOR}${suitFlagSchema.enum.dark}`
      : id;
    const suit = getSuitsById().get(key);
    if (suit === undefined) {
      throw new Error(`There is no suit with the ID "${key}".`);
    }
    return flags.includes(suitFlagSchema.enum.rev)
      ? `${suit.name}${SUIT_REVERSED_SUFFIX}`
      : suit.name;
  });
  return createVariant(
    COLORS_MAP,
    SUITS_MAP,
    {
      name: recipe,
      suits,
    },
    DEFAULT_VARIANT_ID,
    recipe,
  );
}
