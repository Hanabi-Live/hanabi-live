// @vitest-environment jsdom

import { afterEach, expect, test, vi } from "vitest";

vi.mock("./modals.ts", () => ({}));
const { init, onChatInput, substituteEmoji } = await import("./chat.ts");

init();

afterEach(() => {
  document.body.replaceChildren();
});

test("the caret stays after an emoji that replaces a name in the middle of the text", () => {
  const emoji = substituteEmoji(":smile:");
  expect(emoji).toBeDefined();
  const input = document.createElement("input");
  document.body.append(input);
  // We typed the name between "hello" and " world".
  const typed = "hello :smile:";
  input.value = `${typed} world`;
  input.setSelectionRange(typed.length, typed.length);

  onChatInput(input, "lobby");

  expect(input.value).toBe(`hello ${emoji} world`);
  const caret = `hello ${emoji}`.length;
  expect(input.selectionStart).toBe(caret);
  expect(input.selectionEnd).toBe(caret);
});

test("the caret stays after an emoji whose name touches another name", () => {
  const emoji = substituteEmoji(":smile:");
  expect(emoji).toBeDefined();
  const input = document.createElement("input");
  document.body.append(input);
  // We typed the name after ":not_an_emoji:", which is not an emoji, and before the other name.
  const typed = ":not_an_emoji::smile:";
  input.value = `${typed} :smile:`;
  input.setSelectionRange(typed.length, typed.length);

  onChatInput(input, "lobby");

  expect(input.value).toBe(`:not_an_emoji:${emoji} ${emoji}`);
  const caret = `:not_an_emoji:${emoji}`.length;
  expect(input.selectionStart).toBe(caret);
  expect(input.selectionEnd).toBe(caret);
});
