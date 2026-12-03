// @vitest-environment jsdom
import type { CardOrder } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";

vi.mock("../../UiGlobals.ts", () => ({
  globals: {
    deck: [],
    elements: {
      playStacks: new Map(),
    },
    layers: {
      card: {
        batchDraw: vi.fn(),
      },
    },
  },
}));
vi.mock("../../signalAnimations.ts", () => ({}));
vi.mock("../../stackCompleteAnimation.ts", () => ({}));
vi.mock("./cardsView.ts", () => ({}));
const { globals } = await import("../../UiGlobals.ts");
const { onHoleChanged } = await import("./cardLayoutView.ts");

describe("onHoleChanged", () => {
  test("moves only the new card when the screen is drawn again with cards in the hole", () => {
    // A stand-in for the hole, which holds the layout of each card in it.
    const hole = { children: [] as unknown[] };
    const animateToHole = vi.fn((order: number) => {
      hole.children.push({ card: globals.deck[order] });
    });
    Object.assign(globals, {
      deck: [0, 1, 2].map((order) => ({
        order,
        isStackBase: false,
        animateToHole: () => {
          animateToHole(order);
        },
      })),
    });
    globals.elements.playStacks.set("hole", hole as never);

    // The first call comes when the screen is drawn, such as after a reload.
    onHoleChanged([0, 1] as CardOrder[]);
    animateToHole.mockClear();
    onHoleChanged([0, 1, 2] as CardOrder[]);

    expect(animateToHole.mock.calls).toEqual([[2]]);
  });
});
