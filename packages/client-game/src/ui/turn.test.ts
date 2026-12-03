import type { CardOrder } from "@hanabi-live/game";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { State } from "../types/State.ts";

const waitingShow = vi.fn();
const waitingHide = vi.fn();
const clueAreaVisible = vi.fn();
vi.mock("./UiGlobals.ts", () => ({
  globals: {
    elements: {
      clueArea: {
        hide: vi.fn(),
        visible: clueAreaVisible,
      },
      waitingOnServer: {
        show: waitingShow,
        hide: waitingHide,
      },
    },
    layers: {
      UI: {
        batchDraw: vi.fn(),
      },
    },
    state: {
      replay: {
        segment: undefined,
      },
    },
  },
}));
vi.mock("./arrows.ts", () => ({ hideAll: vi.fn() }));
vi.mock("./cluePreview.ts", () => ({}));
vi.mock("../gameSession.ts", () => ({ isOpen: () => true }));
const { store } = await import("@hanabi-live/client-core/store.ts");
const { gameStarted, gameCleared, moveSent, sentMoveCleared } =
  await import("../gameSlice.ts");
const { observeSentMove } = await import("./turn.ts");

const play = {
  type: "play",
  order: 0 as CardOrder,
} as const;

let stopObserving: () => void;

beforeEach(() => {
  store.dispatch(gameStarted({} as State));
  vi.clearAllMocks();
  stopObserving = observeSentMove();
});

afterEach(() => {
  stopObserving();
  store.dispatch(gameCleared());
});

describe("observeSentMove", () => {
  test("shows a move that waits for the server until the server refuses it", () => {
    store.dispatch(
      moveSent({
        move: play,
        turnNum: 0,
        queued: false,
      }),
    );
    expect(waitingShow).toHaveBeenCalledOnce();

    store.dispatch(sentMoveCleared());
    expect(waitingHide).toHaveBeenCalledOnce();
    expect(clueAreaVisible).toHaveBeenCalledWith(true);
  });

  test("does not show a queued move", () => {
    store.dispatch(
      moveSent({
        move: play,
        turnNum: 0,
        queued: true,
      }),
    );
    store.dispatch(sentMoveCleared());
    expect(waitingShow).not.toHaveBeenCalled();
    expect(waitingHide).not.toHaveBeenCalled();
  });

  test("leaves the clue area alone when another game clears the move", () => {
    store.dispatch(
      moveSent({
        move: play,
        turnNum: 0,
        queued: false,
      }),
    );
    store.dispatch(gameStarted({} as State));
    expect(waitingHide).not.toHaveBeenCalled();
  });
});
