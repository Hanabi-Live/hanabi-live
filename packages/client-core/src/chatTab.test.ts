// @vitest-environment jsdom

import { expect, test, vi } from "vitest";

vi.mock("./onlineUsers.ts", () => ({
  getOnlineUsernames: () => ["Quincy", "Quinn", "Quentin"],
}));
vi.mock("./modals.ts", () => ({}));
const { completeFinalWord } = await import("./chat.ts");

test("each text box completes its own word", () => {
  const lobby = document.createElement("input");
  const pregame = document.createElement("input");

  expect(completeFinalWord(lobby, "Quin", false)).toBe("Quincy");

  // The matches of the first box do not go to the second one.
  expect(completeFinalWord(pregame, "hello Que", false)).toBe("hello Quentin");
});

test("a completion starts again after the text changes without an input event", () => {
  // The emoji picker adds to the text without one.
  const input = document.createElement("input");
  expect(completeFinalWord(input, "Quin", false)).toBe("Quincy");
  expect(completeFinalWord(input, "Quincy :)", false)).toBe("Quincy :)");
});
