import { describe, expect, test } from "bun:test";
import { getVariantByRecipe } from "../../gameData.ts";
import { getDefaultVariant } from "../../recipeDeck.ts";
import { hasReversedSuits } from "./variantIdentity.ts";

const DEFAULT_VARIANT = getDefaultVariant();

describe("hasReversedSuits", () => {
  test("returns false for No Variant", () => {
    expect(hasReversedSuits(DEFAULT_VARIANT)).toBe(false);
  });

  test.each(["r-y-g.rev", "r-y-g-b.rev", "r-y-g-b-p.rev", "r-y-g-b-p-t.rev"])(
    "returns true for %s",
    (recipe) => {
      const reversedVariant = getVariantByRecipe(recipe);
      expect(hasReversedSuits(reversedVariant)).toBe(true);
    },
  );

  test.each([
    "r-y-wh.rev",
    "r-y-g-wh.rev",
    "r-y-g-b-wh.rev",
    "r-y-g-b-p-wh.rev",
    "r-y-g-b-p_updown",
    "r-y-g-b-p-t_updown",
  ])("returns true for %s", (recipe) => {
    expect(hasReversedSuits(getVariantByRecipe(recipe))).toBe(true);
  });
});
