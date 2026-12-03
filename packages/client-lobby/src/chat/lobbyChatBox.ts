// The lobby chat, as the chat of the page writes to it.

import type { ChatData } from "@hanabi-live/client-core/chat.ts";
import {
  addChatBox,
  markLobbyMessageDeleted,
} from "@hanabi-live/client-core/chat.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  lobbyChatLineAdded,
  lobbyChatLineDeleted,
  lobbyChatListed,
} from "./lobbyChatSlice.ts";

/** Lets the chat write the lines of the lobby chat. */
export function addLobbyChatBox(): void {
  addChatBox("lobby", {
    getLines: () => store.getState().lobbyChat.lines,
    addLine: (line, data, beforeKey) => {
      // A notice of the server to the whole lobby, before any message, introduces the lobby.
      const intro =
        store.getState().lobbyChat.intro
        && line.fromServer
        && line.privateMessage === undefined
        && data.tableId === undefined
        && data.chatId === undefined;
      store.dispatch(
        lobbyChatLineAdded(
          {
            ...line,
            ...(intro && { intro: true }),
            ...(data.tableId === undefined
              && data.chatId !== undefined && { chatId: data.chatId }),
          },
          beforeKey,
        ),
      );
    },
  });
}

/** Records the lobby messages that the server listed, before the chat adds them. */
export function listLobbyChat(messages: readonly ChatData[]): void {
  store.dispatch(
    lobbyChatListed(messages.flatMap((message) => message.chatId ?? [])),
  );
}

/** Removes a lobby message that a moderator deleted. */
export function removeDeletedLobbyMessage(chatId: number): void {
  markLobbyMessageDeleted(chatId);
  store.dispatch(lobbyChatLineDeleted(chatId));
}
