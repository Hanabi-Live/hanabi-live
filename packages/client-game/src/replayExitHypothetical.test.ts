import type { PromptModal } from "@hanabi-live/client-core/modalSlice.ts";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";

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
const replay = await import("./replay.ts");
const { globals } = await import("./oldUi/UiGlobals.ts");
const { store: appStore } = await import("@hanabi-live/client-core/store.ts");
const { startGame, finishedReplayState } =
  await import("./test/replayStore.ts");
const { newUiShownChanged } = await import("./newUi/newUiSlice.ts");

function setup() {
  const store = startGame(
    finishedReplayState(getDefaultMetadata(2), {
      segments: 2,
      segment: 1,
    }),
  );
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
