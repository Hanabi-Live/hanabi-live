// @vitest-environment jsdom

import { CHAT_EMOJIS, CHAT_EMOTES } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";

vi.mock("./modals.ts", () => ({}));
const { substituteEmoji } = await import("./chatCompletion.ts");

test("chat fills in the aliases of thumbs up and thumbs down", () => {
  const thumbsUp = CHAT_EMOJIS["+1"];
  const thumbsDown = CHAT_EMOJIS["-1"];
  expect(substituteEmoji("Nice :thumbsup: :thumbsdown:")).toBe(
    `Nice ${thumbsUp} ${thumbsDown}`,
  );
  expect(substituteEmoji(":+1: :-1:")).toBe(`${thumbsUp} ${thumbsDown}`);
});

test("each emote has one name", () => {
  const names = Object.values(CHAT_EMOTES).flat();
  expect(new Set(names).size).toBe(names.length);
});
