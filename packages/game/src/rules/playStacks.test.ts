import { describe, expect, test } from "bun:test";
import type { Tuple } from "complete-common";
import { iRange, newArray } from "complete-common";
import { StackDirection } from "../enums/StackDirection.ts";
import { getVariantByRecipe } from "../gameData.ts";
import { START_CARD_RANK } from "../generated/protocol.ts";
import type { Variant } from "../interfaces/Variant.ts";
import { getDefaultVariant } from "../recipeDeck.ts";
import { getInitialCardState } from "../reducers/initialStates/initialCardState.ts";
import type { CardOrder } from "../types/CardOrder.ts";
import type { NumSuits } from "../types/NumSuits.ts";
import type { Rank } from "../types/Rank.ts";
import {
  getInitialStackDirection,
  getNextPlayableRanks,
  getStackDirectionAfterPlay,
} from "./playStacks.ts";

const NUM_PLAYERS = 2;
const DEFAULT_VARIANT = getDefaultVariant();
const UP_OR_DOWN_VARIANT = getVariantByRecipe("r-y-g-b-p-t_updown");
const REVERSED_VARIANT = getVariantByRecipe("r-y-g-b-p-t.rev");
const SUDOKU_VARIANT = getVariantByRecipe("r-y-g-b-p_sudoku");

const DEFAULT_PLAY_STACK_STARTS = newArray(
  DEFAULT_VARIANT.suits.length,
  undefined,
) as Tuple<Rank | undefined, NumSuits>;
const DEFAULT_PLAY_STACK_STARTS_REVERSED = newArray(
  REVERSED_VARIANT.suits.length,
  undefined,
) as Tuple<Rank | undefined, NumSuits>;

/** A red card of the rank, with the card order 0. */
function getRedCard(rank: Rank, variant: Variant) {
  return {
    ...getInitialCardState(0 as CardOrder, variant, NUM_PLAYERS),
    rank,
    suitIndex: 0,
  } as const;
}

describe("initial direction", () => {
  test("returns Up for No Variant", () => {
    expect(getInitialStackDirection(0, DEFAULT_VARIANT)).toBe(
      StackDirection.Up,
    );
  });

  test("returns Down for the reversed suit", () => {
    expect(getInitialStackDirection(5, REVERSED_VARIANT)).toBe(
      StackDirection.Down,
    );
  });

  test("returns Up for the non-reversed suits in Reversed", () => {
    expect(getInitialStackDirection(0, REVERSED_VARIANT)).toBe(
      StackDirection.Up,
    );
  });

  test("returns Undecided for Up or Down", () => {
    expect(getInitialStackDirection(0, UP_OR_DOWN_VARIANT)).toBe(
      StackDirection.Undecided,
    );
  });
});

describe("direction after plays", () => {
  /** The direction of a stack after the given ranks are played on it, one at a time. */
  function getDirectionAfterPlays(
    initialDirection: StackDirection,
    ranks: readonly Rank[],
    variant: Variant,
  ): StackDirection {
    let direction = initialDirection;
    for (const rank of ranks) {
      direction = getStackDirectionAfterPlay(
        direction,
        rank,
        ranks[0],
        variant,
      );
    }
    return direction;
  }

  test.each([
    {
      ranks: [START_CARD_RANK],
      direction: StackDirection.Undecided,
    },
    {
      ranks: [1],
      direction: StackDirection.Up,
    },
    {
      ranks: [5],
      direction: StackDirection.Down,
    },
    {
      ranks: [START_CARD_RANK, 2],
      direction: StackDirection.Up,
    },
    {
      ranks: [START_CARD_RANK, 4],
      direction: StackDirection.Down,
    },
    {
      ranks: [START_CARD_RANK, 2, 3],
      direction: StackDirection.Up,
    },
    {
      ranks: [START_CARD_RANK, 4, 3],
      direction: StackDirection.Down,
    },
    {
      ranks: [START_CARD_RANK, 2, 3, 4, 5],
      direction: StackDirection.Finished,
    },
    {
      ranks: [5, 4, 3, 2, 1],
      direction: StackDirection.Finished,
    },
    // In a hypothetical, a stack base can stand in for the START card, so the first card on the
    // stack is a 2 or a 4.
    {
      ranks: [2],
      direction: StackDirection.Up,
    },
    {
      ranks: [2, 3, 4, 5],
      direction: StackDirection.Finished,
    },
    {
      ranks: [4, 3],
      direction: StackDirection.Down,
    },
    {
      ranks: [4, 3, 2, 1],
      direction: StackDirection.Finished,
    },
  ] as const)(
    "returns $direction for Up or Down after $ranks",
    ({ ranks, direction }) => {
      expect(
        getDirectionAfterPlays(
          StackDirection.Undecided,
          ranks,
          UP_OR_DOWN_VARIANT,
        ),
      ).toBe(direction);
    },
  );

  test("returns Finished for the reversed suit after the 1", () => {
    expect(
      getDirectionAfterPlays(
        StackDirection.Down,
        [5, 4, 3, 2, 1],
        REVERSED_VARIANT,
      ),
    ).toBe(StackDirection.Finished);
  });

  test("returns Down for the reversed suit before the 1", () => {
    expect(
      getDirectionAfterPlays(
        StackDirection.Down,
        [5, 4, 3, 2],
        REVERSED_VARIANT,
      ),
    ).toBe(StackDirection.Down);
  });

  test.each([
    {
      ranks: [3, 4, 5, 1],
      direction: StackDirection.Up,
    },
    {
      ranks: [3, 4, 5, 1, 2],
      direction: StackDirection.Finished,
    },
    {
      ranks: [1, 2, 3, 4, 5],
      direction: StackDirection.Finished,
    },
  ] as const)(
    "returns $direction for Sudoku after $ranks",
    ({ ranks, direction }) => {
      expect(
        getDirectionAfterPlays(StackDirection.Up, ranks, SUDOKU_VARIANT),
      ).toBe(direction);
    },
  );
});

