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
    "Purple Reversed",
    "Teal Reversed (6 Suits)",
  ])("returns true for %s", (name) => {
    const reversedVariant = getVariant(name);
    expect(hasReversedSuits(reversedVariant)).toBe(true);
  });

  test.each([
    "White Reversed (3 Suits)",
    "White Reversed (4 Suits)",
    "White Reversed",
    "White Reversed (6 Suits)",
    "Up or Down",
    "Up or Down (6 Suits)",
  ])("returns true for %s", (name) => {
    expect(hasReversedSuits(getVariant(name))).toBe(true);
  });
});
