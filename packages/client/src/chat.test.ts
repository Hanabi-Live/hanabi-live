// @vitest-environment jsdom
import { MAX_CHAT_LENGTH, WEBSITE_CHAT_COMMANDS } from "@hanabi-live/data";
import { beforeEach, expect, test, vi } from "vitest";

const send = vi.fn();
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    muted: false,
    connection: {
      send,
      canSend: () => true,
    },
  },
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/createGame.ts", () => ({}));
vi.mock("@hanabi-live/client-game/createReplayJson.ts", () => ({}));
const { store } = await import("@hanabi-live/client-core/store.ts");
const { add, addList } = await import("@hanabi-live/client-core/chat.ts");
const { onChatInput, onChatKeyDown } =
  await import("@hanabi-live/client-core/chatInput.ts");
const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
const { screenChanged, joinedTableChanged } =
  await import("@hanabi-live/client-core/sessionSlice.ts");
const { addLobbyChatBox } =
  await import("@hanabi-live/client-lobby/chat/lobbyChatBox.ts");
const { addPregameChatBox } =
  await import("@hanabi-live/client-lobby/pregame/pregameChatBox.ts");

const { addGameChatBox } = await import("@hanabi-live/client-game/chat.ts");
const { gameStarted, gameCleared } =
  await import("@hanabi-live/client-game/gameSlice.ts");

// The app adds the chat boxes when the page starts.
addLobbyChatBox();
addPregameChatBox();
addGameChatBox();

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
  const input = document.createElement("textarea");
  input.value = "/shrug ";
  onChatInput(input, "lobby");
  onChatKeyDown(input, "lobby", new KeyboardEvent("keydown", { key: "Enter" }));

  expect(localLines()).not.toContain(
    "The chat command of /shrug is not valid. Use /commands to get a list of available commands.",
  );
});

test('a message is too long when it is past the limit after "/shrug" becomes the shrug', () => {
  // The shrug is longer than its command. The server counts the text that it receives.
  const input = document.createElement("textarea");
  const text = `/shrug ${"a".repeat(MAX_CHAT_LENGTH - "/shrug ".length)}`;
  input.value = text;
  onChatInput(input, "lobby");
  onChatKeyDown(input, "lobby", new KeyboardEvent("keydown", { key: "Enter" }));

  expect(send).not.toHaveBeenCalled();
  expect(input.value).toBe(text);
});

test("a message of a table that we left does not show in the chat of the next table", () => {
  // We left table 1 for table 2. Table 1 sent the message before the server read that we left.
  store.dispatch(screenChanged(Screen.PreGame));
  store.dispatch(joinedTableChanged(2 as never));

  add(
    {
      text: "hello",
      sentAt: "2026-11-30T00:00:00.000Z",
      tableId: 1,
      kind: {
        type: "public",
        author: {
          type: "user",
          username: "Alice",
        },
      },
    } as unknown as Parameters<typeof add>[0],
    false,
  );

  expect(store.getState().pregame.chatLines).toEqual([]);
});

test("the past messages of a table go above a message that arrived before them", () => {
  store.dispatch(screenChanged(Screen.PreGame));
  store.dispatch(joinedTableChanged(3 as never));
  function message(text: string, minute: number) {
    return {
      text,
      sentAt: `2026-11-30T00:0${minute}:00.000Z`,
      tableId: 3,
      kind: {
        type: "public",
        author: {
          type: "user",
          username: "Alice",
        },
      },
    } as unknown as Parameters<typeof add>[0];
  }

  // The server sends the past messages of a game with its state. A new message can arrive first.
  add(message("third", 3), false);
  addList([
    message("first", 1),
    message("second", 2),
    message("third", 3),
    message("fourth", 4),
  ]);

  expect(store.getState().pregame.chatLines.map((line) => line.text)).toEqual([
    "first",
    "second",
    "third",
    "fourth",
  ]);
});

test("a private message in a solo replay, which has no chat, shows in the lobby chat", () => {
  store.dispatch(screenChanged(Screen.Game));
  store.dispatch(joinedTableChanged(4 as never));
  store.dispatch(
    gameStarted({
      finished: true,
      replay: {
        shared: undefined,
      },
    } as unknown as Parameters<typeof gameStarted>[0]),
  );

  add(
    {
      text: "are you there?",
      sentAt: "2026-11-30T00:00:00.000Z",
      kind: {
        type: "private",
        author: {
          type: "user",
          username: "Alice",
        },
        recipient: store.getState().session.username,
      },
    } as unknown as Parameters<typeof add>[0],
    false,
  );
  store.dispatch(gameCleared());

  expect(store.getState().gameChat.lines).toEqual([]);
  expect(store.getState().lobbyChat.lines.map((line) => line.text)).toContain(
    "are you there?",
  );
});
