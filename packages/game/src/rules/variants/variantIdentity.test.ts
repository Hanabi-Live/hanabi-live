import { describe, expect, test } from "bun:test";
import { getVariantByRecipe } from "../../gameData.ts";
import { getDefaultVariant } from "../../recipeDeck.ts";
import { hasReversedSuits, isCardInverted } from "./variantIdentity.ts";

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

describe("isCardInverted", () => {
  test("inverts only the 1s of Orange-Ones", () => {
    const variant = getVariantByRecipe("r-y-g-b-p_1or");
    expect(variant.hasInverted).toBe(true);
    expect(isCardInverted(variant, 0, 1)).toBe(true);
    expect(isCardInverted(variant, 4, 1)).toBe(true);
    expect(isCardInverted(variant, 0, 2)).toBe(false);
  });

  test("inverts every card of the Orange suit", () => {
    const variant = getVariantByRecipe("r-y-g-b-or");
    expect(isCardInverted(variant, 4, 3)).toBe(true);
    expect(isCardInverted(variant, 0, 3)).toBe(false);
  });
});
