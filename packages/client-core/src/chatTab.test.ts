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

test("a completion starts again after the text changes without an input event", () => {
  // The emoji picker adds to the text without one.
  const input = document.createElement("input");
  input.value = "Quin";
  tab(input, false);
  expect(input.value).toBe("Quincy");

  input.value += " :)";
  tab(input, false);
  expect(input.value).toBe("Quincy :)");
});
