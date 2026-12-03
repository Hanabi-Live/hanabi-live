import { describe, expect, test } from "bun:test";
import { getVariant } from "../gameData.ts";
import { getDefaultVariant } from "../recipeDeck.ts";
import { getTotalCardsInDeck } from "./deck.ts";

const DEFAULT_VARIANT = getDefaultVariant();

describe("getTotalCardsInDeck", () => {
  test("returns 50 for No Variant", () => {
    expect(getTotalCardsInDeck(DEFAULT_VARIANT)).toBe(50);
  });

  test.each([
    [3, 30],
    [4, 40],
    [6, 60],
  ])("counts cards for %i suits", (suits, cards) => {
    const variant = getVariant(`${suits} Suits`);
    expect(getTotalCardsInDeck(variant)).toBe(cards);
  });

  test.each([
    ["Black", 45],
    ["Black (6 Suits)", 55],
  ])("counts cards for %s", (name, cards) => {
    const blackVariant = getVariant(name);
    expect(getTotalCardsInDeck(blackVariant)).toBe(cards);
  });

  test.each([
    ["Up or Down", 45],
    ["Up or Down (6 Suits)", 54],
  ])("counts cards for %s", (name, cards) => {
    const upOrDownVariant = getVariant(name);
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
    const blackAndDarkOrange = getVariant("Black & Dark Orange (6 Suits)");
    const scarceAndCriticalFours = getVariant(
      "Critical Fours & Scarce Ones (6 Suits)",
    );

    expect(getTotalCardsInDeck(blackAndDarkOrange)).toBe(50);
    expect(getTotalCardsInDeck(scarceAndCriticalFours)).toBe(48);
  });
});
