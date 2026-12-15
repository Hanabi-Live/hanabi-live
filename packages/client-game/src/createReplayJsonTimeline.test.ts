import type { GameState } from "@hanabi-live/game";
import { defaultOptions } from "@hanabi-live/game";
import { expect, test, vi } from "vitest";
import type { HypotheticalState } from "./hypotheticalState.ts";
import { getHypotheticalAt } from "./hypotheticalTimeline.ts";

const NUM_GAME_ACTIONS = 5;
const START_SEGMENT = 4;

function stateAt(segment: number): GameState {
  return {
    turn: {
      segment,
    },
    log: [],
  } as unknown as GameState;
}

const gameStates = Array.from({ length: NUM_GAME_ACTIONS + 1 }, (_, segment) =>
  stateAt(segment),
);
const hypothetical = {
  ongoing: stateAt(START_SEGMENT),
  states: [stateAt(START_SEGMENT)],
  morphedIdentities: [],
} as unknown as HypotheticalState;
const shownSegment = 2;
const state = {
  finished: true,
  cardIdentities: [],
  metadata: {
    playerNames: ["Alice", "Bob"],
    options: defaultOptions,
    seed: undefined,
  },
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

test("copies the game up to the turn that a hypothetical shows before its start", () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  writeText.mockResolvedValue();
  vi.stubGlobal("navigator", {
    clipboard: {
      writeText,
    },
  });

  createJsonFromReplay(undefined);

  const json = writeText.mock.lastCall?.[0] ?? "{}";
  const game = JSON.parse(json) as {
    actions: readonly unknown[];
    hypotheticalStart: number;
  };
  expect(game.actions).toHaveLength(shownSegment);
  // The hypothetical has no moves yet, and a link to the game starts it on the turn that it shows.
  expect(game.hypotheticalStart).toBe(shownSegment);
});
