// The classic screen's chat window, which the player can move and resize.

import { CHAT_INPUT_ID } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { LOCAL_STORAGE_KEY } from "@hanabi-live/client-core/constants.ts";
import {
  fadeIn,
  isElementShown,
} from "@hanabi-live/client-core/elementVisibility.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import { parseFloatSafe } from "complete-common";
import interact from "interactjs";
import { GAME_CHAT_TEXT_ID } from "../GameChatBox.tsx";

let draggable = false;

/** The smallest size that the player can resize the chat modal to, in pixels. */
const MIN_CHAT_MODAL_SIZE = {
  width: 200,
  height: 200,
} as const;

/** The size of the chat modal before the player has moved or resized it, in percent of the page. */
const DEFAULT_CHAT_MODAL_WIDTH_PERCENT = 20;
const DEFAULT_CHAT_MODAL_HEIGHT_PERCENT = 50;

/** The narrowest that the default chat modal gets, in pixels, so that it is usable on a phone. */
const DEFAULT_CHAT_MODAL_MIN_WIDTH_PIXELS = 300;

/** The gap between the default chat modal and the top and right edges, in percent of the page. */
const DEFAULT_CHAT_MODAL_MARGIN_PERCENT = 1;

const DEFAULT_CHAT_MODAL_WIDTH = `max(${DEFAULT_CHAT_MODAL_WIDTH_PERCENT}%, ${DEFAULT_CHAT_MODAL_MIN_WIDTH_PIXELS}px)`;

const DEFAULT_CHAT_MODAL_LAYOUT = {
  width: DEFAULT_CHAT_MODAL_WIDTH,
  height: `${DEFAULT_CHAT_MODAL_HEIGHT_PERCENT}%`,
  top: `${DEFAULT_CHAT_MODAL_MARGIN_PERCENT}%`,
  left: `calc(${100 - DEFAULT_CHAT_MODAL_MARGIN_PERCENT}% - ${DEFAULT_CHAT_MODAL_WIDTH})`,
} as const;

/**
 * Shows the chat modal where the player last left it, or at its default size and position. Then it
 * scrolls to the newest message.
 */
export function showChatModal(focusInput: boolean): void {
  const modal = getHtmlElement("#game-chat-modal");
  fadeIn(modal);

  resetChatModalLayout(modal);
  moveElement(modal, 0, 0);

  // If there is a stored size + position for the chat box, set that.
  const width = localStorage.getItem(LOCAL_STORAGE_KEY.CHAT_WINDOW_WIDTH) ?? "";
  const height =
    localStorage.getItem(LOCAL_STORAGE_KEY.CHAT_WINDOW_HEIGHT) ?? "";
  const right = parseFloatSafe(
    localStorage.getItem(LOCAL_STORAGE_KEY.CHAT_WINDOW_RIGHT) ?? "",
  );
  const top = parseFloatSafe(
    localStorage.getItem(LOCAL_STORAGE_KEY.CHAT_WINDOW_TOP) ?? "",
  );

  if (
    width !== ""
    && height !== ""
    && right !== undefined
    && top !== undefined
  ) {
    modal.style.width = width;
    modal.style.height = height;

    // The stored width may be a percentage, so measure the modal after applying it.
    const modalWidth = modal.getBoundingClientRect().width;
    modal.style.left = `${window.innerWidth - right - modalWidth}px`;
    modal.style.top = `${top}px`;

    // Just in case, reset the size and position if the stored location puts the chat box offscreen.
    // (This is possible if the window size has changed since the last time.)
    if (isOffscreen(modal)) {
      resetChatModalLayout(modal);
    }
  }

  // Scroll to the bottom of the chat.
  const text = getHtmlElement(`#${GAME_CHAT_TEXT_ID}`);
  text.scrollTop = text.scrollHeight;

  if (focusInput) {
    getHtmlElement(`#${CHAT_INPUT_ID.game}`).focus();
  }
}

/** Gives the chat modal its default size and position. */
function resetChatModalLayout(modal: HTMLElement) {
  Object.assign(modal.style, DEFAULT_CHAT_MODAL_LAYOUT);
}

