import { getVariantByRecipe } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => ({
      session: {
        settings: {
          hGroupConventions: true,
        },
      },
    }),
  },
}));
vi.mock("../../arrows.ts", () => ({ hideAll: vi.fn() }));
vi.mock("../../konvaHelpers.ts", () => ({}));
vi.mock("../../../replay.ts", () => ({}));
const { globals } = await import("../../UiGlobals.ts");
const { LABEL_COLOR } = await import("../../constants.ts");
const {
  onCurrentPlayerIndexChanged,
  onClueTokensChanged,
  onClueTokensOrDoubleDiscardChanged,
} = await import("./gameInfoView.ts");

describe("onCurrentPlayerIndexChanged", () => {
  test("hides the turn box of the last player when the game ends", () => {
    const turnRects = [
      {
        hide: vi.fn(),
        show: vi.fn(),
      },
      {
        hide: vi.fn(),
        show: vi.fn(),
      },
    ];
    Object.assign(globals, {
      elements: {
        nameFrames: [],
        playerHandTurnRects: turnRects,
      },
      layers: {
        UI: {
          batchDraw: vi.fn(),
        },
      },
    });

    onCurrentPlayerIndexChanged(1);
    expect(turnRects[1]?.show).toHaveBeenCalledTimes(1);

    // No player has a turn after the game ends.
    onCurrentPlayerIndexChanged(undefined);

    expect(turnRects[1]?.hide).toHaveBeenCalledTimes(2);
    expect(turnRects[1]?.show).toHaveBeenCalledTimes(1);
  });
});

describe("onClueTokensOrDoubleDiscardChanged", () => {
  test("shows no red border at the maximum clues in a variant with an inverted suit", () => {
    // The rules allow a discard at 8 clues there, because a discard can play an orange card.
    const noDiscardBorderVisible = vi.fn();
    const noDoubleDiscardBorderVisible = vi.fn();
    Object.assign(globals, {
      variant: getVariantByRecipe("r-y-g-b-p-or"),
      elements: {
        noDiscardBorder: {
          visible: noDiscardBorderVisible,
        },
        noDoubleDiscardBorder: {
          visible: noDoubleDiscardBorderVisible,
        },
      },
      layers: {
        UI: {
          batchDraw: vi.fn(),
        },
      },
    });

    onClueTokensOrDoubleDiscardChanged({
      clueTokens: 8,
      doubleDiscard: 3,
    });

    expect(noDiscardBorderVisible).toHaveBeenCalledWith(false);
    expect(noDoubleDiscardBorderVisible).toHaveBeenCalledWith(true);
  });
});

describe("onClueTokensChanged", () => {
  test("does not show the maximum clues in a variant with an inverted suit", () => {
    // The rules allow a discard at 8 clues there, because a discard can play an orange card.
    const label = {
      text: vi.fn(),
      fill: vi.fn(),
    };
    const border = {
      stroke: vi.fn(),
      show: vi.fn(),
      hide: vi.fn(),
    };
    Object.assign(globals, {
      variant: getVariantByRecipe("r-y-g-b-p-or"),
      elements: {
        cluesNumberLabel: label,
        scoreAreaBorder: border,
      },
      layers: {
        UI: {
          batchDraw: vi.fn(),
        },
      },
    });

    onClueTokensChanged(8);

    expect(label.fill).toHaveBeenCalledWith(LABEL_COLOR);
    expect(border.show).not.toHaveBeenCalled();
  });
});
