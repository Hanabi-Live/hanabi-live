// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder, Rank } from "@hanabi-live/game";
import { DEFAULT_VARIANT_RECIPE, getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CardNotes } from "./CardNote.tsx";
import type { getDiscardRows } from "./screenView.ts";

type DiscardView = ReturnType<typeof getDiscardRows>[number][number];

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}

vi.stubGlobal("ResizeObserver", NoResizeObserver);

vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("../oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
const { DiscardPile } = await import("./SharedCards.tsx");

/** The pile ignores clicks in these tests. */
function doNothing() {
  // Nothing to do.
}

const notes: CardNotes = {
  notesHtml: new Map(),
  unreadNotes: new Set(),
  noteCard: undefined,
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

function pile(rows: ReadonlyArray<readonly DiscardView[]>) {
  return (
    <Provider store={store}>
      <DiscardPile
        atMaxClues={false}
        cardWidth={50}
        colorblindMode={false}
        doubleDiscard={false}
        movedCard={undefined}
        notes={notes}
        onShowDiscard={doNothing}
        queueing={false}
        realLifeMode={false}
        reducedMotion={false}
        rows={rows}
        variant={getVariantByRecipe(DEFAULT_VARIANT_RECIPE)}
        zoneState="idle"
      />
    </Provider>
  );
}

afterEach(cleanup);

describe("DiscardPile", () => {
  test("a card stays the same element when a lower rank joins its row", () => {
    const { container, rerender } = render(pile([[discard(10, 3)]]));
    const card = container.querySelector('[data-card-order="10"]');
    expect(card).not.toBeNull();

    rerender(pile([[discard(12, 1), discard(10, 3)]]));
    expect(container.querySelector('[data-card-order="10"]')).toBe(card);
  });
});
