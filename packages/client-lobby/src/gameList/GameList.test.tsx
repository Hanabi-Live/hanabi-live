// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import { findVariant } from "@hanabi-live/client-core/variantNames.ts";
import { gameSummarySchema } from "@hanabi-live/data";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { OpeningReplay } from "../gameHistory/watchReplay.ts";
import { setTestVariantNames } from "../test/variantNames.ts";
import type { GameActions } from "./GameList.tsx";
import { GameList } from "./GameList.tsx";

/** The replay that the test opens, as "watchReplay.ts" does. */
let opening: OpeningReplay | undefined;
const openingListeners = new Set<() => void>();

function subscribeToOpening(listener: () => void): () => void {
  openingListeners.add(listener);
  return () => {
    openingListeners.delete(listener);
  };
}

function getOpening(): OpeningReplay | undefined {
  return opening;
}

function setOpening(replay: OpeningReplay | undefined) {
  opening = replay;
  for (const listener of openingListeners) {
    listener();
  }
}

const OPENING_REPLAY = {
  subscribe: subscribeToOpening,
  get: getOpening,
} as const;

// The server sends the names of the variants.
setTestVariantNames();

const fetchMock = vi.fn<typeof fetch>();

const GAME = gameSummarySchema.parse({
  gameId: 7,
  options: {},
  variantName: "No Variant",
  maxScore: 25,
  seed: "p2v0s1",
  score: 20,
  numTurns: 30,
  endCondition: "normal",
  startedAt: "2026-01-01T00:00:00.000Z",
  finishedAt: "2026-01-01T01:00:00.000Z",
  numGamesOnSeed: 3,
  playerNames: ["Alice", "Bob"],
  tags: [],
});

/** Gives the list the store, as the lobby and the public pages do. */
function WithStore({ children }: { readonly children: React.ReactNode }) {
  return <Provider store={store}>{children}</Provider>;
}

function urlOf(url: Parameters<typeof fetch>[0]): URL {
  const text = url instanceof Request ? url.url : url.toString();
  return new URL(text, "https://hanab.live");
}

/** A filter of the last request for games, or undefined if it had none. */
function lastFilter(
  name: "variant" | "recipe" | "player" | "score",
): string | undefined {
  const [url] = fetchMock.mock.calls.at(-1)!;
  return urlOf(url).searchParams.get(`filter[${name}]`) ?? undefined;
}

async function settle() {
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

async function renderHistory(actions?: GameActions) {
  render(
    <GameList
      actions={actions}
      table={{
        type: "games",
        list: "history",
        apiPath: "/api/v1/history/Alice",
        frequencies: [],
        players: ["Alice"],
      }}
    />,
    { wrapper: WithStore },
  );
  await settle();
}

function box(name: "Variant" | "With" | "Score"): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>(name);
}

function exactMatch(): HTMLInputElement | null {
  return screen.queryByRole<HTMLInputElement>("checkbox", {
    name: "Exact match",
  });
}

/** The suggestions that the Variant box shows. */
function suggestions(): readonly HTMLElement[] {
  return within(screen.getByRole("listbox", { hidden: true })).queryAllByRole(
    "option",
  );
}

