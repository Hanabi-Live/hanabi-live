// @vitest-environment jsdom

import { START_CARD_RANK_LABEL } from "@hanabi-live/client-core/constants.ts";
import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { CLOSE_DURATION_IN_MILLISECONDS } from "@hanabi-live/client-core/Tooltip.ts";
import { defaultSettings } from "@hanabi-live/data";
import type { Rank, SuitIndex } from "@hanabi-live/game";
import {
  START_CARD_RANK,
  getDefaultVariant,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  UNKNOWN_SUIT_ABBREVIATION,
  getSuitAbbreviations,
} from "../abbreviations.ts";
import { StoreProvider } from "../test/StoreProvider.tsx";
import { stubAnimate } from "../test/stubAnimate.ts";
import { CardFace } from "./Card.tsx";
import { getCornerParts } from "./CardCorner.tsx";
import type { CardPipsView } from "./viewTypes.ts";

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

function renderCard(trash: boolean, showPossibleCards = true) {
  return (
    <CardFace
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

let animations: ReturnType<typeof stubAnimate>;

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

test("the Reduced motion setting leaves out the fades of a card outside a hand", () => {
  store.dispatch(
    settingsChanged({
      ...defaultSettings,
      reducedMotion: true,
    }),
  );
  try {
    // A card in the discard pile gets only the props that every face has.
    const { container } = render(
      <CardFace
        highlighted
        note
        noteUnread
        rank={1}
        suitIndex={0}
        variant={getDefaultVariant()}
        width={CARD_RECT.width}
      />,
      { wrapper: StoreProvider },
    );

    const dot = container.querySelector<SVGElement>("[data-note-unread]");
    expect(dot).not.toBeNull();
    expect(dot?.style.transition).toBe("");
    const outline = container.querySelector<HTMLElement>(".tw\\:outline-white");
    expect(outline).not.toBeNull();
    expect(outline?.style.transition).toBe("");
  } finally {
    store.dispatch(settingsChanged(defaultSettings));
  }
});

test("colorblind mode shows a question mark for the suit of a card of known rank", () => {
  store.dispatch(
    settingsChanged({
      ...defaultSettings,
      colorblindMode: true,
    }),
  );
  try {
    const { container } = render(
      <CardFace
        rank={1}
        suitIndex={undefined}
        variant={getDefaultVariant()}
        width={CARD_RECT.width}
      />,
      { wrapper: StoreProvider },
    );

    expect(
      container.querySelector<HTMLElement>("[data-card-face]")?.dataset[
        "cornerLabel"
      ],
    ).toBe("?1");
  } finally {
    store.dispatch(settingsChanged(defaultSettings));
  }
});

test("colorblind mode keeps the rank in place when the suit becomes unknown", () => {
  const variantSuitLetters = getSuitAbbreviations(getDefaultVariant());
  function getRankPlace(suitLetter: string) {
    const rank = getCornerParts({
      rank: 1,
      deceptiveRank: undefined,
      suitLetter,
      variantSuitLetters,
      showTurnedOver: false,
    }).find((part) => part.kind === "rank");
    return rank === undefined
      ? undefined
      : ([rank.x, rank.y, rank.scale] as const);
  }

  const knownSuitPlace = getRankPlace(variantSuitLetters[0] ?? "");
  expect(knownSuitPlace).toBeDefined();
  expect(getRankPlace(UNKNOWN_SUIT_ABBREVIATION)).toEqual(knownSuitPlace);
});

test("a START card shows S in its corner, with the suit's letter in colorblind mode", () => {
  for (const suitLetter of [undefined, "R"]) {
    const characters = getCornerParts({
      rank: START_CARD_RANK,
      deceptiveRank: undefined,
      suitLetter,
      variantSuitLetters: ["R"],
      showTurnedOver: false,
    }).map((part) => part.character);
    expect(characters).toEqual(
      suitLetter === undefined
        ? [START_CARD_RANK_LABEL]
        : [suitLetter, START_CARD_RANK_LABEL],
    );
  }
});
