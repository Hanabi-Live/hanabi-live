// @vitest-environment jsdom
import { getTableId } from "@hanabi-live/client-core/joinedTable.ts";
import {
  joinedTableChanged,
  lobbyPageChanged,
  lobbyPanelChanged,
  screenChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { getVariantRules } from "@hanabi-live/client-lobby/test/variantRules.ts";
import type { ServerEventData } from "@hanabi-live/data";
import { tableIdSchema } from "@hanabi-live/data";
import { DEFAULT_VARIANT_NAME } from "@hanabi-live/game";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    currentScreen: "Lobby",
    preloadImages: vi.fn<() => void>(),
    resendDroppedUnattend: vi.fn<() => void>(),
  },
}));
vi.mock("@hanabi-live/client-game/main.ts", () => ({ hide: vi.fn() }));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/sounds.ts", () => ({
  preload: vi.fn<() => void>(),
}));
vi.mock("@hanabi-live/client-lobby/history.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/login.ts", () => ({ hide: vi.fn() }));
vi.mock("./lobby/playerSettings.ts", () => ({}));
vi.mock(
  import("@hanabi-live/client-lobby/pregame/pregame.ts"),
  async (importOriginal) => ({
    ...(await importOriginal()),
    hide: vi.fn<() => void>(),
  }),
);
vi.mock("@hanabi-live/client-lobby/url.ts", () => ({ parseAndGoto: vi.fn() }));
vi.mock("@hanabi-live/client-core/theme.ts", () => ({ setDarkMode: vi.fn() }));
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const lobbyLogin = await import("@hanabi-live/client-lobby/login.ts");
const { loginPageChanged } =
  await import("@hanabi-live/client-lobby/login/loginSlice.ts");
const gameMain = await import("@hanabi-live/client-game/main.ts");
const pregame = await import("@hanabi-live/client-lobby/pregame/pregame.ts");
const url = await import("@hanabi-live/client-lobby/url.ts");
const { welcomeAfterReconnect, lobbyCommands } =
  await import("./lobbyCommands.ts");
const { connectStartupScreen } =
  await import("@hanabi-live/client-core/startupScreen.ts");

// The app connects the startup screen when the page starts.
connectStartupScreen({
  leaveLogin: () => {
    lobbyLogin.hide(false);
  },
  revealHeldGame: vi.fn<() => void>(),
});

const TABLE_ID = tableIdSchema.parse(1);

describe('the "tableLeft" command', () => {
  beforeEach(() => {
    vi.mocked(pregame.hide).mockClear();
    vi.mocked(gameMain.hide).mockClear();
    store.dispatch(joinedTableChanged(TABLE_ID));
  });

  test.each([
    ["PreGame", 1, 0],
    ["Game", 0, 1],
    // The server also sends "tableLeft" after we leave a game or replay, which may return us to a
    // history screen rather than the lobby.
    ["History", 0, 0],
    ["HistoryOtherScores", 0, 0],
    ["Lobby", 0, 0],
  ] as const)(
    "on the %s screen hides the pre-game %i times and the game %i times",
    (screen, pregameCalls, gameCalls) => {
      store.dispatch(screenChanged(Screen[screen]));

      lobbyCommands.get("tableLeft")?.({ tableId: TABLE_ID });

      expect(pregame.hide).toHaveBeenCalledTimes(pregameCalls);
      expect(gameMain.hide).toHaveBeenCalledTimes(gameCalls);
      expect(getTableId()).toBeUndefined();
    },
  );

  test("leaves the URL of a game that the server closes", () => {
    store.dispatch(screenChanged(Screen.Game));
    globalThis.history.replaceState(undefined, "", "/replay/123#5");

    lobbyCommands.get("tableLeft")?.({ tableId: TABLE_ID });

    expect(globalThis.location.pathname).toBe("/lobby");
    expect(globalThis.location.hash).toBe("");
  });

  test("ignores a table that we are not at", () => {
    store.dispatch(screenChanged(Screen.Game));

    lobbyCommands.get("tableLeft")?.({ tableId: tableIdSchema.parse(2) });

    expect(gameMain.hide).not.toHaveBeenCalled();
    expect(getTableId()).toBe(TABLE_ID);
  });
});

describe('the "tableJoined" command', () => {
  beforeEach(() => {
    vi.mocked(gameMain.hide).mockClear();
    store.dispatch(joinedTableChanged(TABLE_ID));
  });

  test("goes from the game screen to the pre-game of a remade table", () => {
    // The leader of a shared replay remade the table. The server moves everyone to its pre-game
    // without "tableLeft", so that the lobby does not show in between.
    store.dispatch(screenChanged(Screen.Game));

    lobbyCommands.get("tableJoined")?.({
      tableId: TABLE_ID,
      stage: "pregame",
    });

    expect(gameMain.hide).toHaveBeenCalledTimes(1);
    expect(store.getState().session.screen).toBe(Screen.PreGame);
    expect(getTableId()).toBe(TABLE_ID);
  });
});

