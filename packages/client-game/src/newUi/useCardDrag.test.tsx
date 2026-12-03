// @vitest-environment jsdom

import type { CardOrder } from "@hanabi-live/game";
import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { useCardDrag } from "./useCardDrag.ts";

vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("./screenActions.ts", () => ({
  canDiscardNow: () => true,
  moveCard: vi.fn<() => void>(),
}));
const { moveCard } = await import("./screenActions.ts");

afterEach(cleanup);

const DECK_ORDER = 49 as CardOrder;

/** The deck is inside the box that plays a card, as on the game screen. */
function Screen({ onTap }: { readonly onTap: () => void }) {
  const drag = useCardDrag(onTap, useRef(undefined));
  return (
    <section ref={drag.playZoneRef}>
      <button
        data-deck
        onPointerDown={(event) => {
          drag.pressCard(DECK_ORDER, event, { discardAllowed: false });
        }}
        type="button"
      />
    </section>
  );
}

function sendPointer(target: EventTarget, type: string, pointerType: string) {
  const event = new MouseEvent(type, {
    bubbles: true,
    clientX: 10,
    clientY: 10,
  });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  act(() => {
    target.dispatchEvent(event);
  });
}

test.each(["touch", "mouse"])(
  "a tap on the deck with a %s opens its menu and does not play its card",
  (pointerType) => {
    const onTap = vi.fn<() => void>();
    const { container } = render(<Screen onTap={onTap} />);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 100, 100),
    );

    sendPointer(
      container.querySelector("[data-deck]")!,
      "pointerdown",
      pointerType,
    );
    sendPointer(globalThis, "pointerup", pointerType);

    expect(moveCard).not.toHaveBeenCalled();
    expect(onTap).toHaveBeenCalledWith(DECK_ORDER);
  },
);

const HAND_ORDER = 3 as CardOrder;

/** A card in a hand, which the screen shows only while `shown` is true. */
function Hand({ shown }: { readonly shown: boolean }) {
  const canHold = useRef<(order: CardOrder) => boolean>(undefined);
  canHold.current = () => shown;
  const drag = useCardDrag(vi.fn<() => void>(), canHold);
  return (
    <button
      data-held={drag.held?.phase ?? "none"}
      onPointerDown={(event) => {
        drag.pressCard(HAND_ORDER, event);
      }}
      type="button"
    />
  );
}

test("a held card is let go when the screen no longer shows it", () => {
  const { container, rerender } = render(<Hand shown />);
  const card = container.querySelector("button")!;

  sendPointer(card, "pointerdown", "mouse");
  sendPointer(globalThis, "pointerup", "mouse");
  // The card waits for its ghost to fly back to the hand.
  expect(card.dataset["held"]).toBe("return");

  // The game ends: no hand takes the card back, so no ghost says that it arrived.
  rerender(<Hand shown={false} />);
  expect(card.dataset["held"]).toBe("none");
});
