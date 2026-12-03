import type { PromptModal } from "@hanabi-live/client-core/promptModalSlice.ts";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";
import type { Action } from "./types/actions.ts";

vi.mock("./oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
const showPrompt = vi.hoisted(() =>
  vi.fn<(prompt: PromptModal, onSubmit: (answer: string) => void) => void>(),
);
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showPrompt }));
// The leader's steps through a hypothetical send the place that they show to the server.
const send = vi.hoisted(() => vi.fn());
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
  },
}));
vi.mock("./oldUi/arrows.ts", () => ({}));
vi.mock("./oldUi/getCardOrStackBase.ts", () => ({}));
vi.mock("./oldUi/konvaHelpers.ts", () => ({}));
vi.mock("@hanabi-live/client-core/utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("./reducers/initialStates/initialState.ts");
const replay = await import("./replay.ts");
const { globals } = await import("./oldUi/UiGlobals.ts");
const { store: appStore } = await import("@hanabi-live/client-core/store.ts");
const { gameStarted, gameUpdated } = await import("./gameSlice.ts");
const { newUiShownChanged } = await import("./newUi/newUiSlice.ts");

/** Starts a game with this state in the store, and reads and changes it like a store of its own. */
function startGame(state: State) {
  appStore.dispatch(gameStarted(state));
  return {
    getState: (): State => appStore.getState().game.current!,
    dispatch: (action: Action) => appStore.dispatch(gameUpdated(action)),
  };
}

function setup() {
  const metadata = getDefaultMetadata(2);
  const initial = initialState(metadata);
  const ongoingGame = {
    ...initial.ongoingGame,
    turn: {
      ...initial.ongoingGame.turn,
      segment: 1,
    },
  };
  const store = startGame({
    ...initial,
    visibleState: initial.ongoingGame,
    playing: false,
    finished: true,
    ongoingGame,
    replay: {
      ...initial.replay,
      segment: 1,
      states: [initial.ongoingGame, ongoingGame],
    },
  });
  appStore.dispatch(newUiShownChanged(true));
  Object.defineProperty(globals, "state", {
    configurable: true,
    get: () => store.getState(),
  });
  store.dispatch({
    type: "hypotheticalStart",
    shared: false,
    showDrawnCards: false,
    actions: [],
  });
  return store;
}

describe("stepping back after leaving the replay in our own hypothetical", () => {
  test("does not throw", () => {
    const store = setup();
    store.dispatch({ type: "replayExit" });
    expect(store.getState().replay.segment).toBeUndefined();
    expect(() => {
      replay.back();
    }).not.toThrow();
  });
});
