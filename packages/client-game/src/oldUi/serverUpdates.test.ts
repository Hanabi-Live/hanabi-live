import { describe, expect, test, vi } from "vitest";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    ui: {},
  },
}));
vi.mock("@hanabi-live/client-core/store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => ({
      game: {
        current: undefined,
      },
    }),
  },
}));
vi.mock("../gameSlice.ts", () => ({}));
vi.mock("./arrows.ts", () => ({}));
vi.mock("./drawUi.ts", () => ({}));
vi.mock("../noteCheckImpossibility.ts", () => ({
  checkNoteImpossibility: vi.fn(),
  possibleCardsFromNoteAndClues: vi.fn(),
}));
vi.mock("./HanabiCardMouse.ts", () => ({
  registerMouseHandlers: vi.fn(),
  setCursor: vi.fn(),
  setEmpathyOnHand: vi.fn(),
}));
vi.mock("../notes.ts", () => ({}));
vi.mock("./notes.ts", () => ({
  setAllCardIndicators: vi.fn(),
}));
vi.mock("./LayoutChild.ts", () => ({ LayoutChild: vi.fn() }));
const { HanabiCard } = await import("./HanabiCard.ts");
const { globals } = await import("./UiGlobals.ts");
const { checkNoteImpossibility } = await import("../noteCheckImpossibility.ts");
const { drawAllNotes } = await import("./serverUpdates.ts");

describe("drawAllNotes", () => {
  test("does not warn about notes that were checked when they were written", () => {
    function fakeCard(isStackBase: boolean) {
      return Object.assign(Object.create(HanabiCard.prototype) as object, {
        isStackBase,
        order: 0,
        fallbackState: {},
        variant: {
          suits: [{}],
        },
        setBareImage: vi.fn(),
        updatePips: vi.fn(),
        setBorder: vi.fn(),
        setRaiseAndShadowOffset: vi.fn(),
      });
    }
    const card = fakeCard(false);
    const stackBase = fakeCard(true);
    Object.assign(globals, {
      variant: {
        suits: [{}],
        ranks: [1],
        criticalRanks: [],
        abundantRanks: [],
      },
      deck: [card],
      stackBases: [stackBase],
      state: {
        // The note names a card that the clues have since ruled out.
        notes: {
          ourNotes: [{ possibilities: [[0, 1]] }],
        },
        visibleState: {
          deck: [{}],
        },
      },
      metadata: {
        ourPlayerIndex: 0,
      },
      layers: {
        card: {
          batchDraw: vi.fn(),
        },
      },
    });

    drawAllNotes();

    expect(checkNoteImpossibility).not.toHaveBeenCalled();
    expect(card.setBareImage).toHaveBeenCalled();
    expect(stackBase.setBareImage).toHaveBeenCalled();
  });
});
