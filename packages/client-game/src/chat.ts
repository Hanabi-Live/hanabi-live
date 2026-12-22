// In-game chat

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { addChatBox } from "@hanabi-live/client-core/chat.ts";
import { CHAT_INPUT_ID } from "@hanabi-live/client-core/chatDraftsSlice.ts";
import {
  fadeOut,
  isElementShown,
} from "@hanabi-live/client-core/elementVisibility.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import { flushSync } from "react-dom";
import { withClassicScreen } from "./classicScreen.ts";
import { gameChatLineAdded, gameChatUnreadChanged } from "./gameChatSlice.ts";
import { focusChatWindow } from "./newUi/chatWindow.ts";
import { newUiChatOpenChanged } from "./newUi/newUiSlice.ts";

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
  if (newUi.chatPoppedOut) {
    return true;
  }
  return newUi.shown
    ? newUi.chatOpen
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
  if (newUi.chatPoppedOut) {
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

  withClassicScreen((classic) => {
    classic.showChatModal(focusInput);
  });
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
