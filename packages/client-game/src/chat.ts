// In-game chat

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { addChatBox } from "@hanabi-live/client-core/chat.ts";
import { CHAT_INPUT_ID } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { LOCAL_STORAGE_KEY } from "@hanabi-live/client-core/constants.ts";
import {
  fadeIn,
  fadeOut,
  isElementShown,
} from "@hanabi-live/client-core/elementVisibility.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import { parseFloatSafe } from "complete-common";
import { flushSync } from "react-dom";
import { GAME_CHAT_TEXT_ID } from "./GameChatBox.tsx";
import { gameChatLineAdded, gameChatUnreadChanged } from "./gameChatSlice.ts";
import { focusChatWindow } from "./newUi/chatWindow.ts";
import { newUiChatOpenChanged } from "./newUi/newUiSlice.ts";

/** The size of the chat modal before the player has moved or resized it, in percent of the page. */
const DEFAULT_CHAT_MODAL_WIDTH_PERCENT = 20;
const DEFAULT_CHAT_MODAL_HEIGHT_PERCENT = 50;

/** The narrowest that the default chat modal gets, in pixels, so that it is usable on a phone. */
const DEFAULT_CHAT_MODAL_MIN_WIDTH_PIXELS = 300;

/** The gap between the default chat modal and the top and right edges, in percent of the page. */
const DEFAULT_CHAT_MODAL_MARGIN_PERCENT = 1;

const DEFAULT_CHAT_MODAL_WIDTH = `max(${DEFAULT_CHAT_MODAL_WIDTH_PERCENT}%, ${DEFAULT_CHAT_MODAL_MIN_WIDTH_PIXELS}px)`;

const DEFAULT_CHAT_MODAL_SIZE = {
  width: DEFAULT_CHAT_MODAL_WIDTH,
  height: `${DEFAULT_CHAT_MODAL_HEIGHT_PERCENT}%`,
} as const;

const DEFAULT_CHAT_MODAL_POSITION = {
  top: `${DEFAULT_CHAT_MODAL_MARGIN_PERCENT}%`,
  left: `calc(${100 - DEFAULT_CHAT_MODAL_MARGIN_PERCENT}% - ${DEFAULT_CHAT_MODAL_WIDTH})`,
} as const;

export function init(): void {
  getHtmlElement("#game-chat-modal-header-close").addEventListener(
    "click",
    () => {
      hide();
    },
  );
}

/** Whether the player can see the in-game chat, in either game screen. */
export function isOpen(): boolean {
  const { newUi } = store.getState();
  return newUi.shown
    ? newUi.chatOpen || newUi.chatPoppedOut
    : isElementShown(getHtmlElement("#game-chat-modal"));
}

export function toggle(focusInput = true): void {
  // A chat in its own window comes to the front instead of closing.
  if (isOpen() && !store.getState().newUi.chatPoppedOut) {
    hide();
  } else {
    show(focusInput);
  }
}

export function show(focusInput = true): void {
  markRead();

  const { newUi } = store.getState();
  if (newUi.shown && newUi.chatPoppedOut) {
    focusChatWindow(focusInput);
    return;
  }

  if (newUi.shown) {
    // The redesigned game screen shows the chat in its side panel instead of in the modal. Render
    // the panel now, so that the chat box is in it and can take focus.
    flushSync(() => {
      store.dispatch(newUiChatOpenChanged(true));
    });
    if (focusInput) {
      getHtmlElement(`#${CHAT_INPUT_ID.game}`).focus();
    }
    return;
  }

  const modal = getHtmlElement("#game-chat-modal");
  fadeIn(modal);

  // Set the modal to the default size and position.
  Object.assign(modal.style, DEFAULT_CHAT_MODAL_SIZE);
  Object.assign(modal.style, DEFAULT_CHAT_MODAL_POSITION);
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
      Object.assign(modal.style, DEFAULT_CHAT_MODAL_SIZE);
      Object.assign(modal.style, DEFAULT_CHAT_MODAL_POSITION);
    }
  }

  // Scroll to the bottom of the chat.
  const text = getHtmlElement(`#${GAME_CHAT_TEXT_ID}`);
  text.scrollTop = text.scrollHeight;

  if (focusInput) {
    getHtmlElement(`#${CHAT_INPUT_ID.game}`).focus();
  }
}

export function hide(): void {
  if (store.getState().newUi.shown) {
    store.dispatch(newUiChatOpenChanged(false));
    return;
  }

  fadeOut(getHtmlElement("#game-chat-modal"));
}

/** Opening the chat counts every message in it as read. */
function markRead() {
  if (store.getState().gameChat.unread === 0) {
    return;
  }

  store.dispatch(gameChatUnreadChanged(0));

  // We need to notify the server that we have read everything.
  globals.connection.send("chatRead", {
    tableId: getJoinedTableId(),
  });

  // Reset the classic screen's "Chat" button back to normal.
  globals.ui?.updateChatLabel();
}

/** Subroutine to move an element (using the "transform" CSS property). */
export function moveElement(
  element: HTMLElement | SVGElement,
  x: number,
  y: number,
): void {
  // Update the element's style.
  element.style.transform = `translate(${x}px, ${y}px)`;

  // Keep the dragged position in the "data-x" & "data-y" attributes.
  element.dataset["x"] = x.toString();
  element.dataset["y"] = y.toString();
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

/** Lets the chat of the page write the lines of the game's chat. */
export function addGameChatBox(): void {
  addChatBox("game", {
    getLines: () => store.getState().gameChat.lines,
    addLine: (line, _data, beforeKey) => {
      store.dispatch(gameChatLineAdded(line, beforeKey));
    },
    // A solo replay has no one to chat with, so its screen has no chat.
    hidden: () => {
      const state = store.getState().game.current;
      return state?.finished === true && state.replay.shared === undefined;
    },
  });
}
