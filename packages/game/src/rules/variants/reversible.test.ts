import { describe, expect, test } from "bun:test";
import { CardStatus } from "../../enums/CardStatus.ts";
import { StackDirection } from "../../enums/StackDirection.ts";
import { getVariantByRecipe } from "../../gameData.ts";
import { START_CARD_RANK } from "../../generated/protocol.ts";
import type { CardState } from "../../interfaces/CardState.ts";
import type { GameState } from "../../interfaces/GameState.ts";
import type { Rank } from "../../types/Rank.ts";
import type { SuitIndex } from "../../types/SuitIndex.ts";
import { getCardStatus } from "../card.ts";
import { getCardCounts } from "../deck.ts";
import { reversibleGetRanksUsefulForMaxScore } from "./reversible.ts";

describe("upOrDownDeadCardsDirectionUndecided", () => {
  test("Handles no discard, no play", () => {
    const allDiscardedSet = new Set<Rank>();
    const ranks = reversibleGetRanksUsefulForMaxScore(
      undefined,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set([1, 2, 3, 4, 5, START_CARD_RANK]));
  });
  test("Handles ok discards, no play", () => {
    for (const discardedRank of [1, 5, START_CARD_RANK]) {
      const allDiscardedSet = new Set<Rank>([discardedRank as Rank]);
      const ranks = reversibleGetRanksUsefulForMaxScore(
        undefined,
        allDiscardedSet,
        StackDirection.Undecided,
        true,
      );
      const expected = new Set<Rank>([1, 2, 3, 4, 5, START_CARD_RANK]);
      expected.delete(discardedRank as Rank);
      expect(ranks).toEqual(expected);
    }
  });
  test("Handles play 1, 2, 3", () => {
    const allDiscardedSet = new Set<Rank>();
    const ranks = reversibleGetRanksUsefulForMaxScore(
      3,
      allDiscardedSet,
      StackDirection.Up,
      true,
    );
    expect(ranks).toEqual(new Set([4, 5]));
  });
  test("Handles play 5, discard 2", () => {
    const allDiscardedSet = new Set<Rank>([2]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      5,
      allDiscardedSet,
      StackDirection.Down,
      true,
    );
    expect(ranks).toEqual(new Set([3, 4]));
  });
  test("Handles discard 2 and 4", () => {
    const allDiscardedSet = new Set<Rank>([2, 4]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      undefined,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set([1, 5, START_CARD_RANK]));
  });
  test("Handles play S, discard 2 and 4", () => {
    const allDiscardedSet = new Set<Rank>([2, 4]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      START_CARD_RANK,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set());
  });
  test("Handles play S, discard 2", () => {
    const allDiscardedSet = new Set<Rank>([2]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      START_CARD_RANK,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set([3, 4]));
  });
  test("Handles play S, discard 3", () => {
    const allDiscardedSet = new Set<Rank>([3]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      START_CARD_RANK,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set([2, 4]));
  });
  test("Handles discard 2, 5 and Start", () => {
    const allDiscardedSet = new Set<Rank>([2, 5, START_CARD_RANK]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      undefined,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set([1]));
  });
  test("Handles discard 2, which leaves only the way down", () => {
    const allDiscardedSet = new Set<Rank>([2]);
    const ranks = reversibleGetRanksUsefulForMaxScore(
      undefined,
      allDiscardedSet,
      StackDirection.Undecided,
      true,
    );
    expect(ranks).toEqual(new Set([3, 4, 5, START_CARD_RANK]));
  });
});

describe("fixed reversed suits cannot start after their starting card is discarded", () => {
  test("discarding the only reversed 5 makes all lower ranks trash", () => {
    const ranks = reversibleGetRanksUsefulForMaxScore(
      undefined,
      new Set<Rank>([5]),
      StackDirection.Down,
      false,
    );
    expect(ranks).toEqual(new Set());
  });

  test("discarding every normal 1 makes higher ranks trash", () => {
    const ranks = reversibleGetRanksUsefulForMaxScore(
      undefined,
      new Set<Rank>([1]),
      StackDirection.Up,
      false,
    );
    expect(ranks).toEqual(new Set());
  });
});

