// We will receive WebSocket messages / commands from the server that tell us to do things.

import { achievementUnlocked } from "@hanabi-live/client-core/achievementToastSlice.ts";
import * as chat from "@hanabi-live/client-core/chat.ts";
import { chatRecipient } from "@hanabi-live/client-core/chatKind.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  getJoinedTableId,
  getTableId,
} from "@hanabi-live/client-core/joinedTable.ts";
import * as modals from "@hanabi-live/client-core/modals.ts";
import { noticeHtml } from "@hanabi-live/client-core/notice.ts";
import { ServerHandlers } from "@hanabi-live/client-core/serverHandlers.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import {
  typingStarted,
  typingStopped,
} from "@hanabi-live/client-core/typingSlice.ts";
import * as gameChat from "@hanabi-live/client-game/chat.ts";
import { gameChatUnreadChanged } from "@hanabi-live/client-game/gameChatSlice.ts";
import * as gameSession from "@hanabi-live/client-game/gameSession.ts";
import { CHAT_OVERLAY_WIDTH_QUERY } from "@hanabi-live/client-game/newUi/hooks.ts";
import {
  listLobbyChat,
  removeDeletedLobbyMessage,
} from "@hanabi-live/client-lobby/chat/lobbyChatBox.ts";

// Define a command handler map.
export const commands = new ServerHandlers();

commands.set("warning", (data) => {
  console.warn(data.message);
  modals.showWarning(noticeHtml(data));
});

commands.set("achievementUnlocked", (data) => {
  store.dispatch(achievementUnlocked(data));
});

commands.set("error", (data) => {
  console.error(data.message);
  modals.showError(
    noticeHtml(data),
    data.code === "maintenance" ? "maintenance" : "disconnected",
  );

  // Disconnect from the server, if connected.
  if (globals.conn !== undefined) {
    // This is safe to call if the WebSocket connection is already closed.
    globals.conn.close();
  }
});

// Received by the client when a new chat message arrives.
commands.set("chat", (data) => {
  chat.add(data, false); // The second argument is "fast".
  // The chat does not show a message from a table that we just left, so we did not read it.
  if (data.tableId !== undefined && data.tableId !== getTableId()) {
    return;
  }
  // The server already counts the message as read, such as a pause notice, which the game shows.
  if (data.read === true) {
    return;
  }
  acknowledgeChatRead(data.tableId, chatRecipient(data));
});

// Received by a table's owner when the server suggests settings for the table.
commands.set("tableSettingsSuggestion", (data) => {
  chat.addSettingsSuggestion(data, false);
});

// Received by a player who sent "/findvariant", with the variants to pick from.
commands.set("variantChoices", (data) => {
  modals.showFindVariantModal(data);
});

commands.set("chatDeleted", (data) => {
  removeDeletedLobbyMessage(data.chatId);
});

function acknowledgeChatRead(
  tableId: number | undefined,
  recipient: string | undefined,
) {
  const isPm = recipient !== undefined;
  const isTableRoom = tableId !== undefined;
  const isLobbyChat = !isPm && !isTableRoom;
  if (isLobbyChat) {
    return;
  }

  if (store.getState().session.screen === Screen.PreGame) {
    // Notify the server that we have read the chat message that was just received.
    globals.connection.send("chatRead", {
      tableId: getJoinedTableId(),
    });
  } else if (
    store.getState().session.screen === Screen.Game
    && gameSession.isOpen()
  ) {
    if (gameChat.isOpen()) {
      // The chat window was open; notify the server that we have read the chat message that was
      // just received.
      globals.connection.send("chatRead", {
        tableId: getJoinedTableId(),
      });
      return;
    }

    const state = store.getState().game.current;
    if (state === undefined) {
      return;
    }

    // The chat window was not open. For spectators, pop it open every time, unless zen mode hides
    // it or it would cover the table.
    const { gameChat: chatState, newUi } = store.getState();
    const isSpectator = !state.playing && !state.finished;
    const chatCoversTable =
      newUi.shown && matchMedia(CHAT_OVERLAY_WIDTH_QUERY).matches;
    if (isSpectator && !chatCoversTable && !chatState.zen) {
      gameChat.toggle(false);
      globals.connection.send("chatRead", {
        tableId: getJoinedTableId(),
      });
    } else {
      // Keep it closed. The chat button shows the number of unread messages (see
      // `getChatButtonText`).
      store.dispatch(gameChatUnreadChanged(chatState.unread + 1));
      globals.ui?.updateChatLabel();
    }
  }
}

// Received by the client when someone either starts or stops typing.
commands.set("chatTyping", (data) => {
  // A message from a table that we just left must not show its players as typing at the next one.
  if (data.tableId !== getTableId()) {
    return;
  }
  store.dispatch(
    data.typing ? typingStarted(data.username) : typingStopped(data.username),
  );
});

// The "chatList" command is sent upon each connection to give the client a list of past lobby chat
// messages. It is also sent upon connecting to a game to give a list of past in-game chat messages,
// with the table's ID and the number of unread messages.
commands.set("chatList", (data) => {
  const { table } = data;
  if (table === undefined) {
    listLobbyChat(data.messages);
  }
  chat.addList(
    // The list names its table once, not in each message.
    table === undefined
      ? data.messages
      : data.messages.map((line) => ({
          ...line,
          tableId: table.tableId,
        })),
  );
  if (table === undefined) {
    return;
  }

  // The chat shows the messages now, so tell the server that we have read them. Otherwise, it
  // counts them as unread the next time that it sends the list.
  const chatShown =
    store.getState().session.screen === Screen.PreGame
    || (gameSession.isOpen() && gameChat.isOpen());
  if (chatShown) {
    if (table.numUnread > 0 && table.tableId === getTableId()) {
      globals.connection.send("chatRead", {
        tableId: table.tableId,
      });
    }
    return;
  }
  if (!gameSession.isOpen()) {
    return;
  }

  // The server sends the list again after a reconnect. Its count is of the whole list, so it
  // replaces our count.
  store.dispatch(gameChatUnreadChanged(table.numUnread));
  globals.ui?.updateChatLabel();
});
