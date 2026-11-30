// @vitest-environment jsdom
import { WEBSITE_CHAT_COMMANDS } from "@hanabi-live/data";
import { beforeEach, expect, test, vi } from "vitest";

const send = vi.fn();
vi.mock("./Globals.ts", () => ({
  globals: {
    muted: false,
    tableId: undefined,
    connection: {
      send,
      canSend: () => true,
    },
  },
}));
vi.mock("./modals.ts", () => ({}));
vi.mock("./lobby/createGame.ts", () => ({}));
vi.mock("./lobby/createReplayJson.ts", () => ({}));
const { store } = await import("./store.ts");
const { onChatInput, onChatKeyDown } = await import("./chat.ts");

beforeEach(() => {
  send.mockClear();
});

/** The text of the lines that the client wrote itself in the lobby chat. */
function localLines(): readonly string[] {
  return store.getState().lobbyChat.lines.map((line) =>
    (line.localParts ?? [])
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        return "code" in part ? part.code : "";
      })
      .join(""),
  );
}

test('"/shrug" with a space or text after it is a command that the website runs', () => {
  // The server lists "/shrug" as a command of the website, and "/commands" shows it.
  expect(WEBSITE_CHAT_COMMANDS).toContain("shrug");

  // A phone keyboard that completes the word adds a space, and a paste can carry text. Then the
  // chat box does not see exactly "/shrug", so it does not replace the text.
  const input = document.createElement("input");
  input.value = "/shrug ";
  onChatInput(input, "lobby");
  onChatKeyDown(input, "lobby", new KeyboardEvent("keydown", { key: "Enter" }));

  expect(localLines()).not.toContain(
    "The chat command of /shrug is not valid. Use /commands to get a list of available commands.",
  );
});
