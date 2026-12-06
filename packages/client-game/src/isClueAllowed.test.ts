import {
  getDefaultVariant,
  getVariantByRecipe,
  newRankClue,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { isClueAllowed } from "./isClueAllowed.ts";

const VARIANT = getDefaultVariant();

function isAllowed(numTouched: number, variant = VARIANT) {
  return isClueAllowed(
    {
      clue: newRankClue(1),
      numTouched,
      lastClueType: undefined,
    },
    variant,
  );
}

describe("isClueAllowed", () => {
  test("needs a clue to touch a card", () => {
    expect(isAllowed(0)).toBe(false);
    expect(isAllowed(2)).toBe(true);
  });

  test("allows a clue that touches nothing in an Empty Clues variant", () => {
    expect(
      isAllowed(0, {
        ...VARIANT,
        emptyClues: true,
      }),
    ).toBe(true);
  });

  test('refuses a clue of the same type as the last clue in "Alternating Clues" variants', () => {
    const variant = getVariantByRecipe("r-y-g-b-p_alt");
    function isAllowedAfter(lastClueType: "color" | "rank" | undefined) {
      return isClueAllowed(
        {
          clue: newRankClue(1),
          numTouched: 1,
          lastClueType,
        },
        variant,
      );
    }
    expect(isAllowedAfter("rank")).toBe(false);
    expect(isAllowedAfter("color")).toBe(true);
    expect(isAllowedAfter(undefined)).toBe(true);
  });
});
