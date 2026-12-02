import type { ServerEventData } from "@hanabi-live/data";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { Screen } from "../types/Screen.ts";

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

vi.mock("../Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
    joinedTableId: 1,
    tableId: 1,
  },
}));
vi.mock("../store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => state,
    dispatch,
  },
}));
vi.mock("../chat.ts", () => ({ add: vi.fn() }));
vi.mock("../modals.ts", () => ({}));
vi.mock("../notice.ts", () => ({}));
vi.mock("../game/gameSession.ts", () => ({ isOpen: () => true }));
vi.mock("../game/chat.ts", () => ({
  isOpen: () => false,
  toggle: show,
}));
const { commands } = await import("./commands.ts");

let windowIsNarrow = false;
vi.stubGlobal("matchMedia", () => ({ matches: windowIsNarrow }));

/** A spectator receives a chat message at the table while the chat is closed. */
function receiveTableMessage() {
  commands.get("chat")?.({
    text: "hello",
    sentAt: "2026-11-29T00:00:00.000Z",
    tableId: 1,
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
