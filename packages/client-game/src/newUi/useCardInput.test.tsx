// @vitest-environment jsdom

import type { CardOrder } from "@hanabi-live/game";
import { getDefaultVariant, getTotalCardsInDeck } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { CardCommand } from "../cardClicks.ts";
import type { State } from "../types/State.ts";
import { LONG_PRESS_MILLISECONDS } from "./cardPointer.ts";
import type { CardInput } from "./useCardInput.ts";
import { useCardInput } from "./useCardInput.ts";

vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));

afterEach(cleanup);

const VARIANT = getDefaultVariant();
const STACK_BASE = getTotalCardsInDeck(VARIANT) as CardOrder;

function Screen({
  onCardMenu,
  onCardTap,
  run,
}: {
  readonly onCardMenu?: () => void;
  readonly onCardTap?: () => void;
  /** Runs the commands of a game in progress. Without it, the screen shows no game. */
  readonly run?: (command: CardCommand, order: CardOrder) => void;
}) {
  const input = useRef<CardInput>(undefined);
  input.current =
    run === undefined
      ? undefined
      : {
          context: {
            state: { finished: false } as State,
            variant: VARIANT,
            identities: [],
          },
          speedrunClicks: false,
          run,
          deleteNote: undefined,
          onHoverCard: vi.fn<() => void>(),
        };
  return (
    <div {...useCardInput(input)}>
      <div data-card-order="0" onClick={onCardTap} onContextMenu={onCardMenu}>
        card
      </div>
      <div data-stack-base={STACK_BASE}>stack base</div>
    </div>
  );
}

/** Sends a pointer event at a time, in milliseconds. */
function sendPointer(
  element: Element,
  type: string,
  pointerType: string,
  time: number,
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(event, {
    pointerType: {
      value: pointerType,
    },
    timeStamp: {
      value: time,
    },
  });
  element.dispatchEvent(event);
}

/** Sends a pointer event of a touch at a time, in milliseconds. */
function sendTouch(element: Element, type: string, time: number) {
  sendPointer(element, type, "touch", time);
}

/** Sends the menu event that a right-click or a long touch makes, and says if it went through. */
function openMenu(element: Element, pointerType: string) {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  element.dispatchEvent(event);
  return !event.defaultPrevented;
}

test("a long touch on a card does not do what a right-click does", () => {
  const onCardMenu = vi.fn<() => void>();
  const { getByText } = render(<Screen onCardMenu={onCardMenu} />);
  const card = getByText("card");

  expect(openMenu(card, "touch")).toBe(false);
  expect(onCardMenu).not.toHaveBeenCalled();

  openMenu(card, "mouse");
  expect(onCardMenu).toHaveBeenCalledOnce();
});

test("a long touch on a card is not a tap", () => {
  const onCardTap = vi.fn<() => void>();
  const { getByText } = render(<Screen onCardTap={onCardTap} />);
  const card = getByText("card");

  // React reads a time of 0 as no time.
  sendTouch(card, "pointerdown", 1);
  sendTouch(card, "click", 1 + LONG_PRESS_MILLISECONDS);
  expect(onCardTap).not.toHaveBeenCalled();

  sendTouch(card, "pointerdown", 2 * LONG_PRESS_MILLISECONDS);
  sendTouch(card, "click", 2 * LONG_PRESS_MILLISECONDS + 1);
  expect(onCardTap).toHaveBeenCalledOnce();
});

test("a key that presses a card after a touch is not a long touch", () => {
  const onCardTap = vi.fn<() => void>();
  const { getByText } = render(<Screen onCardTap={onCardTap} />);
  const card = getByText("card");

  sendTouch(card, "pointerdown", 1);
  sendTouch(card, "click", 2);
  expect(onCardTap).toHaveBeenCalledOnce();

  // Enter or Space on the card makes a click with no pointer, and with no press before it.
  sendPointer(card, "click", "", 2 + LONG_PRESS_MILLISECONDS);
  expect(onCardTap).toHaveBeenCalledTimes(2);
});

/** Taps an element twice with a finger. */
function doubleTap(element: Element) {
  sendTouch(element, "pointerdown", 1);
  sendTouch(element, "click", 2);
  sendTouch(element, "pointerdown", 3);
  sendTouch(element, "click", 4);
}

test("a double tap edits the note of a card", () => {
  const run = vi.fn<(command: CardCommand, order: CardOrder) => void>();
  const { getByText } = render(<Screen run={run} />);

  doubleTap(getByText("card"));

  expect(run).toHaveBeenCalledWith({ type: "editNote" }, 0);
});

test("a double tap does not edit the note of a stack base that takes no notes", () => {
  const run = vi.fn<(command: CardCommand, order: CardOrder) => void>();
  const { getByText } = render(<Screen run={run} />);

  doubleTap(getByText("stack base"));

  expect(run).not.toHaveBeenCalled();
});
