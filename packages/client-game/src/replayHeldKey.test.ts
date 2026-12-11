import type { PromptModal } from "@hanabi-live/client-core/modalSlice.ts";
import { getDefaultMetadata } from "@hanabi-live/game";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";

vi.mock("./oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
const showPrompt = vi.hoisted(() =>
  vi.fn<(prompt: PromptModal, onSubmit: (answer: string) => void) => void>(),
);
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showPrompt }));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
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
const { gameStarted } = await import("./gameSlice.ts");
const { newUiShownChanged } = await import("./newUi/newUiSlice.ts");

const NUM_SEGMENTS = 10;

/** The frames that the page asked to draw, which the test draws itself. */
let frames: FrameRequestCallback[] = [];
/** The frames that the page no longer wants to draw, by their IDs. */
let canceledFrames = new Set<number>();

/** Shows segment 4 of a finished game with ten segments. */
function setup() {
  frames = [];
  canceledFrames = new Set();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    canceledFrames.add(id);
  });

  const initial = initialState(getDefaultMetadata(2));
  const ongoingGame = {
    ...initial.ongoingGame,
    turn: {
      ...initial.ongoingGame.turn,
      segment: NUM_SEGMENTS - 1,
    },
  };
  appStore.dispatch(
    gameStarted({
      ...initial,
      visibleState: ongoingGame,
      playing: false,
      finished: true,
      ongoingGame,
      replay: {
        ...initial.replay,
        segment: 4,
        states: Array.from({ length: NUM_SEGMENTS }, () => ongoingGame),
      },
    }),
  );
  appStore.dispatch(newUiShownChanged(true));
  Object.defineProperty(globals, "state", {
    configurable: true,
    get: getState,
  });
}

function getState(): State {
  return appStore.getState().game.current!;
}

function drawFrame() {
  const callbacks = frames;
  frames = [];
  for (const [i, callback] of callbacks.entries()) {
    if (!canceledFrames.has(i + 1)) {
      callback(performance.now());
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a held arrow key", () => {
  test("shows only the turn where the steps of a frame end", () => {
    setup();
    replay.forward(true);
    replay.forward(true);
    replay.forward(true);
    expect(getState().replay.segment).toBe(4);
    drawFrame();
    expect(getState().replay.segment).toBe(7);
  });

  test("takes its steps before a press that follows it", () => {
    setup();
    replay.forward(true);
    replay.forward(true);
    replay.back();
    expect(getState().replay.segment).toBe(5);
    drawFrame();
    expect(getState().replay.segment).toBe(5);
  });
});
