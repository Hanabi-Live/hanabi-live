// @vitest-environment jsdom

import type { CardOrder } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type * as Notes from "../notes.ts";
import { stubAnimate } from "../test/stubAnimate.ts";

vi.mock("../gameSession.ts", () => ({
  currentState: () => ({
    visibleState: {
      turn: {
        turnNum: 4,
      },
    },
  }),
  currentVariant: () => getVariantByRecipe("r-y-g-b-p"),
  getLastNote: () => "",
}));
vi.mock("../notes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Notes>()),
  getOurNote: () => "",
}));
const { store } = await import("@hanabi-live/client-core/store.ts");
const { CardNote } = await import("./CardNote.tsx");

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly unobserve = vi.fn();
  readonly disconnect = vi.fn();
}

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  Element.prototype.getAnimations = () => [];
  stubAnimate();
  // The box has a size, so that it has a scale.
  Element.prototype.getBoundingClientRect = () =>
    new DOMRect(100, 100, 100, 100);
});

afterEach(cleanup);

test("each new turn of a note takes the focus", () => {
  const order = 0 as CardOrder;
  render(
    <Provider store={store}>
      <CardNote
        notes={{
          notesHtml: new Map(),
          unreadNotes: new Set(),
          noteCard: order,
          onRightClickCard: undefined,
          onCloseNote: vi.fn<() => void>(),
        }}
        order={order}
      >
        <div data-card-face />
      </CardNote>
    </Provider>,
  );
  const button = screen.getByRole("button", { name: "Add turn" });

  // The focus on a new turn removes the empty turn before it. So the second new turn is at the
  // place of the first one.
  for (let i = 0; i < 2; i++) {
    fireEvent.click(button);
    expect(document.activeElement).toBe(
      screen.getAllByLabelText("Turn").at(-1),
    );
    expect(screen.getAllByLabelText("Turn").at(-1)).toHaveProperty("value", "");
  }
});
