// Zen mode hides the chat, its unread messages, and who is watching, so that the players can focus
// on the game. A player right-clicks the chat button to turn it on or off. Both game screens use
// it.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import * as gameChat from "./chat.ts";
import { gameChatZenChanged } from "./gameChatSlice.ts";

/** Turns zen mode on or off. A finished game has no players to distract, so it turns it off. */
export function toggleZen(): void {
  const { gameChat: chat, game } = store.getState();
  const zen = game.current?.finished === false && !chat.zen;
  store.dispatch(gameChatZenChanged(zen));
  if (!zen) {
    return;
  }
  gameChat.hide();
  // Temporary: the server counts how often zen mode is used, to decide whether to remove it.
  globals.connection.send("zenOn", {});
}

/** Whether zen mode hides the chat's unread messages and who is watching. */
export function isZenShown(finished: boolean): boolean {
  return !finished && store.getState().gameChat.zen;
}

/** The text of the classic screen's chat button, with the number of unread messages. */
export function getChatButtonText(finished: boolean): string {
  if (isZenShown(finished)) {
    // eslint-disable-next-line complete/require-ascii
    return "☯️";
  }

  // eslint-disable-next-line complete/require-ascii
  const text = "💬";
  const { unread } = store.getState().gameChat;
  return unread > 0 ? `${text} (${unread})` : text;
}
