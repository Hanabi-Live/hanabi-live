import { getVariantByRecipe } from "@hanabi-live/game";
import type Konva from "konva";
import { describe, expect, test, vi } from "vitest";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("../morph.ts", () => ({}));
vi.mock("@hanabi-live/client-core/sounds.ts", () => ({ play: vi.fn() }));
vi.mock("../confirmMove.ts", () => ({
  confirmDiscard: vi.fn(),
  confirmPlay: vi.fn(),
}));
vi.mock("./cursor.ts", () => ({
  getElementDragLocation: () => "discardArea",
}));
vi.mock("./reactive/views/draggableView.ts", () => ({
  draggablePlayerIndex: () => 0,
}));
vi.mock("../sendMove.ts", () => ({}));
const setCursor = vi.fn();
vi.mock("./HanabiCardMouse.ts", () => ({ setCursor }));
const { LayoutChild } = await import("./LayoutChild.ts");
const { confirmPlay, confirmDiscard } = await import("../confirmMove.ts");
const { globals } = await import("./UiGlobals.ts");

describe("LayoutChild initialization without a pointer", () => {
  test.each([
    null,
    {
      x: 10,
      y: 20,
    },
  ])("updates drag state with pointer %p", (pointer) => {
    const shape = {};
    const getIntersection = vi.fn(
      (_pointer: Readonly<{ x: number; y: number }>) => shape,
    );
    setCursor.mockClear();
    const draggable = vi.fn();
    const child = {
      shouldBeDraggable: () => true,
      draggable,
      on: vi.fn(),
      off: vi.fn(),
      dragEnd: vi.fn(),
      card: {
        isAncestorOf: () => true,
      },
    } as unknown as InstanceType<typeof LayoutChild>;
    Object.assign(globals, {
      state: {
        visibleState: {
          turn: {
            currentPlayerIndex: 0,
          },
        },
      },
      stage: {
        getPointersPositions: () => (pointer === null ? [] : [pointer]),
        getPointerPosition: () => pointer,
        getIntersection,
      },
    });
    expect(() => {
      LayoutChild.prototype.checkSetDraggable.call(child);
    }).not.toThrow();
    expect(draggable).toHaveBeenCalledWith(true);
    if (pointer === null) {
      expect(getIntersection).not.toHaveBeenCalled();
      expect(setCursor).not.toHaveBeenCalled();
    } else {
      expect(getIntersection).toHaveBeenCalledWith(pointer);
      expect(setCursor).toHaveBeenCalledTimes(1);
    }
  });
});

describe("a drag to the discard pile", () => {
  test("discards at the maximum clues in a variant with an inverted suit", () => {
    vi.stubGlobal("MouseEvent", vi.fn());
    const continueDragAction = vi.fn();
    const child = {
      parent: {},
      card: {
        dispatchEvent: vi.fn(),
      },
      draggable: vi.fn(),
      off: vi.fn(),
      continueDragAction,
    } as unknown as InstanceType<typeof LayoutChild>;
    Object.assign(globals, {
      variant: getVariantByRecipe("r-y-g-b-p-or"),
      state: {
        ongoingGame: {
          clueTokens: 8,
        },
        replay: {
          hypothetical: undefined,
        },
      },
      elements: {},
    });

    LayoutChild.prototype.dragEnd.call(child, {
      evt: new MouseEvent("mouseup"),
    } as Konva.KonvaEventObject<DragEvent>);

    vi.unstubAllGlobals();

    expect(continueDragAction).toHaveBeenCalledWith("discardArea");
  });

  test("makes no move when the screen is destroyed during the drag", () => {
    // Konva ends the drag of a card that it removes, such as when the player leaves the game,
    // before it removes the card from its layout. That "dragend" has no mouse event.
    vi.stubGlobal("MouseEvent", vi.fn());
    const continueDragAction = vi.fn();
    const child = {
      parent: {},
      card: {
        dispatchEvent: vi.fn(),
      },
      draggable: vi.fn(),
      off: vi.fn(),
      continueDragAction,
    } as unknown as InstanceType<typeof LayoutChild>;

    LayoutChild.prototype.dragEnd.call(
      child,
      {} as Konva.KonvaEventObject<DragEvent>,
    );

    vi.unstubAllGlobals();

    expect(continueDragAction).not.toHaveBeenCalled();
  });
});

describe("a drag from a turn of the in-game replay", () => {
  test.each([
    ["playArea", confirmPlay],
    ["discardArea", confirmDiscard],
  ] as const)("checks the card of the current turn for %s", (area, confirm) => {
    const oldCard = { order: 3 };
    const currentCard = { order: 3 };
    const child = {
      parent: {},
      card: {
        order: 3,
        state: oldCard,
      },
    } as unknown as InstanceType<typeof LayoutChild>;
    Object.assign(globals, {
      state: {
        ongoingGame: {
          deck: [undefined, undefined, undefined, currentCard],
        },
        replay: {
          hypothetical: undefined,
        },
      },
    });

    LayoutChild.prototype.continueDragAction.call(child, area);

    expect(vi.mocked(confirm).mock.lastCall?.[0]).toBe(currentCard);
  });
});
