import { describe, expect, test } from "bun:test";
import { getVariantByRecipe } from "../gameData.ts";
import { getDefaultVariant } from "../recipeDeck.ts";
import { getTotalCardsInDeck } from "./deck.ts";

const DEFAULT_VARIANT = getDefaultVariant();

describe("getTotalCardsInDeck", () => {
  test("returns 50 for No Variant", () => {
    expect(getTotalCardsInDeck(DEFAULT_VARIANT)).toBe(50);
  });

  test.each([
    ["r-y-g", 30],
    ["r-y-g-b", 40],
    ["r-y-g-b-p-t", 60],
  ])("counts cards for %s", (recipe, cards) => {
    const variant = getVariantByRecipe(recipe);
    expect(getTotalCardsInDeck(variant)).toBe(cards);
  });

  test.each([
    ["r-y-g-b-bk", 45],
    ["r-y-g-b-p-bk", 55],
  ])("counts cards for %s", (recipe, cards) => {
    const blackVariant = getVariantByRecipe(recipe);
    expect(getTotalCardsInDeck(blackVariant)).toBe(cards);
  });

  test.each([
    ["r-y-g-b-p_updown", 45],
    ["r-y-g-b-p-t_updown", 54],
  ])("counts cards for %s", (recipe, cards) => {
    const upOrDownVariant = getVariantByRecipe(recipe);
    expect(getTotalCardsInDeck(upOrDownVariant)).toBe(cards);
  });

  test("counts both reductions from Scarce Ones and Critical Fours", () => {
    const combinedVariant = {
      ...DEFAULT_VARIANT,
      scarceOnes: true,
      criticalRanks: [4],
    } as const;

    expect(getTotalCardsInDeck(combinedVariant)).toBe(40);
  });

  test("counts one copy of each critical rank", () => {
    const criticalTwosAndFours = {
      ...DEFAULT_VARIANT,
      criticalRanks: [2, 4],
    } as const;

    expect(getTotalCardsInDeck(criticalTwosAndFours)).toBe(40);
  });

  test("counts one more copy of each abundant rank", () => {
    const abundantOnesAndFives = {
      ...DEFAULT_VARIANT,
      abundantRanks: [1, 5],
    } as const;

    expect(getTotalCardsInDeck(abundantOnesAndFives)).toBe(60);
  });

  test("counts both missing Double Darks", () => {
    const blackAndDarkOrange = getVariantByRecipe("r-y-g-b-bk-or.dark");
    const scarceAndCriticalFours = getVariantByRecipe(
      "r-y-g-b-p-t_4crit_1scarce",
    );

    expect(getTotalCardsInDeck(blackAndDarkOrange)).toBe(50);
    expect(getTotalCardsInDeck(scarceAndCriticalFours)).toBe(48);
  });
});
