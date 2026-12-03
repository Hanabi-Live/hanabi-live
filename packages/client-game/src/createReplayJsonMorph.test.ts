import type { CardIdentity, GameState } from "@hanabi-live/game";
import { defaultOptions } from "@hanabi-live/game";
import { beforeEach, expect, test, vi } from "vitest";

const RED_1 = {
  suitIndex: 0,
  rank: 1,
} as const;
const RED_2 = {
  suitIndex: 0,
  rank: 2,
} as const;

const gameState = {
  turn: {
    segment: 0,
  },
  log: [],
} as unknown as GameState;
const morphedIdentities: Array<CardIdentity | undefined> = [];
const state = {
  finished: true,
  cardIdentities: [RED_1, RED_2],
  metadata: {
    playerNames: ["Alice", "Bob"],
    options: defaultOptions,
    seed: undefined,
  },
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

const sendSelfPmFromServer = vi.fn();
vi.mock("@hanabi-live/client-core/chat.ts", () => ({
  SelfChatMessageType: {},
  sendSelfPmFromServer,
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
  sendSelfPmFromServer.mockClear();
  writeText.mockClear();
  writeText.mockResolvedValue();
  vi.stubGlobal("navigator", {
    clipboard: {
      writeText,
    },
  });
});

test("refuses to copy a hypothetical whose morphs change the cards of the deck", () => {
  // The deck now has two copies of the red 2 and no red 1, so the server would refuse it.
  morphedIdentities[0] = RED_2;
  morphedIdentities[1] = undefined;

  createJsonFromReplay(undefined);

  expect(writeText).not.toHaveBeenCalled();
  expect(sendSelfPmFromServer.mock.lastCall?.[0]).toBe(
    "This hypothetical cannot be copied, because its morphed cards change the cards that the deck has.",
  );
});

test("copies a hypothetical whose morphs only swap cards of the deck", () => {
  morphedIdentities[0] = RED_2;
  morphedIdentities[1] = RED_1;

  createJsonFromReplay(undefined);

  const json = writeText.mock.lastCall?.[0] ?? "{}";
  const game = JSON.parse(json) as { deck: readonly unknown[] };
  expect(game.deck).toStrictEqual([RED_2, RED_1]);
});
