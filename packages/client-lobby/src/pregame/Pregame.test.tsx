// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  friendsChanged,
  joinedTableChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { tableChanged } from "@hanabi-live/client-core/tablesSlice.ts";
import { userChanged } from "@hanabi-live/client-core/usersSlice.ts";
import { tableIdSchema, userIdSchema } from "@hanabi-live/data";
import { DEFAULT_VARIANT_NAME, defaultOptions } from "@hanabi-live/game";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getVariantRules } from "../test/variantRules.ts";
import type { Game } from "./pregameSlice.ts";
import { gameChanged, returnedTableIdChanged } from "./pregameSlice.ts";

// The table actions open modals, which need the page's dialog.
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
const { Pregame } = await import("./Pregame.tsx");

const TABLE_ID = tableIdSchema.parse(5);

function player(
  userId: number,
  username: string,
  present: boolean,
): Game["players"][number] {
  return {
    userId: userIdSchema.parse(userId),
    username,
    present,
    stats: {
      numGames: 10,
      variant: {
        numGames: 4,
        // This player has not played 3-player games.
        bestScores: [
          {
            numPlayers: 2,
            score: 25,
          },
        ],
      },
    },
  };
}

const game: Game = {
  tableId: TABLE_ID,
  settings: {
    name: "my table",
    maxPlayers: 5,
    options: {
      ...defaultOptions,
      timeControl: {
        baseSeconds: 120,
        perTurnSeconds: 20,
      },
    },
  },
  variant: getVariantRules(DEFAULT_VARIANT_NAME),
  owner: {
    userId: userIdSchema.parse(1),
    username: "alice",
  },
  passwordProtected: true,
  players: [player(1, "alice", true), player(2, "bob", false)],
};

const table = {
  tableId: TABLE_ID,
  settings: game.settings,
  playerNames: ["alice", "bob"],
  spectators: [
    {
      username: "me",
      shadowingPlayerIndex: 1,
    },
    { username: "dave" },
  ],
} as unknown as Table;

const send = vi.fn();

// The test page has no layout, so it has no ResizeObserver.
class ResizeObserverStub {
  observe = vi.fn();
  disconnect = vi.fn();
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

beforeEach(() => {
  store.dispatch(usernameChanged("me"));
  store.dispatch(friendsChanged(["dave"]));
  store.dispatch(joinedTableChanged(TABLE_ID));
  globals.conn = { send } as unknown as Connection;
  send.mockClear();
  store.dispatch(tableChanged(table));
  store.dispatch(
    userChanged({
      userId: userIdSchema.parse(1),
      username: "alice",
      activity: {
        type: "pregame",
        tableId: TABLE_ID,
      },
      hGroupConventions: true,
      hGroupLevel: 3,
      bot: false,
      inactive: false,
    }),
  );
  store.dispatch(gameChanged(game));
  render(
    <Provider store={store}>
      <Pregame />
    </Provider>,
  );
});

afterEach(() => {
  cleanup();
  store.dispatch(gameChanged(undefined));
  store.dispatch(returnedTableIdChanged(undefined));
});

function getOurBox(): HTMLElement {
  return document.querySelector<HTMLElement>("#lobby-pregame-player-3")!;
}

describe("Pregame", () => {
  test("shows the table, its players, and its spectators", () => {
    expect(screen.getByText("my table")).toBeTruthy();
    // The password and the timer.
    expect(
      document.querySelectorAll("#lobby-pregame-options > li"),
    ).toHaveLength(2);

    // A deck of 40 cards after the deal, and 2 turns in the final round, for 25 points.
    expect(
      document.querySelector("#lobby-pregame-starting-stats")!.textContent,
    ).toBe("2p: +17, 0.86");

    const boxes = document.querySelectorAll('[id^="lobby-pregame-player-"]');
    expect(boxes).toHaveLength(2);
    // Alice's best score at the 2 players of this table.
    expect(boxes[0]!.textContent).toContain("Best score (2p)25");
    expect(screen.getByText("Level 3").getAttribute("href")).toContain(
      "level-3",
    );
    expect(boxes[1]!.textContent).toContain("Away");
    // The table has 5 seats, so 3 are open.
    expect(screen.getAllByText("Open seat")).toHaveLength(3);

    const spectators = document.querySelector("#lobby-pregame-spectators")!;
    // Bob's name in our chip says that we view the game as Bob.
    const us = [...spectators.querySelectorAll("li")].find((item) =>
      item.textContent.includes("me"),
    )!;
    expect(us.lastElementChild!.textContent).toBe("bob");
    expect(screen.getByText("dave").className).toBe("tw:text-friend");
  });

  test("a lone player sees the numbers of a 2-player game", () => {
    act(() => {
      store.dispatch(
        gameChanged({
          ...game,
          players: [player(1, "alice", true)],
        }),
      );
    });

    expect(
      document.querySelector("#lobby-pregame-starting-stats")!.textContent,
    ).toBe("2p: +17, 0.86");
    expect(
      document.querySelector("#lobby-pregame-player-1")!.textContent,
    ).toContain("Best score (2p)25");
  });

  test("a spectator shadows a player, and stops shadowing them", () => {
    act(() => {
      screen.getByRole("button", { name: "alice" }).click();
    });
    expect(send).toHaveBeenLastCalledWith(
      "tableSpectate",
      {
        tableId: TABLE_ID,
        shadowingPlayerIndex: 0,
      },
      expect.any(Function),
    );

    // The names are disabled until the server answers.
    const bob = screen.getByRole("button", { name: "bob" });
    expect((bob as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      (send.mock.lastCall![2] as () => void)();
    });
    expect((bob as HTMLButtonElement).disabled).toBe(false);

    // We are already shadowing Bob, so his name has the eyes icon.
    act(() => {
      expect(bob.querySelector("svg")).not.toBeNull();
      bob.click();
    });
    expect(send).toHaveBeenLastCalledWith(
      "tableSpectate",
      {
        tableId: TABLE_ID,
        shadowingPlayerIndex: undefined,
      },
      expect.any(Function),
    );
    act(() => {
      (send.mock.lastCall![2] as () => void)();
    });
  });

  test("our seat pops in when we take it, but not when we go back to it", () => {
    act(() => {
      store.dispatch(
        gameChanged({
          ...game,
          players: [...game.players, player(3, "me", true)],
        }),
      );
    });
    expect(getOurBox().style.transitionDuration).not.toBe("0s");

    act(() => {
      store.dispatch(returnedTableIdChanged(TABLE_ID));
    });
    expect(getOurBox().style.transitionDuration).toBe("0s");
  });
});
