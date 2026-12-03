// @vitest-environment jsdom

import { expect, test, vi } from "vitest";

vi.mock("./onlineUsers.ts", () => ({
  getOnlineUsernames: () => ["Quincy", "Quinn", "Quentin"],
}));
vi.mock("./modals.ts", () => ({}));
const { tab } = await import("./chat.ts");

test("each text box completes its own word", () => {
  const lobby = document.createElement("input");
  const pregame = document.createElement("input");

  lobby.value = "Quin";
  tab(lobby, false);
  expect(lobby.value).toBe("Quincy");

  // The matches of the first box do not go to the second one.
  pregame.value = "hello Que";
  tab(pregame, false);
  expect(pregame.value).toBe("hello Quentin");
});
