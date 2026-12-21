// @vitest-environment jsdom

// After a reconnect in a replay that was opened from a history screen, leaving the replay goes to
// the lobby, not back to the history screen. The server keeps a replay for a short time after its
// viewer disconnects, so the reconnect gets "tableJoined" with the stage "replay". Then
// "websocketInit.ts" calls `closeGame()` and the "tableJoined" handler, which calls `show()` while
// the game screen is still shown. `show()` then records the game screen itself as the screen to
// return to, and loses the history screen.

import { HISTORY_HASH, PATH } from "@hanabi-live/client-core/constants.ts";
import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { assertDefined } from "complete-common";
import { beforeEach, expect, test, vi } from "vitest";
import { gameStarted } from "./gameSlice.ts";
import type { State } from "./types/State.ts";

vi.mock("@hanabi-live/client-core/elementVisibility.ts", () => ({
  fadeIn: vi.fn(),
  hideElement: vi.fn(),
  holdElement: vi.fn(),
  releaseElement: vi.fn(),
  revealElement: vi.fn(),
}));
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => 1,
  getTableId: () => 1,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {},
    ui: undefined,
  },
}));
vi.mock("@hanabi-live/client-core/startupScreen.ts", () => ({
  isWaiting: () => false,
  leave: vi.fn(),
}));
vi.mock(
  import("@hanabi-live/client-core/utils.ts"),
  async (importOriginal) => ({
    ...(await importOriginal()),
    // The element stands in for any type that the caller asks for.
    getHtmlElement: () => document.createElement("div") as never,
  }),
);
vi.mock("./clock.ts", () => ({ reset: vi.fn() }));
vi.mock("./gameCommands.ts", () => ({ loadGameInit: vi.fn() }));
vi.mock("./gameObservers.ts", () => ({ releaseGameObservers: vi.fn() }));
vi.mock("./newUi/newUi.ts", () => ({
  mount: vi.fn(),
  unmount: vi.fn(),
}));
vi.mock("./soundEffects.ts", () => ({ setPlayStartSound: vi.fn() }));
vi.mock("./classicScreen.ts", () => {
  const classic = {
    HanabiUi: class {
      destroy = vi.fn();
    },
    resetGlobals: vi.fn(),
    clearPlayerTimeTooltips: vi.fn(),
    closeAllTooltips: vi.fn(),
  };
  return {
    getClassicScreen: () => classic,
    withClassicScreen: (callback: (loaded: typeof classic) => void) => {
      callback(classic);
    },
  };
});
vi.mock("./keyboard.ts", () => ({ destroy: vi.fn() }));
const gameMain = await import("./main.ts");
const modals = await import("@hanabi-live/client-core/modals.ts");

beforeEach(() => {
  globalThis.history.replaceState(null, "", `${PATH.LOBBY}${HISTORY_HASH}`);
  store.dispatch(screenChanged(Screen.History));
});

test("leaving a replay that was opened from the history goes back to the history", () => {
  gameMain.show(false);
  globalThis.history.replaceState(null, "", `${PATH.REPLAY}/123`);
  expect(store.getState().session.screen).toBe(Screen.Game);

  // "backToLobby" sets the address before it hides the game.
  globalThis.history.replaceState(null, "", PATH.LOBBY);
  gameMain.hide();

  expect(store.getState().session.screen).toBe(Screen.History);
});

test("leaving that replay after a reconnect also goes back to the history", () => {
  gameMain.show(false);
  globalThis.history.replaceState(null, "", `${PATH.REPLAY}/123`);

  // The connection drops and comes back. The server answers our "tableSpectate" with "tableJoined"
  // for the replay, and "websocketInit.ts" closes the game and opens it again.
  gameMain.closeGame();
  gameMain.show(false);
  expect(store.getState().session.screen).toBe(Screen.Game);

  globalThis.history.replaceState(null, "", PATH.LOBBY);
  gameMain.hide();

  expect(store.getState().session.screen).toBe(Screen.History);
});

test("leaving a shared replay that was opened from the history goes to the lobby", () => {
  // The history stays until the shared replay opens, so that the lobby does not show in between.
  gameMain.show(false);
  store.dispatch(
    gameStarted({
      replay: {
        shared: {},
      },
    } as unknown as State),
  );

  globalThis.history.replaceState(null, "", PATH.LOBBY);
  gameMain.hide();

  expect(store.getState().session.screen).toBe(Screen.Lobby);
});

test("opening a game while another is open destroys the old classic screen", async () => {
  const { globals } = await import("@hanabi-live/client-core/Globals.ts");
  gameMain.show(false);
  const oldUi = globals.ui;
  assertDefined(oldUi, "The classic screen was not built.");
  const destroy = vi.spyOn(oldUi, "destroy");

  // A replay's leader returned the table to its pre-game, and then started a new game, maybe in a
  // variant with fewer cards. The old screen's cards must not keep reading the new game's state.
  gameMain.show(true);

  expect(destroy).toHaveBeenCalled();
  expect(globals.ui).not.toBe(oldUi);
});

test("the prompt of a game closes when another game opens on the game screen", () => {
  gameMain.show(false);
  const onSubmit = vi.fn<(answer: string) => void>();
  const onCancel = vi.fn<() => void>();
  modals.showPrompt(
    {
      type: "number",
      title: "Go to turn",
      description: undefined,
      current: undefined,
      label: "Turn",
      value: "1",
      min: "1",
      max: "10",
    },
    onSubmit,
    onCancel,
  );

  // The leader of a shared replay starts the game again. The game screen stays, and shows the new
  // game, so the answer would go to a game that is gone.
  gameMain.show(true);

  expect(modals.isModalVisible()).toBe(false);
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onSubmit).not.toHaveBeenCalled();
});
