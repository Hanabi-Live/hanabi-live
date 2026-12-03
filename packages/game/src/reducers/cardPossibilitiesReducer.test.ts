import { describe, expect, test } from "bun:test";
import { assertDefined } from "complete-common";
import { getVariantByRecipe } from "../gameData.ts";
import type { CardState } from "../interfaces/CardState.ts";
import { getDefaultMetadata } from "../metadata.ts";
import type { CardOrder } from "../types/CardOrder.ts";
import { newColorClue, newRankClue } from "../types/Clue.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import type { SuitRankTuple } from "../types/SuitRankTuple.ts";
import { cardPossibilitiesReducer } from "./cardPossibilitiesReducer.ts";
import { getInitialCardState } from "./initialStates/initialCardState.ts";

const NUM_PLAYERS = 3;
const DEFAULT_METADATA = getDefaultMetadata(NUM_PLAYERS);
const VARIANT = getVariantByRecipe(DEFAULT_METADATA.options.variantRecipe);
const DEFAULT_CARD = getInitialCardState(0 as CardOrder, VARIANT, NUM_PLAYERS);

const FIRST_CLUE_COLOR = VARIANT.clueColors[0];
assertDefined(
  FIRST_CLUE_COLOR,
  "Failed to get the first clue color of the default variant.",
);

const FIRST_CLUE_RANK = VARIANT.clueRanks[0];
assertDefined(
  FIRST_CLUE_RANK,
  "Failed to get the first clue rank of the default variant.",
);

// Count possible cards, respecting both clues and observations.
function countPossibleCards(state: CardState) {
  return state.possibleCardsForEmpathy.length;
}

function possibilities(possibleCardsFromClues: readonly SuitRankTuple[]) {
  const possibleSuitIndexes = new Set<SuitIndex>();
  const possibleRanks = new Set<Rank>();

  for (const [suitIndex, rank] of possibleCardsFromClues) {
    possibleSuitIndexes.add(suitIndex);
    possibleRanks.add(rank);
  }

  return {
    possibleSuitIndexes,
    possibleRanks,
  };
}

describe("cardPossibilitiesReducer", () => {
  test("applies a simple positive clue", () => {
    const red = newColorClue(FIRST_CLUE_COLOR);

    const newCard = cardPossibilitiesReducer(
      DEFAULT_CARD,
      red,
      true,
      DEFAULT_METADATA,
    );

    const { possibleSuitIndexes, possibleRanks } = possibilities(
      newCard.possibleCardsFromClues,
    );

    expect(possibleSuitIndexes.has(0)).toBe(true);
    expect(possibleSuitIndexes.size).toBe(1);
    expect(possibleRanks.size).toBe(5);

    // This card can only be red.
    expect(countPossibleCards(newCard)).toBe(5);
  });

  test("applies a simple negative clue", () => {
    const red = newColorClue(FIRST_CLUE_COLOR);

    const newCard = cardPossibilitiesReducer(
      DEFAULT_CARD,
      red,
      false,
      DEFAULT_METADATA,
    );

    const { possibleSuitIndexes, possibleRanks } = possibilities(
      newCard.possibleCardsFromClues,
    );

    expect(possibleSuitIndexes.has(0)).toBe(false);
    expect(possibleSuitIndexes.size).toBe(4);
    expect(possibleRanks.size).toBe(5);

    // This card can be any color except red.
    expect(countPossibleCards(newCard)).toBe(20);
  });

  test("removes possibilities based on previous rank and color clues", () => {
    const metadata = getDefaultMetadata(
      NUM_PLAYERS,
      "Rainbow-Ones & Brown (6 Suits)",
    );
    const rainbowOnesAndBrown = getVariantByRecipe(
      metadata.options.variantRecipe,
    );

    const redClue = newColorClue(FIRST_CLUE_COLOR);
    const oneClue = newRankClue(FIRST_CLUE_RANK);

    let card = getInitialCardState(
      0 as CardOrder,
      rainbowOnesAndBrown,
      NUM_PLAYERS,
    );
    card = cardPossibilitiesReducer(card, redClue, true, metadata);
    card = cardPossibilitiesReducer(card, oneClue, false, metadata);

    const { possibleSuitIndexes } = possibilities(card.possibleCardsFromClues);
    // A card with positive red and negative one cannot be yellow.
    expect(possibleSuitIndexes.has(1)).toBe(false);
  });

  test("records a positive clue on a card that the clues already pin down", () => {
    // Negative clues pin the card down to the first suit and the first rank.
    let card = DEFAULT_CARD;
    for (const color of VARIANT.clueColors.slice(1)) {
      card = cardPossibilitiesReducer(
        card,
        newColorClue(color),
        false,
        DEFAULT_METADATA,
      );
    }
    for (const rank of VARIANT.clueRanks.slice(1)) {
      card = cardPossibilitiesReducer(
        card,
        newRankClue(rank),
        false,
        DEFAULT_METADATA,
      );
    }
    expect(card.possibleCardsFromClues).toHaveLength(1);

    card = cardPossibilitiesReducer(
      card,
      newColorClue(FIRST_CLUE_COLOR),
      true,
      DEFAULT_METADATA,
    );
    card = cardPossibilitiesReducer(
      card,
      newRankClue(FIRST_CLUE_RANK),
      true,
      DEFAULT_METADATA,
    );
    expect(card.positiveColorClues).toEqual([FIRST_CLUE_COLOR]);
    expect(card.positiveRankClues).toEqual([FIRST_CLUE_RANK]);
  });
});
