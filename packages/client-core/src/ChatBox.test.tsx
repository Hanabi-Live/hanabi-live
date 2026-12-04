// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ChatLine } from "./ChatBox.tsx";
import type * as ChatText from "./chatText.ts";

vi.mock("./modals.ts", () => ({
  isModalVisible: () => false,
}));
const chatSegments = vi.hoisted(() => vi.fn());
vi.mock("./chatText.ts", async (importOriginal) => {
  const original = await importOriginal<typeof ChatText>();
  chatSegments.mockImplementation(original.chatSegments);
  return {
    ...original,
    chatSegments,
  };
});
const { ChatTextBox } = await import("./ChatBox.tsx");

/**
 * A stand-in for `ResizeObserver`, which jsdom does not have. Since jsdom has no layout, nothing
 * changes size.
 */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The chats pass a function that stays the same. */
const acceptSuggestion = vi.fn<() => void>();

function chatLine(key: number): ChatLine {
  return {
    key,
    fadeIn: false,
    time: "12:00",
    author: "Alice",
    fromServer: false,
    text: `Message ${key}`,
  };
}

test("a new line draws only that line", () => {
  // The lobby chat keeps every line that arrives, so it can be long.
  const lines = Array.from({ length: 100 }, (_, i) => chatLine(i));
  const { rerender } = render(
    <ChatTextBox
      id="chat"
      lines={lines}
      onAcceptSuggestion={acceptSuggestion}
    />,
  );
  chatSegments.mockClear();

  rerender(
    <ChatTextBox
      id="chat"
      lines={[...lines, chatLine(lines.length)]}
      onAcceptSuggestion={acceptSuggestion}
    />,
  );

  expect(chatSegments).toHaveBeenCalledTimes(1);
});
