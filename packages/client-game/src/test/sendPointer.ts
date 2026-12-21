import { act } from "@testing-library/react";

/**
 * Sends a pointer event, as a `MouseEvent` with a `pointerType`, since jsdom has no `PointerEvent`.
 * The pointer is at (10, 10). The event happens at `time`, in milliseconds, when it is given.
 * Returns whether the event went through: no handler prevented its default action.
 */
export function sendPointer(
  target: EventTarget,
  type: string,
  pointerType: string,
  time?: number,
): boolean {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 10,
    clientY: 10,
  });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  if (time !== undefined) {
    Object.defineProperty(event, "timeStamp", { value: time });
  }
  act(() => {
    target.dispatchEvent(event);
  });
  return !event.defaultPrevented;
}
