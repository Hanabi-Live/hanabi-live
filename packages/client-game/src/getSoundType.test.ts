import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import type {
  ActionPlay,
  CardOrder,
  CardState,
  GameState,
  SuitIndex,
} from "@hanabi-live/game";
import {
  getDefaultMetadata,
  getInitialCardState,
  getInitialGameState,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { getSoundType } from "./getSoundType.ts";

const VARIANT_RECIPE = "r-y-g-pi-om.dark";
test("concealed Duck clues play the quack sound", () => {
  const metadata = getDefaultMetadata(2, "r-y-g-b-p_duck");
  const state = getInitialGameState(metadata);
  expect(
    getSoundType(
      state,
      state,
      {
        type: "clue",
        clue: {
          type: undefined,
          value: undefined,
          visibleType: undefined,
        },
        playerIndex: 0,
        receiverIndex: 1,
        orders: [],
        ignoreNegative: false,
      },
      metadata,
    ),
  ).toBe(SoundType.Quack);
});

const metadata = getDefaultMetadata(2, VARIANT_RECIPE);
const variant = getVariantByRecipe(VARIANT_RECIPE);
const omniSuitIndex = variant.suits.findIndex(
  (suit) => suit.name === "Dark Omni",
) as SuitIndex;
const regularSuitIndexes = variant.suits.flatMap((suit, index) =>
  suit.name === "Dark Omni" || suit.reversed ? [] : (index as SuitIndex),
);

function makeCluedCard(
  order: CardOrder,
  suitIndex: SuitIndex,
  rank: 1 | 3,
  onChopWhenClued: boolean,
  startingHand: boolean,
): CardState {
  return {
    ...getInitialCardState(order, variant, 2),
    location: 1,
    suitIndex,
    rank,
    numPositiveClues: 1,
    positiveRankClues: [1],
    hasClueApplied: true,
    segmentFirstClued: 7,
    firstCluedWhileOnChop: onChopWhenClued,
    dealtToStartingHand: startingHand,
  };
}

function soundAfterPlayingCluedOne(
  unplayedOneSuits: 1 | 2,
  actualRank: 1 | 3,
  chopFocused: boolean,
  {
    startingHand = false,
    gameMetadata = metadata,
  }: {
    readonly startingHand?: boolean;
    readonly gameMetadata?: typeof metadata;
  } = {},
): SoundType {
  const stillUnplayed = regularSuitIndexes.slice(0, unplayedOneSuits);
  const playedSuitIndex = actualRank === 3 ? omniSuitIndex : stillUnplayed[0]!;
  const beforeStacks = variant.suits.map((suit, index) => {
    if (suit.name === "Dark Omni") {
      // Dark Omni 3 is playable, but rank 1 clues still touch it.
      return [50 as CardOrder, 51 as CardOrder];
    }
    return stillUnplayed.includes(index as SuitIndex) ? [] : [50 as CardOrder];
  }) as unknown as GameState["playStacks"];
  const startingState = getInitialGameState(gameMetadata);
  const previousGameState: GameState = {
    ...startingState,
    deck: [
      makeCluedCard(
        0 as CardOrder,
        playedSuitIndex,
        actualRank,
        chopFocused,
        startingHand,
      ),
      makeCluedCard(
        1 as CardOrder,
        regularSuitIndexes.at(-1)!,
        1,
        false,
        startingHand,
      ),
    ],
    hands: [[], [0 as CardOrder, 1 as CardOrder]],
    playStacks: beforeStacks,
    turn: {
      ...startingState.turn,
      currentPlayerIndex: 1,
    },
  };
  const afterStacks = beforeStacks.map((stack, index) =>
    index === playedSuitIndex ? [...stack, 0 as CardOrder] : stack,
  ) as unknown as GameState["playStacks"];
  const gameState: GameState = {
    ...previousGameState,
    deck: previousGameState.deck.map((card) =>
      card.order === 0
        ? {
            ...card,
            location: "playStack",
          }
        : card,
    ),
    hands: [[], [1 as CardOrder]],
    playStacks: afterStacks,
    turn: {
      ...previousGameState.turn,
      currentPlayerIndex: 0,
    },
  };
  const action: ActionPlay = {
    type: "play",
    playerIndex: 1,
    order: 0 as CardOrder,
    identity: {
      suitIndex: playedSuitIndex,
      rank: actualRank,
    },
  };
  return getSoundType(previousGameState, gameState, action, gameMetadata);
}

describe("Order Chop Move sound", () => {
  test.each([1, 3] as const)(
    "playing a chop-focused, freshly drawn clued %s does not make the OCM sound",
    (rank) => {
      expect(soundAfterPlayingCluedOne(2, rank, true)).toBe(SoundType.Us);
    },
  );

  test("preserves chop focus on a starting-hand card", () => {
    expect(soundAfterPlayingCluedOne(2, 1, true, { startingHand: true })).toBe(
      SoundType.Us,
    );
  });

  test.each([1, 3] as const)(
    "a non-focused clued %s still makes the OCM sound with two open 1 stacks",
    (rank) => {
      expect(soundAfterPlayingCluedOne(2, rank, false)).toBe(
        SoundType.OrderChopMove,
      );
    },
  );

  test.each([1, 3] as const)(
    "with only one open 1 stack, the sound is independent of whether the card is rank %s",
    (rank) => {
      expect(soundAfterPlayingCluedOne(1, rank, false)).toBe(SoundType.Us);
    },
  );

  // A rank 1 clue there also touches cards that are not a 1, so it does not say that a card is a 1.
  test.each(["r-y-g-b-p_oe", "r-y-g-b-p_chimneys"])(
    "is not made in %s",
    (variantRecipe) => {
      expect(
        soundAfterPlayingCluedOne(2, 1, false, {
          gameMetadata: getDefaultMetadata(2, variantRecipe),
        }),
      ).toBe(SoundType.Us);
    },
  );
});
