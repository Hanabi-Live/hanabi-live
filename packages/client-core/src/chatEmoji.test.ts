// @vitest-environment jsdom

import { CHAT_EMOJIS } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";

vi.mock("./modals.ts", () => ({}));
const { init, substituteEmoji } = await import("./chatCompletion.ts");
init();

test("chat fills in the aliases of thumbs up and thumbs down", () => {
  const thumbsUp = CHAT_EMOJIS["+1"];
  const thumbsDown = CHAT_EMOJIS["-1"];
  expect(substituteEmoji("Nice :thumbsup: :thumbsdown:")).toBe(
    `Nice ${thumbsUp} ${thumbsDown}`,
  );
  expect(substituteEmoji(":+1: :-1:")).toBe(`${thumbsUp} ${thumbsDown}`);
});