describe("nextRanks", () => {
  test("returns [1] for an empty play stack going up in No Variant", () => {
    const nextRanksArray = getNextPlayableRanks(
      0,
      [],
      StackDirection.Up,
      DEFAULT_PLAY_STACK_STARTS,
      DEFAULT_VARIANT,
      [],
    );
    expect(nextRanksArray).toStrictEqual([1]);
  });

  test.each([...iRange(1, 4)])(
    "returns the next rank for a play stack going up from %p",
    (n) => {
      const nextRanksArray = getNextPlayableRanks(
        0,
        [0],
        StackDirection.Up,
        DEFAULT_PLAY_STACK_STARTS,
        DEFAULT_VARIANT,
        [getRedCard(n as Rank, DEFAULT_VARIANT)],
      );
      expect(nextRanksArray).toStrictEqual([n + 1]);
    },
  );

  test("returns [5] for an empty play stack going down", () => {
    const nextRanksArray = getNextPlayableRanks(
      0,
      [],
      StackDirection.Down,
      DEFAULT_PLAY_STACK_STARTS_REVERSED,
      DEFAULT_VARIANT,
      [],
    );
    expect(nextRanksArray).toStrictEqual([5]);
  });

  test.each([...iRange(2, 5)])(
    "returns the next rank for a play stack going down from %p",
    (n) => {
      const nextRanksArray = getNextPlayableRanks(
        0,
        [0],
        StackDirection.Down,
        DEFAULT_PLAY_STACK_STARTS_REVERSED,
        DEFAULT_VARIANT,
        [getRedCard(n as Rank, DEFAULT_VARIANT)],
      );
      expect(nextRanksArray).toStrictEqual([n - 1]);
    },
  );

  test("returns [] for a finished play stack (with a red 5)", () => {
    const nextRanksArray = getNextPlayableRanks(
      0,
      [0],
      StackDirection.Finished,
      DEFAULT_PLAY_STACK_STARTS,
      DEFAULT_VARIANT,
      [getRedCard(5, UP_OR_DOWN_VARIANT)],
    );
    expect(nextRanksArray).toStrictEqual([]);
  });

  test("returns [] for a finished play stack (with a red 1)", () => {
    const nextRanksArray = getNextPlayableRanks(
      0,
      [0],
      StackDirection.Finished,
      DEFAULT_PLAY_STACK_STARTS_REVERSED,
      DEFAULT_VARIANT,
      [getRedCard(1, UP_OR_DOWN_VARIANT)],
    );
    expect(nextRanksArray).toStrictEqual([]);
  });

  test("returns [1, 5, START_CARD_RANK] for an empty Up or Down play stack", () => {
    const nextRanksArray = getNextPlayableRanks(
      0,
      [],
      StackDirection.Undecided,
      DEFAULT_PLAY_STACK_STARTS,
      UP_OR_DOWN_VARIANT,
      [],
    );
    expect(nextRanksArray).toStrictEqual([1, 5, START_CARD_RANK]);
  });

  test("returns [2, 4] for an Up or Down play stack with a START card", () => {
    const nextRanksArray = getNextPlayableRanks(
      0,
      [0],
      StackDirection.Undecided,
      DEFAULT_PLAY_STACK_STARTS,
      UP_OR_DOWN_VARIANT,
      [getRedCard(START_CARD_RANK, UP_OR_DOWN_VARIANT)],
    );
    expect(nextRanksArray).toStrictEqual([2, 4]);
  });
});
