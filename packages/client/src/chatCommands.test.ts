import { WEBSITE_CHAT_COMMANDS } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/chat.ts", () => ({}));
vi.mock("@hanabi-live/client-core/onlineUsers.ts", () => ({}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-game/createReplayJson.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/createGame.ts", () => ({}));
const { chatCommands } =
  await import("@hanabi-live/client-core/chatCommands.ts");
const { addGameChatCommands } =
  await import("@hanabi-live/client-game/gameChatCommands.ts");
const { addPregameChatCommands } =
  await import("@hanabi-live/client-lobby/pregameChatCommands.ts");

test("runs the chat commands that the server lists as website commands", () => {
  // The app adds the commands of the game and the pre-game when the page starts.
  addGameChatCommands();
  addPregameChatCommands();

  // The chat box replaces the text of "/shrug" before the player sends it.
  expect([...chatCommands.keys(), "shrug"].toSorted()).toEqual(
    [...WEBSITE_CHAT_COMMANDS].toSorted(),
  );
});
