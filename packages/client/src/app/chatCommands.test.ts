import { WEBSITE_CHAT_COMMANDS } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";

vi.mock("../chat.ts", () => ({}));
vi.mock("../onlineUsers.ts", () => ({}));
vi.mock("../Globals.ts", () => ({}));
vi.mock("../modals.ts", () => ({}));
vi.mock("../game/createReplayJson.ts", () => ({}));
vi.mock("../lobby/createGame.ts", () => ({}));
const { chatCommands } = await import("../chatCommands.ts");
const { addGameChatCommands } = await import("../game/gameChatCommands.ts");
const { addPregameChatCommands } =
  await import("../lobby/pregameChatCommands.ts");

test("runs the chat commands that the server lists as website commands", () => {
  // The app adds the commands of the game and the pre-game when the page starts.
  addGameChatCommands();
  addPregameChatCommands();

  // The chat box replaces the text of "/shrug" before the player sends it.
  expect([...chatCommands.keys(), "shrug"].toSorted()).toEqual(
    [...WEBSITE_CHAT_COMMANDS].toSorted(),
  );
});
