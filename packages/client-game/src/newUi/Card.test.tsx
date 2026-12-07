// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import { CLOSE_DURATION_IN_MILLISECONDS } from "@hanabi-live/client-core/Tooltip.ts";
import type { Rank, SuitIndex } from "@hanabi-live/game";
import { getDefaultVariant, getVariantByRecipe } from "@hanabi-live/game";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { stubAnimate } from "../test/stubAnimate.ts";
import { CardFace } from "./Card.tsx";
import type { CardPipsView } from "./tableView.ts";

/** Where the card is in these tests, in the window's pixels, since jsdom has no layout. */
const CARD_RECT = {
  left: 400,
  top: 300,
  width: 60,
  height: 84,
} as const;

const PIPS = {
  suits: [],
  ranks: [],
  bubble: {
    suits: [
      {
        suitIndex: 0,
        ruledOutBy: undefined,
        positive: false,
        ranks: [1],
        removed: [],
      },
    ],
  },
} as const satisfies CardPipsView;

/** Gives the card the store, which it reads the settings from. */
function StoreProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Provider store={store}>{children}</Provider>;
}

function renderCard(trash: boolean, showPossibleCards = true) {
  return (
    <CardFace
      colorblindMode={false}
      pips={PIPS}
      rank={undefined}
      showPossibleCards={showPossibleCards}
      suitIndex={undefined}
      trash={trash}
      variant={getDefaultVariant()}
      width={CARD_RECT.width}
    />
  );
}

