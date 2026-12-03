import { getVariantByRecipe } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";

vi.mock("konva", () => ({
  default: {},
}));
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
          hGroupConventions: false,
          keldonMode: false,
        },
      },
    }),
  },
}));
const { globals } = await import("../../UiGlobals.ts");
const { onChanged } = await import("./currentPlayerAreaView.ts");

/** A text of the current player area. */
function mockText() {
  return {
    text: () => "",
    fitText: vi.fn<(text: string) => void>(),
    fill: vi.fn(),
    width: () => 1,
    resize: vi.fn(),
    measureSize: () => ({ height: 0 }),
    x: vi.fn(),
    y: vi.fn(),
    show: vi.fn(),
    hide: vi.fn(),
  };
}

describe("onChanged", () => {
  test("does not say that the player cannot discard at the maximum clues in a variant with an inverted suit", () => {
    // The rules allow a discard at 8 clues there, because a discard can play an orange card.
    const text3 = mockText();
    Object.assign(globals, {
      variant: getVariantByRecipe("r-y-g-b-p-or"),
      options: {
        numPlayers: 2,
      },
      metadata: {
        playerNames: ["Alice", "Bob"],
      },
      animateFast: true,
      lobby: {
        settings: {
          keldonMode: false,
        },
      },
      stage: {
        width: () => 1000,
        height: () => 1000,
      },
      state: {
        metadata: {
          ourPlayerIndex: 0,
        },
        ongoingGame: {
          clueTokens: 8,
          turn: {
            currentPlayerIndex: 1,
          },
          hands: [[], []],
          deck: [],
          stats: {
            doubleDiscardCard: undefined,
          },
        },
      },
      elements: {
        currentPlayerArea: {
          visible: vi.fn(),
          height: () => 100,
          text1: mockText(),
          text2: mockText(),
          text3,
          values: {
            h: 1,
          },
          textValues: {
            w: 1,
          },
          rect1: {
            width: () => 1,
          },
          arrow: {
            rotation: vi.fn(),
          },
        },
        playerHands: [],
      },
      layers: {
        UI: {
          batchDraw: vi.fn(),
        },
      },
    });

    try {
      onChanged(
        {
          visible: true,
          currentPlayerIndex: 1,
        },
        undefined,
      );
    } catch {
      // The arrow needs the real hands. The text is set before it.
    }

    expect(text3.fitText).not.toHaveBeenCalled();
    expect(text3.hide).toHaveBeenCalled();
  });
});
