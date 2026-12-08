import { describe, expect, test } from "bun:test";
import { assertDefined } from "complete-common";
import { getVariantByRecipe } from "../gameData.ts";
import { newColorClue, newRankClue } from "../types/Clue.ts";
import {
  doesCardMatchClue,
  isCardTouchedByClue,
  isCardTouchedByClueColor,
} from "./clues.ts";

describe("isCardTouchedByClueColor", () => {
  test("touches White but not Null by rank in Synesthesia", () => {
    for (const [recipe, suitName, touched] of [
      ["r-y-g-b-wh_syn", "White", true],
      ["r-y-g-b-nu_syn", "Null", false],
    ] as const) {
      const variant = getVariantByRecipe(recipe);
      const suit = variant.suits.at(-1);
      const green = variant.clueColors[2];
      assertDefined(suit, "Failed to get the last suit.");
      assertDefined(green, "Failed to get the third clue color.");
      expect(suit.name).toBe(suitName);
      expect(green.name).toBe("Green");
      expect(isCardTouchedByClueColor(variant, green, suit, 3)).toBe(touched);
      expect(isCardTouchedByClueColor(variant, green, suit, 2)).toBe(false);
    }
  });
});

describe("doesCardMatchClue", () => {
  test("matches the clues that a Totally Blind variant does not let touch", () => {
    const variant = getVariantByRecipe("r-y-g-b-p_cb_nb");
    const [red, yellow] = variant.clueColors;
    assertDefined(red, "Failed to get the first clue color.");
    assertDefined(yellow, "Failed to get the second clue color.");
    for (const [clue, matches] of [
      [newColorClue(red), true],
      [newColorClue(yellow), false],
      [newRankClue(1), true],
      [newRankClue(2), false],
    ] as const) {
      expect(doesCardMatchClue(variant, clue, 0, 1)).toBe(matches);
      expect(isCardTouchedByClue(variant, clue, 0, 1)).toBe(false);
    }
  });
});
