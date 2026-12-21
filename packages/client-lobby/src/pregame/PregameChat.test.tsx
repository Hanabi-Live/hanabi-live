// @vitest-environment jsdom

import { add, addSettingsSuggestion } from "@hanabi-live/client-core/chat.ts";
import {
  onChatInput,
  onChatKeyDown,
} from "@hanabi-live/client-core/chatInput.ts";
import {
  joinedTableChanged,
  screenChanged,
  usernameChanged,
} from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { typingStarted } from "@hanabi-live/client-core/typingSlice.ts";
import type { ServerEventData } from "@hanabi-live/data";
import { tableIdSchema } from "@hanabi-live/data";
import { defaultOptions } from "@hanabi-live/game";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { acceptOptionsFromGuest } from "../createGame.ts";
import { PregameChat } from "./PregameChat.tsx";
import { addPregameChatBox } from "./pregameChatBox.ts";
import { pregameChatCleared } from "./pregameSlice.ts";

vi.mock("@hanabi-live/client-core/chatCommands.ts", () => ({
  chatCommands: new Map(),
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("../createGame.ts", () => ({ acceptOptionsFromGuest: vi.fn() }));

// The app adds the chat box when the page starts.
addPregameChatBox();
// The test page has no layout, so it has no ResizeObserver.
class ResizeObserverStub {
  observe = vi.fn();
  disconnect = vi.fn();
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

const TABLE_ID = tableIdSchema.parse(5);

function message(
  fields: Partial<ServerEventData["chat"]>,
): ServerEventData["chat"] {
  return {
    text: "hello",
    sentAt: "2026-11-09T12:34:00.000Z",
    tableId: TABLE_ID,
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

beforeEach(() => {
  store.dispatch(joinedTableChanged(TABLE_ID));
  store.dispatch(usernameChanged("me"));
  store.dispatch(screenChanged(Screen.PreGame));
  store.dispatch(pregameChatCleared());
  render(
    <Provider store={store}>
      <PregameChat />
    </Provider>,
  );
});

afterEach(cleanup);

describe("PregameChat", () => {
  test("shows a message's markup as text, on as many lines as it has", () => {
    act(() => {
      add(message({ text: "<b>bold</b>\nnext" }), true);
    });

    const text = document.querySelector("#lobby-chat-pregame-text");
    expect(text?.querySelector("b")).toBeNull();
    expect(text?.textContent).toContain("<b>bold</b>");
    // The second line is indented under the first.
    expect(text?.querySelector(String.raw`.tw\:pl-13`)?.textContent).toBe(
      "next",
    );
  });

  test("shows the table's messages and who is typing", () => {
    act(() => {
      store.dispatch(typingStarted("alice"));
      store.dispatch(typingStarted("bob"));
      add(message({ text: "ready?" }), true);
    });

    expect(
      document.querySelector("#lobby-chat-pregame-text")?.textContent,
    ).toContain("ready?");
    // A message from someone means that they stopped typing.
    expect(
      document.querySelector("#lobby-chat-pregame-istyping")?.textContent,
    ).toBe("bob is typing...");
  });

  test("fills the input with a suggested command and applies a suggestion", () => {
    const suggestion = {
      name: "new name",
      maxPlayers: 4 as const,
      options: defaultOptions,
    };
    act(() => {
      add(
        message({
          kind: {
            type: "public",
            author: {
              type: "server",
            },
          },
          text: "Try @/setleader bob@",
        }),
        true,
      );
      addSettingsSuggestion(
        {
          tableId: TABLE_ID,
          settings: suggestion,
        },
        true,
      );
    });

    act(() => {
      screen.getByText("/setleader bob").click();
    });
    const input = screen.getByPlaceholderText<HTMLTextAreaElement>("Chat");
    expect(input.value).toBe("/setleader bob");
    expect(document.activeElement).toBe(input);

    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "click to apply the suggestion",
    });
    act(() => {
      button.click();
    });
    expect(acceptOptionsFromGuest).toHaveBeenCalledWith(suggestion);
    expect(button.textContent).toBe("applied");
    expect(button.disabled).toBe(true);
  });

  // The hidden input can keep the focus after we leave the table.
  test("ignores what is typed after we leave the table", () => {
    store.dispatch(joinedTableChanged(undefined));
    const input = screen.getByPlaceholderText<HTMLTextAreaElement>("Chat");
    input.value = "hello";
    // The input changes the draft, which renders the chat again. Without act(), React finishes the
    // render after the test, and it can fail when the page is gone.
    expect(() => {
      act(() => {
        onChatInput(input, "pregame");
        onChatKeyDown(
          input,
          "pregame",
          new KeyboardEvent("keydown", { key: "Enter" }),
        );
      });
    }).not.toThrow();
    expect(input.value).toBe("hello");
  });
});
