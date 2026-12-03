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
