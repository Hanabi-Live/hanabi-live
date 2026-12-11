// The classic screen's chat window, which the player can move and resize.

import { LOCAL_STORAGE_KEY } from "@hanabi-live/client-core/constants.ts";
import { isElementShown } from "@hanabi-live/client-core/elementVisibility.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import { parseFloatSafe } from "complete-common";
import interact from "interactjs";
import { moveElement } from "../chat.ts";

let draggable = false;

/** The smallest size that the player can resize the chat modal to, in pixels. */
const MIN_CHAT_MODAL_SIZE = {
  width: 200,
  height: 200,
} as const;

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
        // The old position is stored in the "data-x" and "data-y" attributes.
        const oldXString = event.target.dataset["x"] ?? "";
        const oldYString = event.target.dataset["y"] ?? "";
        const oldX = parseFloatSafe(oldXString) ?? 0;
        const oldY = parseFloatSafe(oldYString) ?? 0;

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

      // The old position is stored in the "data-x" and "data-y" attributes.
      const oldXString = event.target.dataset["x"] ?? "";
      const oldYString = event.target.dataset["y"] ?? "";
      const oldX = parseFloatSafe(oldXString) ?? 0;
      const oldY = parseFloatSafe(oldYString) ?? 0;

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
