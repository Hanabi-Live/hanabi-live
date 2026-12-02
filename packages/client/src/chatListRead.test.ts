// The client does not tell the server that we read the past messages of a table's chat when it
// shows them in a chat that is open. The server sends "chatList" with `numUnread` when we come to a
// table. The client sends "chatRead" only for a live "chat" message, or when the game chat opens
// with an unread count. So the server keeps counting messages that we saw as unread, and the next
// "chatList" (the game after the pre-game, a reconnect, or a return to the table) shows them as
// unread.

import type { ServerEventData } from "@hanabi-live/data";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { Screen } from "./types/Screen.ts";

const send = vi.fn();
const dispatch = vi.fn();
const state = {
  session: {
    screen: Screen.PreGame,
  },
  game: {
    current: {
      playing: true,
      finished: false,
    },
  },
  gameChat: {
    unread: 0,
    zen: false,
  },
  newUi: {
    shown: true,
  },
};
let gameOpen = false;
let chatOpen = false;

vi.mock("./Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
    joinedTableId: 1,
    tableId: 1,
  },
}));
vi.mock("./store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => state,
    dispatch,
  },
}));
vi.mock("./chat.ts", () => ({
  add: vi.fn(),
  addList: vi.fn(),
}));
vi.mock("./modals.ts", () => ({}));
vi.mock("./notice.ts", () => ({}));
vi.mock("./game/gameSession.ts", () => ({ isOpen: () => gameOpen }));
vi.mock("./game/chat.ts", () => ({
  isOpen: () => chatOpen,
  toggle: vi.fn(),
}));
const { commands } = await import("./app/commands.ts");

/** The server sends the past messages of table 1, of which we have read none. */
function receiveTableChatList() {
  commands.get("chatList")?.({
    messages: [
      {
        text: "Alice has changed game options.",
        sentAt: "2026-11-29T00:00:00.000Z",
        kind: {
          type: "public",
          author: {
            type: "server",
          },
        },
      },
    ],
    table: {
      tableId: 1,
      numUnread: 1,
    },
  } as unknown as ServerEventData["chatList"]);
}

describe("the past messages of a table's chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("count as read on the pre-game screen, which always shows the chat", () => {
    state.session.screen = Screen.PreGame;
    gameOpen = false;
    chatOpen = false;

    receiveTableChatList();

    expect(send).toHaveBeenCalledWith("chatRead", { tableId: 1 });
  });

  test("count as read in a game whose chat is open", () => {
    state.session.screen = Screen.Game;
    gameOpen = true;
    chatOpen = true;

    receiveTableChatList();

    expect(send).toHaveBeenCalledWith("chatRead", { tableId: 1 });
  });
});
