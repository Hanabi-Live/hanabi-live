// @vitest-environment jsdom

import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { addGameChatBox } from "@hanabi-live/client-game/chat.ts";
import {
  dockChat,
  popOutChat,
} from "@hanabi-live/client-game/newUi/chatWindow.ts";
import { StoreProvider } from "@hanabi-live/client-game/test/StoreProvider.tsx";
import { addLobbyChatBox } from "@hanabi-live/client-lobby/chat/lobbyChatBox.ts";
import { addPregameChatBox } from "@hanabi-live/client-lobby/pregame/pregameChatBox.ts";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ChatWindow } from "./ChatWindow.tsx";

class FakeResizeObserver {
  readonly observe = vi.fn();

  readonly disconnect = vi.fn();
}
vi.stubGlobal("ResizeObserver", FakeResizeObserver);

// These also add the chats to the store.
addLobbyChatBox();
addPregameChatBox();
addGameChatBox();

const close = vi.fn<() => void>();
let chatWindow: Window;

beforeEach(() => {
  // The window of a frame stands in for the window that opens, since it has its own document too.
  const frame = document.createElement("iframe");
  document.body.append(frame);
  chatWindow = frame.contentWindow!;
  chatWindow.close = close;
  chatWindow.focus = vi.fn<() => void>();
  vi.spyOn(globalThis, "open").mockReturnValue(chatWindow);
});

afterEach(() => {
  act(dockChat);
  cleanup();
  vi.clearAllMocks();
});

function showScreen(screen: Screen) {
  act(() => {
    store.dispatch(screenChanged(screen));
  });
}

function getInputId(): string | undefined {
  return chatWindow.document.querySelector("textarea")?.id;
}

test("the chat window stays open and shows the chat of the screen that shows", async () => {
  showScreen(Screen.Game);
  render(<ChatWindow />, { wrapper: StoreProvider });
  await act(async () => {
    popOutChat();
    await Promise.resolve();
  });
  expect(getInputId()).toBe("game-chat-input");

  showScreen(Screen.Lobby);
  expect(getInputId()).toBe("lobby-chat-input");

  showScreen(Screen.PreGame);
  expect(getInputId()).toBe("lobby-chat-pregame-input");

  showScreen(Screen.Game);
  expect(getInputId()).toBe("game-chat-input");
  expect(close).not.toHaveBeenCalled();
});

test("the chat goes back to the page when the player closes the window", async () => {
  showScreen(Screen.Game);
  render(<ChatWindow />, { wrapper: StoreProvider });
  await act(async () => {
    popOutChat();
    await Promise.resolve();
  });

  act(() => {
    chatWindow.dispatchEvent(new Event("pagehide"));
  });

  expect(store.getState().newUi.chatPoppedOut).toBe(false);
  expect(getInputId()).toBeUndefined();
});
