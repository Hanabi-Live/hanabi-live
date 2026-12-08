import { expect, test } from "bun:test";
import { addVariant, getVariantByRecipe } from "./gameData.ts";
import type { VariantRules } from "./interfaces/VariantRules.ts";
import colorsJson from "./json/colors.json" with { type: "json" };
import suitsJson from "./json/suits.json" with { type: "json" };
import type { VariantId } from "./types/VariantId.ts";

// The server sends the rules of a variant again, such as when the table of a replay that is still
// open returns to its pre-game. The classic screen finds the parts of the table by the variant's
// suits, so the suits must stay the same objects.
test("keeps the variant when the server sends the same rules again", () => {
  const suitNames: readonly string[] = [
    "Red",
    "Yellow",
    "Green",
    "Blue",
    "Purple",
  ];
  const rules = {
    variant: {
      id: 0 as VariantId,
      recipe: "r-y-g-b-p",
      name: "No Variant",
      suits: suitNames,
    },
    suits: suitsJson.filter((suit) => suitNames.includes(suit.name)),
    colors: colorsJson,
  } as VariantRules;

  const variant = addVariant(rules);
  expect(addVariant(rules)).toBe(variant);
  expect(getVariantByRecipe(rules.variant.recipe).suits[0]).toBe(
    variant.suits[0],
  );
});