/** A stand-in for jsdom, which has no layout. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}

let animations = stubAnimate();

/** Waits for the bubble of possible cards to fade out. */
function waitForBubbleToClose() {
  act(() => {
    vi.advanceTimersByTime(CLOSE_DURATION_IN_MILLISECONDS);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  animations = stubAnimate();
  // An element that is on the page is where the card is. One that is not measures as nothing at the
  // top left, as it does in a browser.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function getRect(this: Element) {
      return this.isConnected
        ? new DOMRect(
            CARD_RECT.left,
            CARD_RECT.top,
            CARD_RECT.width,
            CARD_RECT.height,
          )
        : new DOMRect();
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("the bubble follows the card when the card stops being trash", () => {
  // Holding the pointer down on a hand shows its holder's view, where a card that is trash may not
  // be.
  const { container, rerender } = render(renderCard(true), {
    wrapper: StoreProvider,
  });
  const face = container.querySelector("[data-card-face]");
  expect(face).not.toBeNull();
  fireEvent.pointerEnter(face!);
  act(() => {
    rerender(renderCard(false));
  });

  // The face is the same element, so the pointer leaving it closes the bubble.
  expect(container.querySelector("[data-card-face]")).toBe(face);
  const bubble = document.querySelector("[data-possible-cards]");
  expect((bubble?.parentElement as HTMLElement | null)?.style.left).toBe(
    `${CARD_RECT.left + CARD_RECT.width / 2}px`,
  );
  fireEvent.pointerLeave(face!);
  waitForBubbleToClose();
  expect(document.querySelector("[data-possible-cards]")).toBeNull();
});

test("the bubble stays closed when the card missed the pointer leaving it", () => {
  const { container, rerender } = render(renderCard(false, false), {
    wrapper: StoreProvider,
  });
  const face = container.querySelector("[data-card-face]");
  expect(face).not.toBeNull();
  // The card gets the "pointerenter" but not the "pointerleave". In jsdom, nothing matches
  // ":hover", so the pointer is no longer over the card.
  fireEvent.pointerEnter(face!);
  act(() => {
    rerender(renderCard(false));
  });

  expect(animations).toHaveLength(0);
  waitForBubbleToClose();
  expect(document.querySelector("[data-possible-cards]")).toBeNull();
});

test("the bubble fades out when the card stops showing its holder's view", () => {
  // Holding the pointer down on another player's hand shows what they know about their cards. When
  // the button comes up, each card shows its face again and has no bubble.
  const { container, rerender } = render(renderCard(false), {
    wrapper: StoreProvider,
  });
  const face = container.querySelector("[data-card-face]");
  expect(face).not.toBeNull();
  fireEvent.pointerEnter(face!);
  expect(document.querySelector("[data-possible-cards]")).not.toBeNull();

  act(() => {
    rerender(
      <CardFace
        colorblindMode={false}
        pips={undefined}
        rank={1}
        showPossibleCards={false}
        suitIndex={0}
        variant={getDefaultVariant()}
        width={CARD_RECT.width}
      />,
    );
  });
  expect(document.querySelector("[data-possible-cards]")).not.toBeNull();
  waitForBubbleToClose();
  expect(document.querySelector("[data-possible-cards]")).toBeNull();
});

test.each(["r-y-g", "r-y-g-b", "r-y-g-b-p", "r-y-g-b-p-t"])(
  "the suit pips of a card in %s take at most two rows",
  (variantRecipe) => {
    // Every suit and every rank is still possible, which is the most pips that a card shows.
    const variant = getVariantByRecipe(variantRecipe);
    const pips = {
      suits: variant.suits.map((_suit, i) => ({
        suitIndex: i as SuitIndex,
        ruledOutBy: undefined,
        positive: false,
      })),
      ranks: variant.ranks.map((rank: Rank) => ({
        rank,
        ruledOutBy: undefined,
        positive: false,
      })),
      bubble: undefined,
    } as const satisfies CardPipsView;
    const { container } = render(
      <CardFace
        colorblindMode={false}
        pips={pips}
        rank={undefined}
        showPossibleCards={false}
        suitIndex={undefined}
        variant={variant}
        width={CARD_RECT.width}
      />,
      { wrapper: StoreProvider },
    );

    const rows = [...container.querySelectorAll("[data-suit-row]")];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(2);
    expect(rows.reduce((count, row) => count + row.children.length, 0)).toBe(
      variant.suits.length,
    );
  },
);

test("the clue token of a trash card does not fade with the card", () => {
  const { container } = render(
    <CardFace
      clueMarker={{
        marker: {
          type: "rank",
          label: "1",
        },
        touchedBefore: false,
      }}
      colorblindMode={false}
      rank={1}
      suitIndex={0}
      trash
      variant={getDefaultVariant()}
      width={CARD_RECT.width}
    />,
    { wrapper: StoreProvider },
  );

  const face = container.querySelector<HTMLElement>("[data-card-face]");
  expect(face?.style.opacity).not.toBe("1");
  const marker = container.querySelector("[data-clue-marker]");
  expect(marker).not.toBeNull();
  expect(face?.contains(marker)).toBe(false);
});

test("colorblind mode shows a question mark for the suit of a card of known rank", () => {
  const { container } = render(
    <CardFace
      colorblindMode
      rank={1}
      suitIndex={undefined}
      variant={getDefaultVariant()}
      width={CARD_RECT.width}
    />,
    { wrapper: StoreProvider },
  );

  expect(container.querySelector("[data-suit-letter]")?.textContent).toBe("?");
});

test("colorblind mode keeps the rank in place when the suit becomes unknown", async () => {
  // The test environment has no fonts and cannot measure text. Thus, the stubs give "?" a narrower
  // shape than the letters.
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: {
      check: () => true,
      load: async () => {
        await Promise.resolve();
        return [];
      },
    },
  });
  // The pips also draw on a canvas, so every other method of the context does nothing.
  const context = new Proxy(
    {
      measureText: (text: string) => ({
        actualBoundingBoxAscent: 70,
        actualBoundingBoxDescent: 0,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: text === "?" ? 40 : 60,
      }),
    },
    {
      get: (target, property): unknown =>
        Reflect.get(target, property) ?? (() => undefined),
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );

  try {
    const variant = getDefaultVariant();
    const { container, rerender } = render(
      <CardFace
        colorblindMode
        rank={1}
        suitIndex={0}
        variant={variant}
        width={CARD_RECT.width}
      />,
      { wrapper: StoreProvider },
    );
    function getRankTransform() {
      return container
        .querySelector("[data-suit-letter]")
        ?.closest("svg")
        ?.querySelector("path")
        ?.getAttribute("transform");
    }
    // The card measures the letters again when their font loads. Waiting for it keeps the render
    // that follows inside the test, before the test environment is torn down.
    await act(async () => {
      await Promise.resolve();
    });
    const knownSuitTransform = getRankTransform();

    rerender(
      <CardFace
        colorblindMode
        rank={1}
        suitIndex={undefined}
        variant={variant}
        width={CARD_RECT.width}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(knownSuitTransform).toBeDefined();
    expect(getRankTransform()).toBe(knownSuitTransform);
  } finally {
    // @ts-expect-error The stub is an own property, which the test removes.
    delete document.fonts;
  }
});
