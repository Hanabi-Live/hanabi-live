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
          realLifeMode: false,
          hGroupConventions: true,
        },
      },
    }),
  },
}));
vi.mock("../../arrows.ts", () => ({}));
vi.mock("../../konvaHelpers.ts", () => ({}));
vi.mock("../../../replay.ts", () => ({}));
const { globals } = await import("../../UiGlobals.ts");
const { onClueTokensOrDoubleDiscardChanged } =
  await import("./gameInfoView.ts");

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
