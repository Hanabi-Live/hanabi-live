import { getDefaultMetadata, getDefaultVariant } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("./arrows.ts", () => ({
  hideAll: vi.fn(),
  set: vi.fn(),
  isPotentialClueShown: vi.fn(),
}));
vi.mock("../sendMove.ts", () => ({ sendMove: vi.fn() }));
vi.mock("./cluePreview.ts", () => ({
  setPotentialClue: vi.fn(),
  hide: vi.fn(),
}));
vi.mock("./reactive/views/cluesView.ts", () => ({}));
vi.mock("./misplayAnimation.ts", () => ({}));
const { CardLayout } = await import("./CardLayout.ts");

/** A hand with the methods of a real `CardLayout`. */
function fakeHand(children: readonly unknown[]): object {
  return Object.assign(Object.create(CardLayout.prototype) as object, {
    children,
  });
}
const { globals } = await import("./UiGlobals.ts");
const arrows = await import("./arrows.ts");
const cluePreview = await import("./cluePreview.ts");
const { sendMove } = await import("../sendMove.ts");
const { checkLegal, give } = await import("./clues.ts");

describe("hypothetical clue matching", () => {
  const clue = {
    type: "rank",
    value: 1,
  } as const;

  /**
   * Selects a rank 1 clue to a hand of one card, which shows its rank, and returns the card and the
   * mock that enables the "Give Clue" button.
   */
  function selectClue(hypotheticalCard: {
    readonly identity: {
      readonly suitIndex: number | undefined;
      readonly rank: number | undefined;
    };
    readonly possibilities: ReadonlyArray<readonly [number, number]>;
  }) {
    const metadata = getDefaultMetadata(2);
    const variant = getDefaultVariant();
    const card = {
      state: {
        order: 0,
      },
      getHypotheticalCard: () => ({
        order: 0,
        visibleRank: 1,
        visibleSuitIndex: undefined,
        ...hypotheticalCard,
      }),
      visibleRank: 1,
      visibleSuitIndex: undefined,
    };
    const setEnabled = vi.fn();
    Object.assign(globals, {
      metadata,
      variant,
      options: metadata.options,
      state: {
        replay: {
          hypothetical: {},
        },
        visibleState: {
          clues: [],
          turn: {
            currentPlayerIndex: 0,
          },
        },
      },
      elements: {
        clueTargetButtonGroup2: {
          getPressed: () => ({ targetPlayerIndex: 1 }),
        },
        clueTypeButtonGroup: {
          getPressed: () => ({ clue }),
        },
        giveClueButton: {
          setEnabled,
        },
        playerHands: [
          fakeHand([]),
          fakeHand([
            {
              card,
              children: [{}],
            },
          ]),
        ],
      },
    });

    vi.mocked(arrows.set).mockClear();
    checkLegal();

    return {
      card,
      setEnabled,
    };
  }

  test("uses the layout card rather than its first Konva child", () => {
    const { card, setEnabled } = selectClue({
      identity: {
        suitIndex: 0,
        rank: 1,
      },
      possibilities: [[0, 1]],
    });

    expect(setEnabled).toHaveBeenCalledWith(true);
    expect(arrows.set).toHaveBeenCalledWith(0, card, undefined, clue, true);
  });

  test("does not touch a card of unknown identity, as when the clue is planned", () => {
    const { setEnabled } = selectClue({
      identity: {
        suitIndex: undefined,
        rank: undefined,
      },
      // The card is a 1 of an unknown suit, so every card that it can be matches the clue.
      possibilities: [
        [0, 1],
        [1, 1],
      ],
    });

    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(arrows.set).not.toHaveBeenCalled();
  });
});

describe("giving a clue", () => {
  test("hides the clue preview before the clue is planned", () => {
    const metadata = getDefaultMetadata(2);
    const variant = getDefaultVariant();
    const clue = {
      type: "rank",
      value: 1,
    } as const;
    Object.assign(globals, {
      metadata,
      variant,
      uiClickTime: 0,
      state: {
        ongoingGame: {
          turn: {
            currentPlayerIndex: 0,
          },
        },
        replay: {
          hypothetical: {
            ongoing: {
              clueTokens: 8,
            },
          },
        },
      },
      elements: {
        clueTargetButtonGroup2: {
          getPressed: () => ({ targetPlayerIndex: 1 }),
        },
        clueTypeButtonGroup: {
          getPressed: () => ({ clue }),
        },
        giveClueButton: {
          enabled: true,
        },
      },
    });
    vi.mocked(sendMove).mockImplementation(() => {
      expect(cluePreview.hide).toHaveBeenCalled();
    });

    give();

    expect(sendMove).toHaveBeenCalledOnce();
  });
});
