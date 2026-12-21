// @vitest-environment jsdom

import { expect, test, vi } from "vitest";

vi.mock("./onlineUsers.ts", () => ({
  getOnlineUsernames: () => ["Quincy", "Quinn", "Quentin"],
}));
vi.mock("./modals.ts", () => ({}));
const { completeFinalWord, canCompleteFinalWord } =
  await import("./chatCompletion.ts");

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

test("Tab completes only a word that starts a name, or during a completion", () => {
  const input = document.createElement("input");
  expect(canCompleteFinalWord(input, "r2")).toBe(false);
  expect(canCompleteFinalWord(input, "")).toBe(false);
  expect(canCompleteFinalWord(input, "r2 ")).toBe(false);
  expect(canCompleteFinalWord(input, "r2 Qui")).toBe(true);

  // After the last match, Tab goes back to what was typed, and then through the matches again.
  expect(completeFinalWord(input, "Quinn", false)).toBe("Quinn");
  expect(canCompleteFinalWord(input, "Quinn")).toBe(true);
});

test("Tab without a match leaves the text as it is", () => {
  const input = document.createElement("input");
  expect(completeFinalWord(input, "xylophone ", false)).toBe("xylophone ");
});

test.each([
  ["Not", "NotLikeThis"],
  ["Ka", "Kappa"],
  ["Franker", "FrankerZ"],
  ["monka", "monkaS"],
])("Tab offers a common emote first: %j", (word, emote) => {
  const input = document.createElement("input");
  expect(completeFinalWord(input, word, false)).toBe(emote);
});
