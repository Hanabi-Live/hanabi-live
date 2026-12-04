import { expect, test, vi } from "vitest";

vi.mock("./chat.ts", () => ({}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({}));
const { store } = await import("@hanabi-live/client-core/store.ts");
const { gameChatUnreadChanged, gameChatZenChanged } =
  await import("./gameChatSlice.ts");
const { getChatButtonText } = await import("./zen.ts");

test("a finished game shows its unread messages when zen mode stayed on", () => {
  // We turned zen mode on in a game and left it before it ended. Then we watch a replay.
  store.dispatch(gameChatZenChanged(true));
  store.dispatch(gameChatUnreadChanged(2));

  expect(getChatButtonText(true)).toContain("(2)");
});
