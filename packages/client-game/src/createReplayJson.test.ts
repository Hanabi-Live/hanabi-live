import type {
  CardOrder,
  GameState,
  PlayerIndex,
  StateClue,
} from "@hanabi-live/game";
import {
  defaultOptions,
  gameReducer,
  getDefaultMetadata,
  getInitialGameState,
  ODD_RANK_CLUE,
} from "@hanabi-live/game";
import { expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/chat.ts", () => ({
  SelfChatMessageType: {},
}));
vi.mock("./gameSession.ts", () => ({}));
vi.mock("@hanabi-live/client-core/store.ts", () => ({ addSlice: vi.fn() }));
const {
  getReplayOptions,
  getCardOrderInSlot,
  getGameActionsFromLog,
  getClueAction,
} = await import("./createReplayJson.ts");

test("finds the card of a slot in a full hand and in a short hand", () => {
  const hand = [10, 11, 12, 13] as CardOrder[];
  expect(getCardOrderInSlot(hand, 1)).toBe(13);
  expect(getCardOrderInSlot(hand, 4)).toBe(10);
  // The deck is empty, so the hand has fewer cards than the game deals.
  expect(getCardOrderInSlot(hand.slice(0, 2), 1)).toBe(11);
  expect(getCardOrderInSlot(hand.slice(0, 2), 2)).toBe(10);
});

test("a copied game keeps the options that change how it plays", () => {
  expect(
    getReplayOptions({
      ...defaultOptions,
      oneExtraCard: true,
      allOrNothing: true,
    }),
  ).toStrictEqual({
    variantRecipe: defaultOptions.variantRecipe,
    deckPlays: false,
    emptyClues: false,
    oneExtraCard: true,
    oneLessCard: false,
    allOrNothing: true,
  });
});

test("reads a hypothetical clue from the state, not from the log text", () => {
  const before = { clues: [] } as unknown as GameState;
  // The log says "Odds" for an odd clue that touches 2 cards, and Duck does not say the clue.
  const oddClue = {
    type: "rank",
    rank: ODD_RANK_CLUE,
    giver: 0 as PlayerIndex,
    target: 1 as PlayerIndex,
    segment: 3,
    list: [10, 11] as CardOrder[],
    negativeList: [],
  } as StateClue;
  const after = { clues: [oddClue] } as unknown as GameState;
  expect(getClueAction(before, after)).toStrictEqual({
    type: "clue",
    receiverIndex: 1,
    clue: {
      type: "rank",
      rank: ODD_RANK_CLUE,
    },
  });
  // A play or a discard adds no clue.
  expect(getClueAction(after, after)).toBeUndefined();
});

test("a hypothetical that passes the turn cannot be copied", () => {
  const start = {
    clues: [],
    log: [],
  } as unknown as GameState;
  const passed = {
    clues: [],
    log: [
      {
        turn: 1,
        text: "[Hypo] Alice passes the turn",
      },
    ],
  } as unknown as GameState;
  expect(getGameActionsFromLog([start])).toStrictEqual([]);
  expect(getGameActionsFromLog([start, passed])).toBeUndefined();
});

test("a card played from the bottom of the deck in a hypothetical is copied", () => {
  const metadata = getDefaultMetadata(2);
  const red1 = {
    suitIndex: 0,
    rank: 1,
  } as const;
  function draw(playerIndex: PlayerIndex, order: number) {
    return {
      type: "draw",
      playerIndex,
      order: order as CardOrder,
      identity: red1,
    } as const;
  }

  let before = getInitialGameState(metadata);
  for (const action of [draw(0, 0), draw(1, 1)]) {
    before = gameReducer(before, action, "hypothetical", metadata);
  }

  // The hypothetical draws the bottom card and plays it in one move.
  const bottomOrder = 2 as CardOrder;
  let after = before;
  for (const action of [
    draw(0, bottomOrder),
    {
      type: "play",
      playerIndex: 0,
      order: bottomOrder,
      identity: red1,
    },
  ] as const) {
    after = gameReducer(after, action, "hypothetical", metadata);
  }

  expect(getGameActionsFromLog([before, after])).toStrictEqual([
    {
      type: "play",
      order: bottomOrder,
    },
  ]);
});
