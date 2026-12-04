import { describe, expect, test } from "bun:test";
import { getVariantByRecipe } from "../../gameData.ts";
import type { CardState } from "../../interfaces/CardState.ts";
import type { Rank } from "../../types/Rank.ts";
import { getCardCounts } from "../deck.ts";
import {
  sudokuGetMaxScorePerStack,
  sudokuIsCardCritical,
  sudokuIsCardNeededForMaxScore,
  sudokuWalkUpAll,
} from "./sudoku.ts";

describe("sudokuWalkUpAll5", () => {
  const variant = getVariantByRecipe("r-y-g-b-p_sudoku");
  test("Handles single discarded 1", () => {
    const allDiscardedSet = new Set<Rank>([1]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([0, 4, 3, 2, 1]);
  });

  test("Handles single discarded 2", () => {
    const allDiscardedSet = new Set<Rank>([2]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([1, 0, 4, 3, 2]);
  });

  test("Handles single discarded 3", () => {
    const allDiscardedSet = new Set<Rank>([3]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([2, 1, 0, 4, 3]);
  });

  test("Handles single discarded 4", () => {
    const allDiscardedSet = new Set<Rank>([4]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([3, 2, 1, 0, 4]);
  });

  test("Handles single discarded 5", () => {
    const allDiscardedSet = new Set<Rank>([5]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([4, 3, 2, 1, 0]);
  });

  test("Handles discarded 2 and 5", () => {
    const allDiscardedSet = new Set<Rank>([2, 5]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([1, 0, 2, 1, 0]);
  });

  test("Handles discarded 1 and 4", () => {
    const allDiscardedSet = new Set<Rank>([1, 4]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([0, 2, 1, 0, 1]);
  });

  test("Handles discarded 1, 2, and 5", () => {
    const allDiscardedSet = new Set<Rank>([1, 2, 5]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([0, 0, 2, 1, 0]);
  });

  test("Gives a score for each rank when there are fewer suits than ranks", () => {
    const fourSuits = {
      ...variant,
      suits: variant.suits.slice(0, 4),
    };
    const { maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      new Set<Rank>(),
      fourSuits,
    );
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([5, 5, 5, 5, 5]);
  });
});

describe("sudokuWalkUpAll4", () => {
  const variant = getVariantByRecipe("r-y-g-b_sudoku");
  test("Handles single discarded 1", () => {
    const allDiscardedSet = new Set<Rank>([1]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([0, 3, 2, 1]);
  });

  test("Handles single discarded 2", () => {
    const allDiscardedSet = new Set<Rank>([2]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([1, 0, 3, 2]);
  });

  test("Handles single discarded 3", () => {
    const allDiscardedSet = new Set<Rank>([3]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([2, 1, 0, 3]);
  });

  test("Handles single discarded 4", () => {
    const allDiscardedSet = new Set<Rank>([4]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([3, 2, 1, 0]);
  });

  test("Handles discarded 2 and 4", () => {
    const allDiscardedSet = new Set<Rank>([2, 4]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([1, 0, 1, 0]);
  });

  test("Handles discarded 1 and 4", () => {
    const allDiscardedSet = new Set<Rank>([1, 4]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([0, 2, 1, 0]);
  });

  test("Handles discarded 1, 2, and 4", () => {
    const allDiscardedSet = new Set<Rank>([1, 2, 4]);
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );
    expect(allMax).toBe(false);
    expect(maxScoresForEachStartingValueOfSuit).toStrictEqual([0, 0, 1, 0]);
  });
});

describe("sudokuGetMaxScorePerStack", () => {
  const variant = getVariantByRecipe("r-y-g-b-p_sudoku");

  test("Gives one stack start to only one suit", () => {
    // Both red 4s and both yellow 4s are gone. Each suit would play 4 cards from a 5, but only one
    // of them can start there.
    const deck = [0, 1].flatMap((suitIndex) =>
      [0, 1].map(
        (copy) =>
          ({
            order: suitIndex * 2 + copy,
            suitIndex,
            rank: 4,
            location: "discard",
          }) as unknown as CardState,
      ),
    );
    const maxScorePerStack = sudokuGetMaxScorePerStack(
      deck,
      [undefined, undefined, undefined, undefined, undefined],
      variant,
      getCardCounts(variant),
    );
    const sum = maxScorePerStack.reduce((a, b) => a + b, 0);
    expect(sum).toBe(22);
  });
});

describe("sudokuIsCardNeededForMaxScore", () => {
  const variant = getVariantByRecipe("r-y-g-b-p_sudoku");

  test("Needs only the cards of a start that reaches the max score", () => {
    // Both red 2s and both red 4s are gone. Red reaches its max of 2 only from a 5, by playing the
    // 5 and then the 1. Starting at the 3 would give red 1 point and lower the max score.
    const deck = [2, 4].flatMap((rank) =>
      [0, 1].map(
        (copy) =>
          ({
            order: rank * 2 + copy,
            suitIndex: 0,
            rank,
            location: "discard",
          }) as unknown as CardState,
      ),
    );
    const needed = ([1, 3, 5] as const).map((rank) =>
      sudokuIsCardNeededForMaxScore(
        0,
        rank,
        deck,
        [undefined, undefined, undefined, undefined, undefined],
        variant,
        getCardCounts(variant),
      ),
    );
    expect(needed).toStrictEqual([true, false, true]);
  });
});

/** A deck with the discarded red cards: each rank, and how many of its copies. */
function redDiscards(
  copies: ReadonlyArray<readonly [rank: number, numCopies: number]>,
): readonly CardState[] {
  return copies.flatMap(([rank, numCopies]) =>
    Array.from(
      { length: numCopies },
      (_, copy) =>
        ({
          order: rank * 2 + copy,
          suitIndex: 0,
          rank,
          location: "discard",
        }) as unknown as CardState,
    ),
  );
}

describe("sudokuIsCardCritical", () => {
  const variant = getVariantByRecipe("r-y-g-b-p_sudoku");
  const starts = [
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ] as const;

  test("Does not mark a last copy that another start can do without", () => {
    // All red 1s, 3s, and 5s are gone, and one red 2 and one red 4. Red can play 1 card from the 2
    // or from the 4, so losing one of them does not lower the max score.
    const deck = redDiscards([
      [1, 2],
      [2, 1],
      [3, 2],
      [4, 1],
      [5, 2],
    ]);
    expect(
      sudokuIsCardCritical(0, 2, deck, starts, variant, getCardCounts(variant)),
    ).toBe(false);
    expect(
      sudokuIsCardCritical(0, 4, deck, starts, variant, getCardCounts(variant)),
    ).toBe(false);
  });

  test("Marks a last copy that every best start needs", () => {
    const deck = redDiscards([
      [1, 2],
      [2, 1],
      [3, 2],
      [4, 2],
      [5, 2],
    ]);
    expect(
      sudokuIsCardCritical(0, 2, deck, starts, variant, getCardCounts(variant)),
    ).toBe(true);
  });
});