async function type(name: "Variant" | "With" | "Score", text: string) {
  fireEvent.focus(box(name));
  fireEvent.change(box(name), {
    target: {
      value: text,
    },
  });
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => {
    await Promise.resolve();
    return Response.json({
      games: [GAME],
      total: 1,
    });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("GameList", () => {
  test("the Variant and With boxes send their trimmed text to the server", async () => {
    await renderHistory();
    await type("Variant", "  rain ");
    await type("With", " Bob, carol ");

    expect(lastFilter("variant")).toBe("rain");
    expect(lastFilter("player")).toBe("Bob, carol");
  });

  test("the Score box sends only digits to the server", async () => {
    await renderHistory();
    // The server answers a score that is not a number with an error.
    await type("Score", "abc");
    expect(box("Score").value).toBe("");
    expect(lastFilter("score")).toBeUndefined();

    await type("Score", " 2x4 ");
    expect(box("Score").value).toBe("24");
    expect(lastFilter("score")).toBe("24");
  });

  test("a click on the seed chart replaces a score that waits to apply", async () => {
    render(
      <GameList
        actions={undefined}
        table={{
          type: "games",
          list: "seed",
          apiPath: "/api/v1/seed/p2v0s1",
          frequencies: [
            {
              score: 25,
              numGames: 1,
            },
          ],
          players: [],
          statistics: {
            averageScore: 25,
            difficulty: {
              numPlayers: 2,
              numSeeds: 1,
              percentile: 50,
              variantName: "No Variant",
            },
            maxScore: 25,
            maxScoreRate: 1,
            numGames: 1,
            numMaxScores: 1,
            numPlayers: 2,
            variantName: "No Variant",
            variantRecipe: "r-y-g-b-p",
          },
        }}
      />,
      { wrapper: WithStore },
    );
    await settle();

    // The typed score waits for the typing to pause. The click comes first.
    fireEvent.change(box("Score"), {
      target: {
        value: "2",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "1 game scored 25." }));
    await settle();

    expect(box("Score").value).toBe("25");
    expect(lastFilter("score")).toBe("25");
  });

  test("a picked variant name fills the Variant box", async () => {
    await renderHistory();
    await type("Variant", "rainbow");
    const [first] = suggestions();
    const name = first!.textContent;
    expect(name.toLowerCase()).toContain("rainbow");

    fireEvent.keyDown(box("Variant"), { key: "ArrowDown" });
    fireEvent.keyDown(box("Variant"), { key: "Enter" });
    await settle();

    expect(box("Variant").value).toBe(name);
    expect(lastFilter("recipe")).toBe(findVariant(name)?.recipe);
    expect(suggestions()).toHaveLength(0);
  });

  test('a name that other names contain finds only its variant, unless "Exact match" is off', async () => {
    await renderHistory();
    await type("Variant", "Rainbow (6");
    expect(exactMatch()).toBeNull();

    await type("Variant", "rainbow (6 suits)");
    expect(exactMatch()!.checked).toBe(true);
    expect(lastFilter("recipe")).toBe("r-y-g-b-p-ra");
    expect(lastFilter("variant")).toBeUndefined();

    fireEvent.click(exactMatch()!);
    await settle();
    expect(exactMatch()!.checked).toBe(false);
    expect(lastFilter("recipe")).toBeUndefined();
    expect(lastFilter("variant")).toBe("rainbow (6 suits)");

    await type("Variant", "6 Suits");
    expect(exactMatch()!.checked).toBe(true);
    expect(lastFilter("recipe")).toBe("r-y-g-b-p-t");

    // No other name contains this one.
    await type("Variant", "No Variant");
    expect(exactMatch()).toBeNull();
    expect(lastFilter("variant")).toBe("No Variant");
  });

  test("two groups of one day, with another day between them, are separate", async () => {
    // The list is in the order of the game IDs, which a game gets when it starts. So a game that
    // finished on the day before can be between two games of one day.
    fetchMock.mockImplementation(async () => {
      await Promise.resolve();
      return Response.json({
        games: [
          {
            ...GAME,
            gameId: 3,
            finishedAt: "2026-01-03T12:00:00.000Z",
          },
          {
            ...GAME,
            gameId: 2,
            finishedAt: "2026-01-01T12:00:00.000Z",
          },
          {
            ...GAME,
            gameId: 1,
            finishedAt: "2026-01-03T12:00:00.000Z",
          },
        ],
        total: 3,
      });
    });
    // React logs an error for two children with the same key.
    const logged = vi.spyOn(console, "error").mockReturnValue();

    await renderHistory();

    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    expect(logged).not.toHaveBeenCalled();
  });

  test("the button of a replay that opens is disabled until it opens", async () => {
    await renderHistory({
      watchReplay: vi.fn<GameActions["watchReplay"]>(),
      openingReplay: OPENING_REPLAY,
      showOtherGames: vi.fn<GameActions["showOtherGames"]>(),
    });
    const shared = screen.getByRole("link", {
      name: "Watch in a shared replay",
    });
    expect(shared.getAttribute("aria-disabled")).toBe("false");

    act(() => {
      setOpening({
        gameId: 7,
        shared: true,
      });
    });
    expect(shared.getAttribute("aria-disabled")).toBe("true");
    // Only the button that was clicked waits.
    expect(
      screen
        .getByRole("link", { name: "Replay" })
        .getAttribute("aria-disabled"),
    ).toBe("false");
    act(() => {
      setOpening(undefined);
    });
  });

  test("the buttons are links, which the lobby's actions take over", async () => {
    const actions = {
      watchReplay: vi.fn(),
      openingReplay: OPENING_REPLAY,
      showOtherGames: vi.fn(),
    };
    await renderHistory(actions);
    const replay = screen.getByRole("link", { name: "Replay" });
    expect(replay.getAttribute("href")).toBe("/replay/7");

    fireEvent.click(replay);
    fireEvent.click(
      screen.getByRole("link", { name: "Watch in a shared replay" }),
    );
    fireEvent.click(screen.getByRole("link", { name: "Other scores: 2" }));

    expect(actions.watchReplay.mock.calls).toEqual([
      [7, false],
      [7, true],
    ]);
    expect(actions.showOtherGames).toHaveBeenCalledWith("p2v0s1");
  });
});
