// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  joinedTableChanged,
  screenChanged,
  userIdChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { tableIdSchema, userIdSchema } from "@hanabi-live/data";
import { act, cleanup, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { showCreateGame } from "../createGame.ts";
import type { Game } from "../pregame/pregameSlice.ts";
import { gameChanged } from "../pregame/pregameSlice.ts";
import { Nav } from "./Nav.tsx";

vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showWarning: vi.fn() }));
vi.mock("../createGame.ts", () => ({ showCreateGame: vi.fn() }));
vi.mock("../history.ts", () => ({}));
vi.mock("../lobbyPage.ts", () => ({}));
vi.mock("../pregame/pregame.ts", () => ({}));
vi.mock("../watchReplay/WatchReplay.tsx", () => ({}));
vi.mock("../tables/tableActions.ts", () => ({}));

const TABLE_ID = tableIdSchema.parse(5);

function makeGame(maxPlayers: number): Game {
  return {
    tableId: TABLE_ID,
    settings: {
      maxPlayers,
    },
    owner: {
      userId: userIdSchema.parse(1),
      username: "alice",
    },
    players: [
      {
        userId: userIdSchema.parse(1),
        username: "alice",
      },
      {
        userId: userIdSchema.parse(2),
        username: "bob",
      },
    ],
  } as unknown as Game;
}

// The server never replies in these tests.
const send = vi.fn();

function button(id: string) {
  return document.querySelector<HTMLElement>(`#nav-buttons-pregame-${id}`);
}

beforeEach(() => {
  store.dispatch(userIdChanged(userIdSchema.parse(1)));
  store.dispatch(usernameChanged("alice"));
  store.dispatch(joinedTableChanged(TABLE_ID));
  globals.conn = { send } as unknown as Connection;
  store.dispatch(screenChanged(Screen.PreGame));
  send.mockClear();
  store.dispatch(gameChanged(makeGame(2)));
  render(
    <Provider store={store}>
      <Nav />
    </Provider>,
  );
});

afterEach(() => {
  cleanup();
  store.dispatch(gameChanged(undefined));
});

describe("Nav", () => {
  test("the owner starts the game once, until the next pregame message", () => {
    // We are a player, so we can spectate instead.
    expect(button("join")).toBeNull();
    expect(button("spectate")!.classList).not.toContain("disabled");

    act(() => {
      button("start")!.click();
    });
    act(() => {
      button("start")!.click();
    });
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(
      "tableStart",
      {
        tableId: TABLE_ID,
        intendedPlayerIds: [1, 2],
      },
      expect.any(Function),
    );
    expect(button("start")!.classList).toContain("disabled");

    act(() => {
      store.dispatch(gameChanged(makeGame(2)));
    });
    expect(button("start")!.classList).not.toContain("disabled");
  });

  test("a spectator can join only while the table has room", () => {
    act(() => {
      store.dispatch(userIdChanged(userIdSchema.parse(2)));
      store.dispatch(usernameChanged("me"));
    });
    expect(button("start")!.classList).toContain("disabled");
    expect(button("spectate")).toBeNull();
    expect(button("join")!.classList).toContain("disabled");

    act(() => {
      store.dispatch(gameChanged(makeGame(3)));
    });
    expect(button("join")!.classList).not.toContain("disabled");
  });

  test("only a player can change or suggest the options", () => {
    expect(button("change-options")!.classList).not.toContain("disabled");

    // The server refuses the options of a spectator.
    act(() => {
      store.dispatch(userIdChanged(userIdSchema.parse(3)));
      store.dispatch(usernameChanged("me"));
    });
    expect(button("change-options")!.classList).toContain("disabled");
    act(() => {
      button("change-options")!.click();
    });
    expect(showCreateGame).not.toHaveBeenCalled();
  });
});
