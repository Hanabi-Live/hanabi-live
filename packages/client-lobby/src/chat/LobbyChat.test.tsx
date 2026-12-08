// @vitest-environment jsdom

import { globals } from "@hanabi-live/client-core/Globals.ts";
import type { ChatData } from "@hanabi-live/client-core/chat.ts";
import { add, addList } from "@hanabi-live/client-core/chat.ts";
import {
  screenChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { ServerEventData } from "@hanabi-live/data";
import { chatIdSchema, tableIdSchema } from "@hanabi-live/data";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LobbyChat } from "./LobbyChat.tsx";
import {
  addLobbyChatBox,
  listLobbyChat,
  removeDeletedLobbyMessage,
} from "./lobbyChatBox.ts";

vi.mock("@hanabi-live/client-core/chatCommands.ts", () => ({
  chatCommands: new Map(),
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/tooltips.ts", () => ({}));
vi.mock("../createGame.ts", () => ({ acceptOptionsFromGuest: vi.fn() }));

// The test page has no layout, so it has no ResizeObserver.
class ResizeObserverStub {
  observe = vi.fn();
  disconnect = vi.fn();
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

addLobbyChatBox();

/** Adds the past lobby messages that the server lists, as the app does. */
function addLobbyList(messages: readonly ChatData[]) {
  listLobbyChat(messages);
  addList(messages);
}

function message(
  fields: Partial<ServerEventData["chat"]>,
): ServerEventData["chat"] {
  return {
    text: "hello",
    sentAt: "2026-11-09T12:34:00.000Z",
    kind: {
      type: "public",
      author: {
        type: "user",
        username: "alice",
      },
    },
    ...fields,
  };
}

function lineTexts(): readonly string[] {
  return [...document.querySelectorAll("#lobby-chat-text > span")].map(
    (line) => line.textContent,
  );
}

beforeEach(() => {
  store.dispatch(usernameChanged("me"));
  store.dispatch(screenChanged(Screen.Lobby));
  render(
    <Provider store={store}>
      <LobbyChat />
    </Provider>,
  );
});

afterEach(cleanup);

describe("LobbyChat", () => {
  test("shows lobby messages and private messages, and removes deleted messages", () => {
    act(() => {
      add(
        message({
          chatId: chatIdSchema.parse(1),
          text: "first",
        }),
        true,
      );
      add(
        message({
          chatId: chatIdSchema.parse(2),
          text: "second",
        }),
        true,
      );
      add(
        message({
          kind: {
            type: "private",
            author: {
              type: "user",
              username: "alice",
            },
            recipient: "me",
          },
          text: "psst",
        }),
        true,
      );
      // Table chat goes to the pre-game or game chat, never the lobby chat.
      add(
        message({
          tableId: tableIdSchema.parse(5),
          text: "table",
        }),
        true,
      );
    });

    const lines = lineTexts();
    expect(lines).toHaveLength(3);
    const time = lines[0]?.slice(1, 6);
    expect(time).toMatch(/^\d{2}:\d{2}$/u);
    expect(lines[0]).toBe(`[${time}]\u{A0} <alice>\u{A0} first`);
    expect(lines[2]).toContain("[PM from alice]");
    // The author is bold.
    expect(screen.getAllByText("alice", { selector: "strong" })).toHaveLength(
      3,
    );

    act(() => {
      removeDeletedLobbyMessage(1);
      // A deleted message stays deleted if it arrives again.
      add(
        message({
          chatId: chatIdSchema.parse(1),
          text: "first",
        }),
        true,
      );
    });

    expect(lineTexts().map((line) => line.split(" ").at(-1))).toStrictEqual([
      "second",
      "psst",
    ]);
  });

  test("shows each past message once when the server sends its list again", () => {
    // The test page cannot animate a line that arrives live.
    Element.prototype.animate = vi.fn();
    const before = lineTexts().length;
    const list = [
      message({
        chatId: chatIdSchema.parse(101),
        text: "listed",
      }),
    ];
    const notice = message({
      kind: {
        type: "public",
        author: {
          type: "server",
        },
      },
      text: "notice",
    });
    act(() => {
      addLobbyList(list);
      add(notice, false);
      // After a reconnect, the server sends the list and its notice again, with what we missed.
      addLobbyList([
        ...list,
        message({
          chatId: chatIdSchema.parse(102),
          text: "missed",
        }),
      ]);
      add(notice, false);
    });

    expect(
      lineTexts()
        .slice(before)
        .map((line) => line.split(" ").at(-1)),
    ).toStrictEqual(["listed", "missed", "notice"]);
  });

  test("moves the caret before browsing the typed history, and never clears typed text", () => {
    const input =
      document.querySelector<HTMLTextAreaElement>("#lobby-chat-input")!;
    fireEvent.input(input, {
      target: {
        value: "draft",
      },
    });
    input.setSelectionRange(2, 2);

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.value).toBe("draft");
    expect(input.selectionStart).toBe(5);

    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input.value).toBe("draft");
    expect(input.selectionStart).toBe(0);
  });

  test("refuses an unknown slash command without sending it, and sends a server command", () => {
    const send = vi.fn();
    // The test page cannot animate the line that shows the error.
    Element.prototype.animate = vi.fn();
    globals.conn = {
      send,
      canSend: () => true,
    } as unknown as NonNullable<typeof globals.conn>;
    const input =
      document.querySelector<HTMLTextAreaElement>("#lobby-chat-input")!;

    fireEvent.input(input, {
      target: {
        value: "/pause now",
      },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(send).not.toHaveBeenCalled();
    expect(lineTexts().at(-1)).toContain(
      "The chat command of /pause is not valid.",
    );

    for (const text of ["/HELP", "/rules", "/fv", "!setall 11"]) {
      fireEvent.input(input, {
        target: {
          value: text,
        },
      });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(send).toHaveBeenLastCalledWith(
        "chat",
        { text },
        expect.any(Function),
      );
    }
  });

  test("keeps a message that does not reach the server", () => {
    const send = vi.fn(
      (_command: string, _data: unknown, onReply: (reply: unknown) => void) => {
        onReply({
          ok: false,
          refused: false,
        });
      },
    );
    Element.prototype.animate = vi.fn();
    globals.conn = {
      send,
      canSend: () => true,
    } as unknown as NonNullable<typeof globals.conn>;
    const input =
      document.querySelector<HTMLTextAreaElement>("#lobby-chat-input")!;

    fireEvent.input(input, {
      target: {
        value: "hello",
      },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("hello");
    expect(lineTexts().at(-1)).toContain(
      "Your message was not sent, because you are not connected to the server.",
    );
  });

  test("keeps a command that the client runs while it is not connected", () => {
    const send = vi.fn();
    Element.prototype.animate = vi.fn();
    globals.conn = {
      send,
      canSend: () => false,
    } as unknown as NonNullable<typeof globals.conn>;
    const input =
      document.querySelector<HTMLTextAreaElement>("#lobby-chat-input")!;

    fireEvent.input(input, {
      target: {
        value: "/pm Bob hello",
      },
    });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("/pm Bob hello");
    expect(send).not.toHaveBeenCalled();
    expect(lineTexts().at(-1)).toContain(
      "Your message was not sent, because you are not connected to the server.",
    );
  });
});
