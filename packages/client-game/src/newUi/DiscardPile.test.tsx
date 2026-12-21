// @vitest-environment jsdom

import { stubResizeObserver } from "@hanabi-live/client-core/test/stubResizeObserver.ts";
import type { CardOrder, Rank } from "@hanabi-live/game";
import {
  DEFAULT_VARIANT_RECIPE,
  getCardCounts,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { StoreProvider } from "../test/StoreProvider.tsx";
import { stubAnimate } from "../test/stubAnimate.ts";
import type { CardNotes } from "./CardNote.tsx";
import type { DiscardView, MovedCard } from "./viewTypes.ts";

stubResizeObserver();

vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
const { DiscardPile } = await import("./DiscardPile.tsx");

/** The pile ignores clicks in these tests. */
function doNothing() {
  // Nothing to do.
}

const notes: CardNotes = {
  notesHtml: new Map(),
  unreadNotes: new Set(),
  noteCard: undefined,
  noteTurn: 1,
  onRightClickCard: undefined,
  onCloseNote: doNothing,
};

function discard(order: number, rank: Rank): DiscardView {
  return {
    order: order as CardOrder,
    suitIndex: 0,
    rank,
  };
}

function pile(
  rows: ReadonlyArray<readonly DiscardView[]>,
  {
    atMaxClues = false,
    movedCard,
  }: { atMaxClues?: boolean; movedCard?: MovedCard } = {},
) {
  return (
    <DiscardPile
      atMaxClues={atMaxClues}
      cardCounts={getCardCounts(getVariantByRecipe(DEFAULT_VARIANT_RECIPE))}
      cardWidth={50}
      doubleDiscardText={undefined}
      movedCard={movedCard}
      notes={notes}
      onShowDiscard={doNothing}
      queueing={false}
      rows={rows}
      turnPlayerName="Alice"
      variant={getVariantByRecipe(DEFAULT_VARIANT_RECIPE)}
      zoneState="idle"
    />
  );
}

afterEach(cleanup);

describe("DiscardPile", () => {
  test("the pile pulses when the team gets to max clues", () => {
    const animations = stubAnimate();
    const { rerender } = render(pile([]), { wrapper: StoreProvider });
    expect(animations).toHaveLength(0);

    rerender(pile([], { atMaxClues: true }));
    expect(animations).not.toHaveLength(0);
  });

  test("the pile does not pulse when the screen opens at max clues", () => {
    const animations = stubAnimate();
    render(pile([], { atMaxClues: true }), { wrapper: StoreProvider });
    expect(animations).toHaveLength(0);
  });

  test("a card stays the same element when a lower rank joins its row", () => {
    const { container, rerender } = render(pile([[discard(10, 3)]]), {
      wrapper: StoreProvider,
    });
    const card = container.querySelector('[data-card-order="10"]');
    expect(card).not.toBeNull();

    rerender(pile([[discard(12, 1), discard(10, 3)]]));
    expect(container.querySelector('[data-card-order="10"]')).toBe(card);
  });

  test("the outline of a moved card goes around the part that shows below the row under it", () => {
    // The second copy of the 1 is in the second column. In the row below, a 1 in the first column
    // covers the left side of its bottom, so its bottom right still shows.
    const { container } = render(
      pile([[discard(0, 1), discard(1, 1)], [discard(2, 1)]], {
        movedCard: {
          order: 1 as CardOrder,
          slot: 1,
          playerName: "Alice",
          label: undefined,
        },
      }),
      { wrapper: StoreProvider },
    );
    const card = container.querySelector('[data-card-order="1"]');
    const outline = card?.querySelector<SVGSVGElement>(
      "[data-moved-card-marker]",
    );
    expect(outline).not.toBeNull();

    // The outline goes around two parts: the top of the card above the row below, and the bottom
    // right of the card beside the card in the row below.
    const outlineLeft = Number(outline?.style.left.replace("px", ""));
    const parts = [...(outline?.querySelectorAll('rect[fill="black"]') ?? [])];
    expect(parts).toHaveLength(2);
    const partLefts = parts.map(
      (part) => Number(part.getAttribute("x")) + outlineLeft,
    );
    expect(partLefts.some((left) => left > 0)).toBe(true);
  });
});