/** From: https://stackoverflow.com/questions/8897289/how-to-check-if-an-element-is-off-screen */
function isOffscreen(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  return (
    rect.top < 0 // Above the top
    || rect.bottom > window.innerHeight // Below the bottom
    || rect.left < 0 // Left of the left edge
    || rect.right > window.innerWidth // Right of the right edge
  );
}

/** Subroutine to move an element (using the "transform" CSS property). */
function moveElement(element: HTMLElement | SVGElement, x: number, y: number) {
  // Update the element's style.
  element.style.transform = `translate(${x}px, ${y}px)`;

  // Keep the dragged position in the "data-x" & "data-y" attributes.
  element.dataset["x"] = x.toString();
  element.dataset["y"] = y.toString();
}

/** Lets the player move and resize the chat window. */
export function makeChatWindowDraggable(): void {
  if (draggable) {
    return;
  }
  draggable = true;

  // Make the chat modal draggable (using the InteractJS library). The bundled "interactjs" package
  // references "@interactjs/interactjs" which is not installed as a separate package, so
  // typescript-eslint cannot resolve the interact() type or its event types.

  // InteractJS measures the modal when a drag or a resize starts, on the first move of the pointer.
  // If the chat closed after the press, the modal has no size, and InteractJS throws an error.
  // Thus, end any press on the modal as soon as it is hidden.
  const modal = getHtmlElement("#game-chat-modal");
  new MutationObserver(() => {
    if (!isElementShown(modal)) {
      interact.stop();
    }
  }).observe(modal, {
    attributes: true,
    attributeFilter: ["style"],
  });

  interact(".draggable")
    .draggable({
      allowFrom: "#game-chat-modal-header",

      // Keep the modal within the bounds of the page. (The parent is the <body> element.)
      modifiers: [
        interact.modifiers.restrictRect({
          restriction: "parent",
        }),
      ],

      // Define the drag behavior.
      onmove: (event: Interact.InteractEvent) => {
        const { x: oldX, y: oldY } = getDataPosition(event.target);

        // Move it.
        const newX = oldX + event.dx;
        const newY = oldY + event.dy;
        moveElement(event.target, newX, newY);
      },
    })

    .resizable({
      // Resize from all edges and corners.
      edges: {
        // We do not want it to be resizable from the top since it interferes with the area
        // dedicated to moving the div.
        left: true,
        right: true,
        bottom: true,
      },

      ignoreFrom: "#game-chat-modal-header",

      modifiers: [
        // Keep the modal within the bounds of the page. (The parent is the <body> element.)
        interact.modifiers.restrictEdges({
          outer: "parent",
        }),

        // Define a minimum size for the modal.
        interact.modifiers.restrictSize({
          min: MIN_CHAT_MODAL_SIZE,
        }),
      ],
    })

    .on("resizemove", (event: Interact.ResizeEvent) => {
      if (event.deltaRect === undefined) {
        return;
      }

      const { x: oldX, y: oldY } = getDataPosition(event.target);

      // Translate when resizing from top or left edges.
      const newX = oldX + event.deltaRect.left;
      const newY = oldY + event.deltaRect.top;

      // Move it.
      moveElement(event.target, newX, newY);

      // Resize it.
      event.target.style.width = `${event.rect.width}px`;
      event.target.style.height = `${event.rect.height}px`;
    })

    .on("dragend resizeend", (event: Interact.InteractEvent) => {
      // The modal was moved or resized; store its size and its distance from the right and top
      // edges of the window so that it will persist between refreshes. Anchoring to the right edge
      // keeps the modal in the same place relative to the edge when the window size changes.
      const rect = event.target.getBoundingClientRect();
      localStorage.setItem(
        LOCAL_STORAGE_KEY.CHAT_WINDOW_WIDTH,
        event.target.style.width,
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEY.CHAT_WINDOW_HEIGHT,
        event.target.style.height,
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEY.CHAT_WINDOW_RIGHT,
        (window.innerWidth - rect.right).toString(),
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEY.CHAT_WINDOW_TOP,
        rect.top.toString(),
      );
    });
}

/**
 * The position of an element that was moved, which is stored in its "data-x" and "data-y"
 * attributes.
 */
function getDataPosition(element: HTMLOrSVGElement): { x: number; y: number } {
  return {
    x: parseFloatSafe(element.dataset["x"] ?? "") ?? 0,
    y: parseFloatSafe(element.dataset["y"] ?? "") ?? 0,
  };
}