describe("Dark Prism Reversed card status (#3047)", () => {
  test("discarding its only 5 marks its remaining ranks as trash", () => {
    const variant = getVariantByRecipe("r-y-g-b-pr.dark.rev");
    const suitIndex = variant.suits.findIndex(
      (suit) => suit.reversed && suit.oneOfEach,
    ) as SuitIndex;
    expect(suitIndex).toBeGreaterThanOrEqual(0);

    const playStacks = variant.suits.map(
      () => [],
    ) as unknown as GameState["playStacks"];
    const directions = variant.suits.map((suit) =>
      suit.reversed ? StackDirection.Down : StackDirection.Up,
    ) as unknown as GameState["playStackDirections"];
    const starts = variant.suits.map(
      () => undefined,
    ) as unknown as GameState["playStackStarts"];
    const discardedFive = {
      order: 0,
      suitIndex,
      rank: 5,
      location: "discard",
    } as unknown as CardState;

    expect(
      getCardStatus(
        suitIndex,
        4,
        {
          deck: [],
          playStacks,
          playStackDirections: directions,
          playStackStarts: starts,
        },
        variant,
        getCardCounts(variant),
      ),
    ).not.toBe(CardStatus.Trash);

    for (const rank of [1, 2, 3, 4] as const) {
      expect(
        getCardStatus(
          suitIndex,
          rank,
          {
            deck: [discardedFive],
            playStacks,
            playStackDirections: directions,
            playStackStarts: starts,
          },
          variant,
          getCardCounts(variant),
        ),
      ).toBe(CardStatus.Trash);
    }
  });
});

describe("Up or Down card status on an empty stack", () => {
  test("a discarded START is trash", () => {
    const variant = getVariantByRecipe("r-y-g-b-p_updown");
    const suitIndex = 0 as SuitIndex;
    const playStacks = variant.suits.map(
      () => [],
    ) as unknown as GameState["playStacks"];
    const directions = variant.suits.map(
      () => StackDirection.Undecided,
    ) as unknown as GameState["playStackDirections"];
    const starts = variant.suits.map(
      () => undefined,
    ) as unknown as GameState["playStackStarts"];
    const discardedStart = {
      order: 0,
      suitIndex,
      rank: START_CARD_RANK,
      location: "discard",
    } as unknown as CardState;
    const deck = [discardedStart];

    expect(
      getCardStatus(
        suitIndex,
        START_CARD_RANK,
        {
          deck,
          playStacks,
          playStackDirections: directions,
          playStackStarts: starts,
        },
        variant,
        getCardCounts(variant),
      ),
    ).toBe(CardStatus.Trash);
    expect(
      getCardStatus(
        suitIndex,
        1,
        {
          deck,
          playStacks,
          playStackDirections: directions,
          playStackStarts: starts,
        },
        variant,
        getCardCounts(variant),
      ),
    ).not.toBe(CardStatus.Trash);
  });
});

describe("Up or Down critical cards on an empty stack", () => {
  const variant = getVariantByRecipe("r-y-g-b-p_updown");
  const suitIndex = 0 as SuitIndex;
  const playStacks = variant.suits.map(
    () => [],
  ) as unknown as GameState["playStacks"];
  const directions = variant.suits.map(
    () => StackDirection.Undecided,
  ) as unknown as GameState["playStackDirections"];
  const starts = variant.suits.map(
    () => undefined,
  ) as unknown as GameState["playStackStarts"];
  function discarded(ranks: readonly Rank[]): readonly CardState[] {
    return ranks.map(
      (rank, order) =>
        ({
          order,
          suitIndex,
          rank,
          location: "discard",
        }) as unknown as CardState,
    );
  }

  function status(rank: Rank, deck: readonly CardState[]) {
    return getCardStatus(
      suitIndex,
      rank,
      {
        deck,
        playStacks,
        playStackDirections: directions,
        playStackStarts: starts,
      },
      variant,
      getCardCounts(variant),
    );
  }

  test("a 1 is critical when only the way down can still reach it", () => {
    expect(status(1, discarded([START_CARD_RANK]))).toBe(CardStatus.Critical);
  });

  test("no card is critical while both directions reach the same maximum", () => {
    // Without the 3s, 1-2 goes up and 5-4 goes down. Either one reaches 2.
    const deck = discarded([START_CARD_RANK, 3, 3]);
    for (const rank of [1, 2, 4, 5] as const) {
      expect(status(rank, deck)).toBe(CardStatus.NeedsToBePlayed);
    }
  });
});
