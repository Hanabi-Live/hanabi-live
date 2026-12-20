// @vitest-environment jsdom

import { MAX_CHAT_LENGTH } from "@hanabi-live/data";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { Provider } from "react-redux";
import { afterEach, expect, test, vi } from "vitest";

// A sent message goes nowhere.
vi.mock("./Globals.ts", () => ({
  globals: {
    connection: {
      canSend: () => true,
      send: vi.fn(),
    },
  },
}));
vi.mock("./modals.ts", () => ({}));
vi.mock("./tooltipRef.ts", () => ({ tooltipRef: () => undefined }));
const { ChatInput } = await import("./ChatBox.tsx");
const { init, substituteEmoji } = await import("./chatCompletion.ts");
const { chatDraftChanged, chatDraftMovedToGame } =
  await import("./chatDraftsSlice.ts");
const { store } = await import("./store.ts");

init();

afterEach(() => {
  cleanup();
  for (const room of ["lobby", "pregame", "game"] as const) {
    store.dispatch(
      chatDraftChanged({
        room,
        text: "",
      }),
    );
  }
});

function renderInput(room: "lobby" | "game") {
  const ref = createRef<HTMLTextAreaElement>();
  render(
    <Provider store={store}>
      <ChatInput ref={ref} room={room} />
    </Provider>,
  );
  return ref.current!;
}

/**
 * Types into the input: its text becomes `text`, with the caret after `typed`. (React does not see
 * a value set this way, so it sees the input event as a change.)
 */
function type(input: HTMLTextAreaElement, typed: string, text: string) {
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(input, text);
  input.setSelectionRange(typed.length, typed.length);
  fireEvent.input(input);
}

test("the caret stays after an emoji that replaces a name in the middle of the text", () => {
  const emoji = substituteEmoji(":smile:");
  expect(emoji).toBeDefined();
  const input = renderInput("lobby");

  // We typed the name between "hello" and " world".
  const typed = "hello :smile:";
  type(input, typed, `${typed} world`);

  expect(input.value).toBe(`hello ${emoji} world`);
  expect(store.getState().chatDrafts.lobby).toBe(`hello ${emoji} world`);
  const caret = `hello ${emoji}`.length;
  expect(input.selectionStart).toBe(caret);
  expect(input.selectionEnd).toBe(caret);
});

test("the caret stays after an emoji whose name touches another name", () => {
  const emoji = substituteEmoji(":smile:");
  expect(emoji).toBeDefined();
  const input = renderInput("lobby");

  // We typed the name after ":not_an_emoji:", which is not an emoji, and before the other name.
  const typed = ":not_an_emoji::smile:";
  type(input, typed, `${typed} :smile:`);

  expect(input.value).toBe(`:not_an_emoji:${emoji} ${emoji}`);
  const caret = `:not_an_emoji:${emoji}`.length;
  expect(input.selectionStart).toBe(caret);
  expect(input.selectionEnd).toBe(caret);
});

test("the counter shows the length of a draft that moved into the input", () => {
  const input = renderInput("game");
  act(() => {
    store.dispatch(
      chatDraftChanged({
        room: "pregame",
        text: "a".repeat(MAX_CHAT_LENGTH - 5),
      }),
    );
    store.dispatch(chatDraftMovedToGame());
  });

  expect(input.value).toHaveLength(MAX_CHAT_LENGTH - 5);
  expect(input.parentElement!.querySelector("span")?.textContent).toBe("5");
  // The text does not run under the counter.
  expect(input.style.paddingRight).not.toBe("");
});

test("the up arrow keeps a symbol that the picker added to a history entry", () => {
  const input = renderInput("lobby");
  for (const text of ["hello", "world"]) {
    type(input, text, text);
    fireEvent.keyDown(input, { key: "Enter" });
  }
  fireEvent.keyDown(input, { key: "ArrowUp" });
  expect(store.getState().chatDrafts.lobby).toBe("world");

  // The picker changes the draft without an input event.
  act(() => {
    store.dispatch(
      chatDraftChanged({
        room: "lobby",
        text: "world!",
      }),
    );
  });
  fireEvent.keyDown(input, { key: "ArrowUp" });
  fireEvent.keyDown(input, { key: "ArrowUp" });

  expect(store.getState().chatDrafts.lobby).toBe("world!");
});