describe('the "welcome" command after a reconnect', () => {
  const welcome = {
    settings: {},
    friends: [],
    blocked: [],
    users: [],
    tables: [],
    playingAtTables: [],
    spectatingAtTables: [],
  } as unknown as ServerEventData["welcome"];

  beforeEach(() => {
    vi.mocked(pregame.hide).mockClear();
    store.dispatch(joinedTableChanged(TABLE_ID));
    store.dispatch(screenChanged(Screen.PreGame));
  });

  test("leaves the pre-game of a table that the server refuses to take us back to", () => {
    vi.mocked(url.parseAndGoto).mockImplementation((_data, onRefused) => {
      onRefused(true);
      return true;
    });

    welcomeAfterReconnect(welcome);

    expect(pregame.hide).toHaveBeenCalledTimes(1);
    expect(getTableId()).toBeUndefined();
  });

  test("stays in the pre-game when the request did not reach the server", () => {
    vi.mocked(url.parseAndGoto).mockImplementation((_data, onRefused) => {
      onRefused(false);
      return true;
    });

    welcomeAfterReconnect(welcome);

    expect(pregame.hide).not.toHaveBeenCalled();
    expect(getTableId()).toBe(TABLE_ID);
  });

  test("goes back only to the pre-game that we still show", () => {
    vi.mocked(url.parseAndGoto).mockReturnValue(true);
    const otherTableId = tableIdSchema.parse(2);

    welcomeAfterReconnect({
      ...welcome,
      playingAtTables: [otherTableId, TABLE_ID],
    });

    expect(
      vi.mocked(url.parseAndGoto).mock.lastCall?.[2]?.playingAtTables,
    ).toEqual([TABLE_ID]);
  });

  test("stays in the lobby, away from a table that we left", () => {
    vi.mocked(url.parseAndGoto).mockReturnValue(false);
    store.dispatch(screenChanged(Screen.Lobby));
    store.dispatch(joinedTableChanged(undefined));

    welcomeAfterReconnect({
      ...welcome,
      playingAtTables: [TABLE_ID],
      spectatingAtTables: [{ tableId: TABLE_ID }],
    });

    // A URL that names the table can still take us there.
    expect(
      vi.mocked(url.parseAndGoto).mock.lastCall?.[0].playingAtTables,
    ).toEqual([TABLE_ID]);
    const returnTo = vi.mocked(url.parseAndGoto).mock.lastCall?.[2];
    expect(returnTo?.playingAtTables).toEqual([]);
    expect(returnTo?.spectatingAtTables).toEqual([]);
  });

  test("keeps the tutorial open", () => {
    vi.mocked(url.parseAndGoto).mockReturnValue(false);
    vi.mocked(lobbyLogin.hide).mockClear();
    store.dispatch(screenChanged(Screen.Login));
    store.dispatch(loginPageChanged("tutorial"));

    welcomeAfterReconnect(welcome);

    expect(lobbyLogin.hide).not.toHaveBeenCalled();
  });

  test("does not show the tutorial again to a new account that is in the lobby", () => {
    vi.mocked(url.parseAndGoto).mockReturnValue(false);
    vi.mocked(lobbyLogin.hide).mockClear();
    store.dispatch(screenChanged(Screen.Lobby));
    store.dispatch(loginPageChanged("lobby"));

    welcomeAfterReconnect({
      ...welcome,
      firstTimeUser: true,
    });

    expect(lobbyLogin.hide).not.toHaveBeenCalledWith(true);
  });
});

describe('the "tableJoined" command', () => {
  test("keeps the page and the panel of a pre-game that we still show", () => {
    store.dispatch(joinedTableChanged(TABLE_ID));
    store.dispatch(screenChanged(Screen.PreGame));
    store.dispatch(lobbyPageChanged("createGame"));
    store.dispatch(lobbyPanelChanged("gameChat"));

    // The server sends this again after a reconnect.
    lobbyCommands.get("tableJoined")?.({
      tableId: TABLE_ID,
      stage: "pregame",
    });

    expect(store.getState().session.lobbyPage).toBe("createGame");
    expect(store.getState().session.lobbyPanel).toBe("gameChat");
  });
});

describe('a "tableJoined" that the server sent before it read our "tableUnattend"', () => {
  test("does not take us back to the table that we just left for the lobby", () => {
    // We were at the table, and pressed "Return to Lobby": `globals.unattendTable` sent
    // "tableUnattend", forgot the table, and recorded it as the table that we left.
    store.dispatch(screenChanged(Screen.Lobby));
    store.dispatch(joinedTableChanged(undefined));
    Object.assign(globals, {
      leftTableId: TABLE_ID,
    });

    // Before the server read our request, the players of the replay started a new pre-game (or the
    // owner of the pre-game started the game). The server sent this to everyone at the table, which
    // still included us. After it, the server reads "tableUnattend" and takes us out.
    lobbyCommands.get("pregame")?.({
      tableId: TABLE_ID,
      players: [],
    } as unknown as ServerEventData["pregame"]);
    lobbyCommands.get("tableJoined")?.({
      tableId: TABLE_ID,
      stage: "pregame",
    });

    // We stay in the lobby, where we asked to go. The server no longer sends us this table.
    expect(store.getState().session.screen).toBe(Screen.Lobby);
    expect(getTableId()).toBeUndefined();
  });
});

describe('a "pregame" that the server sent before it read our "tableUnattend"', () => {
  test("does not replace the pre-game of the table that we joined after", () => {
    const otherTableId = tableIdSchema.parse(2);
    // We left table 1 and joined table 2. The server has not answered that we left table 1.
    lobbyCommands.get("pregame")?.({
      tableId: otherTableId,
      variant: getVariantRules(DEFAULT_VARIANT_NAME),
      players: [],
    } as unknown as ServerEventData["pregame"]);
    store.dispatch(screenChanged(Screen.PreGame));
    store.dispatch(joinedTableChanged(otherTableId));
    Object.assign(globals, {
      leftTableId: TABLE_ID,
    });

    // Someone joined table 1 before the server read our request, so it also told us.
    lobbyCommands.get("pregame")?.({
      tableId: TABLE_ID,
      players: [],
    } as unknown as ServerEventData["pregame"]);

    expect(store.getState().pregame.game?.tableId).toBe(otherTableId);
    expect(getTableId()).toBe(otherTableId);
  });
});
