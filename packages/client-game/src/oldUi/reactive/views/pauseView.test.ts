import { beforeEach, describe, expect, test, vi } from "vitest";
import type { PauseState } from "../../../types/PauseState.ts";

vi.mock("../../UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../../isOurTurn.ts", () => ({
  isOurTurn: () => false,
}));
const { globals } = await import("../../UiGlobals.ts");
const { onChanged } = await import("./pauseView.ts");

const NOT_PAUSED = {
  pausingPlayerIndex: undefined,
  queued: false,
} as const satisfies PauseState;

const stageFadeVisible = vi.fn();
let fullActionLogVisible = false;

describe("onChanged", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fullActionLogVisible = false;
    Object.assign(globals, {
      elements: {
        stageFade: {
          opacity: vi.fn(),
          visible: stageFadeVisible,
        },
        fullActionLog: {
          visible: () => fullActionLogVisible,
        },
      },
      state: {
        playing: true,
      },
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
});
