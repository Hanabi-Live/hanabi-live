import type { ReplayHypotheticalMove } from "@hanabi-live/client-core/replayHypothetical.ts";
import type {
  CardIdentity,
  CardOrder,
  PlayerIndex,
  Rank,
  SuitIndex,
} from "@hanabi-live/game";
import {
  gameReducer,
  getDefaultMetadata,
  getDefaultVariant,
  getInitialGameState,
} from "@hanabi-live/game";
import { draw } from "@hanabi-live/game/testing";
import { expect, test, vi } from "vitest";
import { getNumCardOrders } from "./cardOrders.ts";
import { initializeHypotheticalState } from "./hypotheticalState.ts";
import { parseNote } from "./reducers/notesReducer.ts";
import type { State } from "./types/State.ts";

vi.mock("@hanabi-live/client-core/store.ts", () => ({ addSlice: vi.fn() }));
vi.mock("./gameSession.ts", () => ({}));
vi.mock("./hypothetical.ts", () => ({}));
vi.mock("./replay.ts", () => ({}));
const { planReplayHypothetical } = await import("./replayHypothetical.ts");

const VARIANT = getDefaultVariant();
const metadata = getDefaultMetadata(2);
const RED = 0 as SuitIndex;
const YELLOW = 1 as SuitIndex;
const ALICE = 0 as PlayerIndex;
const BOB = 1 as PlayerIndex;

function card(suitIndex: SuitIndex, rank: number): CardIdentity {
  return {
    suitIndex,
    rank: rank as Rank,
  };
}

// Alice holds orders 0 to 4, and Bob holds orders 5 to 9. Red 1 is the next card of the deck, and
// red 2 is the card after it.
const cardIdentities: readonly CardIdentity[] = Array.from(
  { length: 50 },
  (_, order) => {
    if (order === 10) {
      return card(RED, 1);
    }
    if (order === 11) {
      return card(RED, 2);
    }
    return card(YELLOW, 5);
  },
);

let start = getInitialGameState(metadata);
for (let order = 0; order < 10; order++) {
  const { suitIndex, rank } = cardIdentities[order]!;
  start = gameReducer(
    start,
    draw(order < 5 ? ALICE : BOB, order, suitIndex, rank),
    "hypothetical",
    metadata,
  );
}

const state: Pick<State, "metadata" | "cardIdentities" | "notes"> = {
  metadata,
  cardIdentities,
  notes: {
    ourNotes: Array.from({ length: getNumCardOrders(VARIANT) }, () =>
      parseNote(VARIANT, ""),
    ),
    allNotes: [],
    efficiencyModifier: 0,
  },
};

function discard(order: number): ReplayHypotheticalMove {
  return {
    type: "discard",
    order: order as CardOrder,
  };
}

function play(order: number): ReplayHypotheticalMove {
  return {
    type: "play",
    order: order as CardOrder,
  };
}

const redClue: ReplayHypotheticalMove = {
  type: "clue",
  receiverIndex: ALICE,
  clue: {
    type: "color",
    color: 0,
  },
};

test("a hypothetical from a link hides its drawn cards until they are played", () => {
  const actions = planReplayHypothetical(state, start, [
    discard(0),
    // Bob clues the red 1 that Alice drew, which the screen hides.
    redClue,
    play(10),
  ]);
  const hypothetical = initializeHypotheticalState(
    start,
    false,
    actions,
    metadata,
    cardIdentities,
  );

  expect(hypothetical.states).toHaveLength(4);
  expect(hypothetical.ongoing.clues[0]?.list).toStrictEqual([10]);
  expect(hypothetical.ongoing.playStacks[RED]).toStrictEqual([10]);
  // The red 1 shows once it is played. The red 2 that Alice drew stays hidden.
  expect(hypothetical.morphedIdentities[10]).toBeUndefined();
  expect(hypothetical.morphedIdentities[11]).toStrictEqual({
    suitIndex: undefined,
    rank: undefined,
  });
});

test("a hypothetical from a link stops before a move that it cannot make", () => {
  const moves: ReplayHypotheticalMove[] = [
    discard(0),
    {
      type: "gameOver",
      endCondition: "terminatedByVote",
    },
    discard(5),
  ];
  const withEnd = planReplayHypothetical(state, start, moves);
  expect(withEnd).toStrictEqual(
    planReplayHypothetical(state, start, moves.slice(0, 1)),
  );

  // It is Alice's turn, so she cannot play a card of Bob's hand.
  expect(planReplayHypothetical(state, start, [play(5)])).toStrictEqual([]);
});
