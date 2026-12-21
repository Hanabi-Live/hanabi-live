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
  const { Undecided, Up, Down } = StackDirection;

  // The rank on top of the stack, the discarded ranks, the direction, and the useful ranks.
  test.each([
    [undefined, [], Undecided, [1, 2, 3, 4, 5, START_CARD_RANK]],
    [undefined, [1], Undecided, [2, 3, 4, 5, START_CARD_RANK]],
    [undefined, [5], Undecided, [1, 2, 3, 4, START_CARD_RANK]],
    [undefined, [START_CARD_RANK], Undecided, [1, 2, 3, 4, 5]],
    [3, [], Up, [4, 5]],
    [5, [2], Down, [3, 4]],
    [undefined, [2, 4], Undecided, [1, 5, START_CARD_RANK]],
    [START_CARD_RANK, [2, 4], Undecided, []],
    [START_CARD_RANK, [2], Undecided, [3, 4]],
    [START_CARD_RANK, [3], Undecided, [2, 4]],
    [undefined, [2, 5, START_CARD_RANK], Undecided, [1]],
    // Without a 2, only the way down is left.
    [undefined, [2], Undecided, [3, 4, 5, START_CARD_RANK]],
  ] as const)(
    "%#: top %p, discarded %p",
    (played, discarded, direction, expected) => {
      const ranks = reversibleGetRanksUsefulForMaxScore(
        played,
        new Set<Rank>(discarded),
        direction,
        true,
      );
      expect(ranks).toEqual(new Set(expected));
    },
  );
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
