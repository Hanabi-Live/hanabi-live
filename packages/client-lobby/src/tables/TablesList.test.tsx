// @vitest-environment jsdom

import {
  friendsChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import {
  selectTableRows,
  sharedReplayPath,
  tableChanged,
  tablesListed,
} from "@hanabi-live/client-core/tablesSlice.ts";
import { gameIdSchema, tableIdSchema } from "@hanabi-live/data";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { SECOND_IN_MILLISECONDS } from "complete-common";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { TablesList } from "./TablesList.tsx";

vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({
  showCopied: vi.fn(),
  showCopyFailed: vi.fn(),
}));
vi.mock("./tableActions.ts", () => ({
  tableJoin: vi.fn(),
  tableReattend: vi.fn(),
  tableSpectate: vi.fn(),
}));
const { tableSpectate, tableJoin } = await import("./tableActions.ts");

const ROW_HEIGHT = 20;

function table(id: number, name: string, fields: Partial<Table> = {}): Table {
  return {
    tableId: tableIdSchema.parse(id),
    settings: {
      name,
      maxPlayers: 5,
      options: {
        variantRecipe: "r-y-g-b-p",
      },
    },
    phase: {
      type: "pregame",
    },
    passwordProtected: false,
    numPlayers: 1,
    playerNames: ["alice"],
    spectators: [],
    ...fields,
  } as Table;
}

function sharedReplay(id: number, gameId: number): Table {
  return table(id, `replay ${id}`, {
    phase: {
      type: "sharedReplay",
      progress: 0,
      gameId,
    },
  } as Partial<Table>);
}

function renderList() {
  render(
    <Provider store={store}>
      <TablesList />
    </Provider>,
  );
}

/** Rows ignore clicks for a moment after they appear or move. */
function waitForRowsToSettle() {
  vi.advanceTimersByTime(SECOND_IN_MILLISECONDS);
}

function rowNames(): readonly string[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelector("td")!.textContent);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();

  // The test DOM does no layout, so place each row by its position in the table.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    ROW_HEIGHT,
  );
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(
    function offsetTop(this: HTMLElement) {
      const siblings = this.parentElement?.children ?? [];
      return [...siblings].indexOf(this) * ROW_HEIGHT;
    },
  );

  store.dispatch(usernameChanged("me"));
  store.dispatch(friendsChanged([]));
  store.dispatch(tablesListed([]));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("TablesList", () => {
  test("says when there are no tables", () => {
    renderList();

    expect(screen.getByText("No one is playing right now.")).toBeDefined();
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("says that one seat is taken in the singular", () => {
    store.dispatch(tablesListed([table(1, "one")]));
    renderList();

    expect(screen.getByLabelText("1 of 5 seats is taken.")).toBeDefined();
  });

  test("lists our game, then our friends' tables, then each kind of table", () => {
    store.dispatch(
      tablesListed([
        table(1, "replay", {
          phase: {
            type: "sharedReplay",
            progress: 0,
          },
        }),
        table(2, "ongoing", {
          phase: {
            type: "playing",
            progress: 0,
          },
        }),
        table(3, "locked", { passwordProtected: true }),
        table(4, "open"),
        table(5, "friend's", {
          phase: {
            type: "playing",
            progress: 0,
          },
          playerNames: ["bob"],
        }),
        table(6, "ours", {
          phase: {
            type: "playing",
            progress: 0,
          },
          playerNames: ["me"],
        }),
        table(7, "open later"),
      ]),
    );
    renderList();

    expect(rowNames()).toStrictEqual([
      "ours",
      "open",
      "open later",
      "locked",
      "ongoing",
      "friend's",
      "replay",
    ]);
    expect(
      selectTableRows(store.getState()).find((row) => row.firstJoinable)?.table
        .tableId,
    ).toBe(4);

    act(() => {
      store.dispatch(friendsChanged(["bob"]));
    });

    expect(rowNames()).toStrictEqual([
      "ours",
      "friend's",
      "open",
      "open later",
      "locked",
      "ongoing",
      "replay",
    ]);
    expect(screen.getByText("bob").classList).toContain("tw:text-friend");
  });

  test("joins a table from its row and shadows a player from their name", () => {
    store.dispatch(
      tablesListed([table(1, "open", { playerNames: ["alice"] })]),
    );
    renderList();
    waitForRowsToSettle();

    fireEvent.click(screen.getByText("open"));
    expect(tableJoin).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByText("alice"));
    expect(tableSpectate).toHaveBeenCalledWith(
      expect.objectContaining({ tableId: tableIdSchema.parse(1) }),
      0,
    );
    expect(tableJoin).toHaveBeenCalledOnce();
  });

  test("copies the link that joins our own table that has not started", () => {
    const writeText = vi.fn<(text: string) => Promise<void>>();
    writeText.mockResolvedValue();
    // The page of a test does not have a clipboard.
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText,
      },
    });
    store.dispatch(
      tablesListed([table(7, "ours", { playerNames: ["me", "alice"] })]),
    );
    renderList();
    waitForRowsToSettle();

    fireEvent.click(screen.getByText("ours"), { ctrlKey: true });
    expect(writeText).toHaveBeenCalledWith(
      expect.stringMatching(/\/pre-game\/7$/u),
    );
  });

  test("ignores clicks on rows that just appeared or moved", () => {
    store.dispatch(
      tablesListed([
        table(1, "ongoing", {
          phase: {
            type: "playing",
            progress: 0,
          },
        }),
      ]),
    );
    renderList();
    waitForRowsToSettle();

    // A new table sorts above the ongoing game, so it takes the ongoing game's place.
    act(() => {
      store.dispatch(tableChanged(table(2, "new")));
    });
    expect(rowNames()).toStrictEqual(["new", "ongoing"]);

    fireEvent.click(screen.getByText("new"));
    fireEvent.click(screen.getByText("ongoing"));
    expect(tableJoin).not.toHaveBeenCalled();
    expect(tableSpectate).not.toHaveBeenCalled();

    waitForRowsToSettle();
    fireEvent.click(screen.getByText("new"));
    fireEvent.click(screen.getByText("ongoing"));
    expect(tableJoin).toHaveBeenCalledOnce();
    expect(tableSpectate).toHaveBeenCalledOnce();
  });
});

describe("sharedReplayPath", () => {
  test("links the oldest shared replay of a game by the game, and newer ones by their table", () => {
    const tables = [sharedReplay(3, 7), sharedReplay(5, 7), sharedReplay(4, 8)];
    function path(tableId: number, gameId: number) {
      return sharedReplayPath(
        tables,
        tableIdSchema.parse(tableId),
        gameIdSchema.parse(gameId),
      );
    }
    expect(path(3, 7)).toBe("/shared-replay/7");
    expect(path(5, 7)).toBe("/game/5");
    expect(path(4, 8)).toBe("/shared-replay/8");
  });
});
