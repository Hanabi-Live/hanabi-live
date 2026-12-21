import type { CardIdentity } from "@hanabi-live/game";
import { defaultOptions } from "@hanabi-live/game";
import { beforeEach, expect, test, vi } from "vitest";
import type { HypotheticalState } from "./hypotheticalState.ts";
import { getHypotheticalAt } from "./hypotheticalTimeline.ts";
import { stateAt } from "./test/segmentState.ts";

const NUM_GAME_ACTIONS = 5;
const START_SEGMENT = 4;

const RED_1 = {
  suitIndex: 0,
  rank: 1,
} as const;
const RED_2 = {
  suitIndex: 0,
  rank: 2,
} as const;

const METADATA = {
  playerNames: ["Alice", "Bob"],
  options: defaultOptions,
  seed: undefined,
} as const;

let state: unknown;

vi.mock("@hanabi-live/client-core/chat.ts", () => ({
  SelfChatMessageType: {},
  sendSelfPmFromServer: vi.fn(),
}));
vi.mock("@hanabi-live/client-core/hypoCompress.ts", () => ({
  // The JSON data is copied when a link cannot hold the game.
  shrink: () => undefined,
}));
vi.mock("./gameSession.ts", () => ({ currentState: () => state }));
vi.mock("@hanabi-live/client-core/store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => ({
      game: {
        current: state,
      },
    }),
  },
}));
const { createJsonFromReplay } = await import("./createReplayJson.ts");

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  writeText.mockClear();
  writeText.mockResolvedValue();
  vi.stubGlobal("navigator", {
    clipboard: {
      writeText,
    },
  });
});

/** The game that the last copy put on the clipboard. */
function copiedGame(): unknown {
  return JSON.parse(writeText.mock.lastCall?.[0] ?? "{}");
}

test("copies the game up to the turn that a hypothetical shows before its start", () => {
  const gameStates = Array.from(
    { length: NUM_GAME_ACTIONS + 1 },
    (_, segment) => stateAt(segment),
  );
  const hypothetical = {
    ongoing: stateAt(START_SEGMENT),
    states: [stateAt(START_SEGMENT)],
    morphedIdentities: [],
  } as unknown as HypotheticalState;
  const shownSegment = 2;
  state = {
    finished: true,
    cardIdentities: [],
    metadata: METADATA,
    replay: {
      segment: START_SEGMENT,
      states: gameStates,
      actions: Array.from({ length: NUM_GAME_ACTIONS }, () => ({
        type: "discard",
        playerIndex: 0,
        order: 0,
      })),
      // We show a turn of the game before the hypothetical started.
      hypothetical: getHypotheticalAt(hypothetical, gameStates, shownSegment),
    },
  };

  createJsonFromReplay(undefined);

  const game = copiedGame() as {
    actions: readonly unknown[];
    hypotheticalStart: number;
  };
  expect(game.actions).toHaveLength(shownSegment);
  // The hypothetical has no moves yet, and a link to the game starts it on the turn that it shows.
  expect(game.hypotheticalStart).toBe(shownSegment);
});

/** A state with a red 1 and a red 2 in its deck, in a hypothetical with these morphs. */
function setMorphState(
  morphedIdentities: ReadonlyArray<CardIdentity | undefined>,
) {
  const gameState = stateAt(0);
  state = {
    finished: true,
    cardIdentities: [RED_1, RED_2],
    metadata: METADATA,
    replay: {
      segment: 0,
      states: [gameState],
      actions: [],
      hypothetical: {
        ongoing: gameState,
        states: [gameState],
        morphedIdentities,
      },
    },
  };
}

test("copies a hypothetical whose morphs change the cards of the deck", () => {
  // The deck now has two copies of the red 2 and no red 1.
  setMorphState([RED_2, undefined]);

  createJsonFromReplay(undefined);

  const game = copiedGame() as { deck: readonly unknown[] };
  expect(game.deck).toStrictEqual([RED_2, RED_2]);
});

test("copies a hypothetical whose morphs only swap cards of the deck", () => {
  setMorphState([RED_2, RED_1]);

  createJsonFromReplay(undefined);

  const game = copiedGame() as { deck: readonly unknown[] };
  expect(game.deck).toStrictEqual([RED_2, RED_1]);
});
