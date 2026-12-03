import { describe, expect, test } from "bun:test";
import { getVariant } from "../../gameData.ts";
import { getDefaultVariant } from "../../recipeDeck.ts";
import { hasReversedSuits } from "./variantIdentity.ts";

const DEFAULT_VARIANT = getDefaultVariant();

describe("hasReversedSuits", () => {
  test("returns false for No Variant", () => {
    expect(hasReversedSuits(DEFAULT_VARIANT)).toBe(false);
  });

  test.each([
    "Blue Reversed (3 Suits)",
    "Blue Reversed (4 Suits)",
    "Purple Reversed (5 Suits)",
    "Teal Reversed (6 Suits)",
  ])("returns true for %s", (name) => {
    const reversedVariant = getVariant(name);
    expect(hasReversedSuits(reversedVariant)).toBe(true);
  });

  test.each([3, 4, 5, 6])("returns true for White Reversed (%i Suits)", (n) => {
    const whiteReversedVariant = getVariant(`White Reversed (${n} Suits)`);
    expect(hasReversedSuits(whiteReversedVariant)).toBe(true);
  });

  test.each([5, 6])("returns true for Up or Down (%i Suits)", (n) => {
    const upOrDownVariant = getVariant(`Up or Down (${n} Suits)`);
    expect(hasReversedSuits(upOrDownVariant)).toBe(true);
  });
});
