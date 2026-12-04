import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { ServerEventData } from "@hanabi-live/data";
import { beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.fn();
const show = vi.fn();
const dispatch = vi.fn();
const state = {
  session: {
    screen: Screen.Game,
  },
  game: {
    current: {
      playing: false,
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

vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => 1,
  getTableId: () => 1,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
  },
}));
vi.mock("@hanabi-live/client-core/store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => state,
    dispatch,
  },
}));
vi.mock("@hanabi-live/client-core/chat.ts", () => ({ add: vi.fn() }));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/notice.ts", () => ({}));
vi.mock("@hanabi-live/client-game/gameSession.ts", () => ({
  isOpen: () => true,
}));
vi.mock("@hanabi-live/client-game/chat.ts", () => ({
  isOpen: () => false,
  toggle: show,
}));
const { commands } = await import("./commands.ts");
const { gameChatUnreadChanged } =
  await import("@hanabi-live/client-game/gameChatSlice.ts");

let windowIsNarrow = false;
vi.stubGlobal("matchMedia", () => ({ matches: windowIsNarrow }));

/**
 * We receive a chat message at the table while the chat is closed.
 *
 * @param read Whether the server says that it already counts the message as read.
 */
function receiveTableMessage(read?: boolean) {
  commands.get("chat")?.({
    text: "hello",
    sentAt: "2026-11-29T00:00:00.000Z",
    tableId: 1,
    read,
    kind: {
      type: "public",
      author: {
        type: "user",
        username: "alice",
      },
    },
  } as ServerEventData["chat"]);
}

describe("a table message for a spectator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.game.current.playing = false;
    state.gameChat.zen = false;
    windowIsNarrow = false;
  });

  test("opens the chat", () => {
    receiveTableMessage();
    expect(show).toHaveBeenCalled();
  });

  test("keeps the chat closed in zen mode", () => {
    state.gameChat.zen = true;
    receiveTableMessage();
    expect(show).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  test("keeps the chat closed when it would cover the table", () => {
    windowIsNarrow = true;
    receiveTableMessage();
    expect(show).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("a table message for a player", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.game.current.playing = true;
  });

  test("raises the unread count", () => {
    receiveTableMessage();
    expect(dispatch).toHaveBeenCalledWith(gameChatUnreadChanged(1));
  });

  test("does not raise the unread count when the server already counts it as read", () => {
    receiveTableMessage(true);
    expect(dispatch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
