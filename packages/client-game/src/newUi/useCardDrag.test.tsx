// @vitest-environment jsdom

import type { CardOrder } from "@hanabi-live/game";
import { act, cleanup, render } from "@testing-library/react";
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
  const drag = useCardDrag(onTap);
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
