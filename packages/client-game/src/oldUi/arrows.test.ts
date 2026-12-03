import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { defaultSettings } from "@hanabi-live/data";
import { getDefaultVariant, getVariantByRecipe } from "@hanabi-live/game";
import type Konva from "konva";
import { describe, expect, test, vi } from "vitest";

import type { Arrow } from "./controls/Arrow.ts";

vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {},
}));
vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("./HanabiCard.ts", () => ({ HanabiCard: Date }));
vi.mock("./CardLayout.ts", () => ({ CardLayout: Date }));
vi.mock("./controls/StrikeSquare.ts", () => ({ StrikeSquare: Date }));
vi.mock("./getCardOrStackBase.ts", () => ({
  getCardOrStackBase: vi.fn(),
}));
vi.mock("./konvaHelpers.ts", () => ({}));
vi.mock("@hanabi-live/client-core/cardArt/drawPip.ts", () => ({
  drawPip: vi.fn(),
}));
vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({}));
const { globals } = await import("./UiGlobals.ts");
const { set } = await import("./arrows.ts");

describe("clue arrow suit pips", () => {
  test("clears a reused color pip for a Duck clue and a highlight", () => {
    let pipVisible = false;
    const suitPip = {
      sceneFunc: vi.fn(),
      show: vi.fn(() => {
        pipVisible = true;
      }),
      hide: vi.fn(() => {
        pipVisible = false;
      }),
    };
    const arrow = {
      pointingTo: undefined,
      tween: undefined,
      show: vi.fn(),
      moveToTop: vi.fn(),
      rotation: vi.fn(),
      text: {
        rotation: vi.fn(),
        hide: vi.fn(),
        show: vi.fn(),
        text: vi.fn(),
      },
      circle: {
        hide: vi.fn(),
        show: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
      },
      base: {
        stroke: vi.fn(),
        fill: vi.fn(),
      },
      suitPip,
      setAbsolutePosition: vi.fn(),
    } as unknown as Arrow;
    const deck = {
      getAbsolutePosition: () => ({
        x: 10,
        y: 20,
      }),
      width: () => 100,
      height: () => 50,
    } as unknown as Konva.Node;
    const variant = getDefaultVariant();
    store.dispatch(
      settingsChanged({
        ...defaultSettings,
        colorblindMode: true,
      }),
    );
    Object.assign(globals, {
      elements: {
        arrows: [arrow],
        deck,
      },
      layers: {
        arrow: {
          batchDraw: vi.fn(),
        },
      },
      variant,
      state: {
        finished: false,
      },
      animateFast: false,
      isResizing: false,
    });

    const clue = {
      type: "color",
      value: variant.clueColors[0]!,
    } as const;
    set(0, deck, 1, clue, false, true);
    expect(pipVisible).toBe(true);

    // Reuse exactly the same arrow for a Duck clue.
    Object.assign(globals, { variant: getVariantByRecipe("r-y-g-b-p_duck") });
    set(0, deck, 1, clue, false, true);
    expect(pipVisible).toBe(false);

    // Regular clues still render their suit pip when appropriate.
    Object.assign(globals, { variant });
    set(0, deck, 1, clue, false, true);
    expect(pipVisible).toBe(true);

    // Non-clue highlight arrows must not inherit the pip either.
    set(0, deck, undefined, undefined, false, true);
    expect(pipVisible).toBe(false);
  });
});
