// How the redesigned game screen reads the pointer of a click on a card. "../cardClicks.ts" decides
// what the click does.

import { DOUBLE_TAP_DELAY_MILLISECONDS } from "../constants.ts";

/** A touch held down at least this long is a long press, not a tap, as on the classic screen. */
export const LONG_PRESS_MILLISECONDS = DOUBLE_TAP_DELAY_MILLISECONDS;

/** Whether a pointer drags a card that the player can move: the mouse, a touch, or a pen. */
export function isDragPointer(pointerType: string): boolean {
  return (
    pointerType === "mouse" || pointerType === "touch" || pointerType === "pen"
  );
}

/** The pointer of a click, or an empty string for a key. */
export function getPointerType(event: React.MouseEvent): string {
  const { nativeEvent } = event;
  return "pointerType" in nativeEvent
    && typeof nativeEvent.pointerType === "string"
    ? nativeEvent.pointerType
    : "";
}

/**
 * Whether a click came from a pointer that drags the card (see `isDragPointer`), and not from a
 * key. A key opens the card's note popup.
 */
export function isDragClick(event: React.MouseEvent): boolean {
  return isDragPointer(getPointerType(event));
}
