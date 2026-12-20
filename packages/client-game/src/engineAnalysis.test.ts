import type { GameState } from "@hanabi-live/game";
import { DEFAULT_VARIANT_RECIPE, defaultOptions } from "@hanabi-live/game";
import { beforeEach, expect, test, vi } from "vitest";

const NUM_GAME_ACTIONS = 5;
const SHOWN_SEGMENT = 3;

function stateAt(segment: number): GameState {
  return {
    turn: {
      segment,
    },
    log: [],
  } as unknown as GameState;
}

const state = {
  finished: true,
  cardIdentities: [
    {
      suitIndex: 0,
      rank: 1,
    },
  ],
  metadata: {
    playerNames: ["Zamiell", "Libster"],
    options: {
      ...defaultOptions,
      variantRecipe: DEFAULT_VARIANT_RECIPE,
    },
    seed: "seed",
  },
  replay: {
    segment: SHOWN_SEGMENT,
    states: Array.from({ length: NUM_GAME_ACTIONS + 1 }, (_, segment) =>
      stateAt(segment),
    ),
    actions: Array.from({ length: NUM_GAME_ACTIONS }, () => ({
      type: "discard",
      playerIndex: 0,
      order: 0,
    })),
    hypothetical: undefined,
  },
};

vi.mock("@hanabi-live/client-core/chat.ts", () => ({
  SelfChatMessageType: {},
  sendSelfPmFromServer: vi.fn(),
}));
vi.mock("./gameSession.ts", () => ({ currentState: () => state }));
const { canAnalyzeWithEngine, openEngineAnalysis } =
  await import("./engineAnalysis.ts");

/** The page that the tab opens, once the game is compressed. */
async function openedUrl(): Promise<URL> {
  const tab = {
    opener: {},
    location: {
      href: "",
    },
    close: vi.fn(),
  };
  vi.stubGlobal("window", { open: () => tab });
  openEngineAnalysis();
  await vi.waitFor(() => {
    expect(tab.location.href).not.toBe("");
  });
  expect(tab.opener).toBeNull();
  return new URL(tab.location.href);
}

async function decode(data: string): Promise<unknown> {
  const base64 = data.replaceAll("-", "+").replaceAll("_", "/");
  const bytes = Uint8Array.from(atob(base64), (c) => c.codePointAt(0) ?? 0);
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text()) as unknown;
}

beforeEach(() => {
  state.finished = true;
  state.metadata.options.variantRecipe = DEFAULT_VARIANT_RECIPE;
});

test("the engine analyzes only finished games in No Variant", () => {
  expect(canAnalyzeWithEngine()).toBe(true);
  state.metadata.options.variantRecipe = "r-y-g-b-p-t";
  expect(canAnalyzeWithEngine()).toBe(false);
  state.metadata.options.variantRecipe = DEFAULT_VARIANT_RECIPE;
  state.finished = false;
  expect(canAnalyzeWithEngine()).toBe(false);
});

test("sends the whole game and the turn on the screen to the engine's page", async () => {
  const url = await openedUrl();
  expect(url.pathname).toBe("/engine");
  // The turn is one-based, as the replay shows it.
  expect(url.searchParams.get("turn")).toBe(String(SHOWN_SEGMENT + 1));
  const data = new URLSearchParams(url.hash.slice(1)).get("game") ?? "";
  const game = (await decode(data)) as {
    actions: readonly unknown[];
    playerNames: readonly string[];
  };
  // The engine compares its move with the move in the game, so the game keeps every move.
  expect(game.actions).toHaveLength(NUM_GAME_ACTIONS);
  // The names of the players stay out of the link.
  expect(game.playerNames).not.toContain("Zamiell");
});
