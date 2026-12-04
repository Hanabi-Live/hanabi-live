import { describe, expect, test } from "bun:test";
import { getVariantByRecipe } from "../gameData.ts";
import type { CardState } from "../interfaces/CardState.ts";
import { getDefaultMetadata } from "../metadata.ts";
import { getDefaultVariant } from "../recipeDeck.ts";
import { getInitialGameState } from "../reducers/initialStates/initialGameState.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import {
  getCardCounts,
  getDiscardHelpers,
  getTotalCardsInDeck,
} from "./deck.ts";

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

describe("a deck with other cards than its variant", () => {
  // The deck has a third red 4 instead of the red 5.
  const deckCards = getCardCounts(DEFAULT_VARIANT).flatMap(
    (counts, suitIndex) =>
      counts.flatMap((count, rank) =>
        Array.from({ length: count }, () => ({
          suitIndex,
          rank: suitIndex === 0 && rank === 5 ? 4 : rank,
        })),
      ),
  );
  const metadata = {
    ...getDefaultMetadata(2),
    cardCounts: getCardCounts(DEFAULT_VARIANT, deckCards),
  };
  const redSuitIndex = 0 as SuitIndex;

  test("starts with the max score that the deck allows", () => {
    const gameState = getInitialGameState(metadata);
    expect(gameState.stats.maxScore).toBe(DEFAULT_VARIANT.maxScore - 1);
    expect(gameState.stats.maxScorePerStack[redSuitIndex]).toBe(4);
  });

  test("counts the copies of a card from the deck", () => {
    const discardedRedFour = {
      suitIndex: redSuitIndex,
      rank: 4,
      location: "discard",
    } as unknown as CardState;
    const { isLastCopy } = getDiscardHelpers(metadata.cardCounts, [
      discardedRedFour,
    ]);
    expect(isLastCopy(redSuitIndex, 4)).toBe(false);
  });
});
