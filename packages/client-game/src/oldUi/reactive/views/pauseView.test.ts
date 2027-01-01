import { beforeEach, describe, expect, test, vi } from "vitest";
import type { PauseState } from "../../../types/PauseState.ts";

/** A game where it is the turn of the other player. */
const OTHER_PLAYER_TURN = {
  playing: true,
  metadata: {
    ourPlayerIndex: 0,
  },
  ongoingGame: {
    turn: {
      currentPlayerIndex: 1,
    },
  },
  replay: {
    hypothetical: undefined,
    ownHypothetical: undefined,
    shared: undefined,
  },
} as const;

const gameState = vi.hoisted<{ current: unknown }>(() => ({
  current: undefined,
}));

/** The player whose clock runs, as the last "clock" message gave it. */
const clockState = vi.hoisted<{ activePlayerIndex: number | undefined }>(
  () => ({ activePlayerIndex: undefined }),
);
vi.mock("../../UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../../gameSession.ts", () => ({
  currentState: () => gameState.current,
}));
vi.mock("../../../clock.ts", () => ({
  getActivePlayerIndex: () => clockState.activePlayerIndex,
}));
const { globals } = await import("../../UiGlobals.ts");
const { onChanged } = await import("./pauseView.ts");

const NOT_PAUSED = {
  pausingPlayerIndex: undefined,
  queued: false,
} as const satisfies PauseState;

const stageFadeVisible = vi.fn();
const timer2Visible = vi.fn();
let fullActionLogVisible = false;

describe("onChanged", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fullActionLogVisible = false;
    gameState.current = OTHER_PLAYER_TURN;
    clockState.activePlayerIndex = 1;
    Object.assign(globals, {
      elements: {
        stageFade: {
          opacity: vi.fn(),
          visible: stageFadeVisible,
        },
        timer2: {
          visible: timer2Visible,
        },
        fullActionLog: {
          visible: () => fullActionLogVisible,
        },
      },
      state: {
        playing: true,
      },
      metadata: OTHER_PLAYER_TURN.metadata,
      layers: {
        UI: {
          batchDraw: vi.fn(),
        },
        UI2: {
          batchDraw: vi.fn(),
        },
        timer: {
          batchDraw: vi.fn(),
        },
      },
    });
  });

  test("hides the dark backdrop when the game continues", () => {
    onChanged(NOT_PAUSED);

    expect(stageFadeVisible).toHaveBeenLastCalledWith(false);
  });

  test("keeps the dark backdrop of the open full action log when the game continues", () => {
    // A click on the backdrop closes the log, so the log needs it.
    fullActionLogVisible = true;

    onChanged(NOT_PAUSED);

    expect(stageFadeVisible).toHaveBeenLastCalledWith(true);
  });

  test("keeps the timer of the other player in our hypothetical during their turn", () => {
    // In a hypothetical, we always move, but the turn in the game is still theirs.
    const hypothetical = {};
    gameState.current = {
      ...OTHER_PLAYER_TURN,
      replay: {
        hypothetical,
        ownHypothetical: hypothetical,
        shared: undefined,
      },
    };

    onChanged(NOT_PAUSED);

    expect(timer2Visible).toHaveBeenLastCalledWith(true);
  });

  test("hides the timer of the other player when no clock runs", () => {
    // The game ended, so the server sent no active player. A queued pause then goes away.
    clockState.activePlayerIndex = undefined;
    gameState.current = {
      ...OTHER_PLAYER_TURN,
      playing: false,
    };

    onChanged(NOT_PAUSED);

    expect(timer2Visible).toHaveBeenLastCalledWith(false);
  });
});
