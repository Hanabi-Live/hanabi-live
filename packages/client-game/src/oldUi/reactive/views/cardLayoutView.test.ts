// @vitest-environment jsdom
import { LOCAL_STORAGE_KEY } from "@hanabi-live/client-core/constants.ts";
import type { CardOrder } from "@hanabi-live/game";
import { getDefaultVariant } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { ScoreState } from "../../../scoreEvents.ts";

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
vi.mock("../../signalAnimations.ts", () => ({
  startEmptyDeckAnimation: vi.fn(),
  stopMaxScoreDropAnimation: vi.fn(),
}));
vi.mock("../../stackCompleteAnimation.ts", () => ({}));
vi.mock("./cardsView.ts", () => ({}));
const { globals } = await import("../../UiGlobals.ts");
const { startEmptyDeckAnimation } = await import("../../signalAnimations.ts");
const { onScoreChanged, onHoleChanged } = await import("./cardLayoutView.ts");

describe("onHoleChanged", () => {
  test("moves only the new card when the screen is drawn again with cards in the hole", () => {
    // A stand-in for the hole, which holds the layout of each card in it.
    const children: unknown[] = [];
    const hole = {
      getLayoutChildren: (): readonly unknown[] => children,
    };
    const animateToHole = vi.fn((order: number) => {
      children.push({ card: globals.deck[order] });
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

describe("onScoreChanged", () => {
  test("shows the empty deck in a replay with the animations() console command on", () => {
    localStorage.setItem(LOCAL_STORAGE_KEY.REPLAY_ANIMATIONS, "true");
    Object.assign(globals, {
      animateFast: false,
      variant: getDefaultVariant(),
      state: {
        replay: {
          segment: 40,
        },
      },
    });
    const scoreState = {
      cardsRemainingInTheDeck: 1,
      playStacks: [],
      clueTokens: 8,
      score: 20,
      discardStacks: [],
      stats: {
        maxScore: 25,
      },
    } as unknown as ScoreState;

    onScoreChanged(
      {
        ...scoreState,
        cardsRemainingInTheDeck: 0,
      },
      scoreState,
    );

    expect(startEmptyDeckAnimation).toHaveBeenCalledTimes(1);
    localStorage.removeItem(LOCAL_STORAGE_KEY.REPLAY_ANIMATIONS);
  });
});
