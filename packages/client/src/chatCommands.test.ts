import { WEBSITE_CHAT_COMMANDS } from "@hanabi-live/data";
import { describe, expect, test, vi } from "vitest";

vi.mock("./chat.ts", () => ({
  SelfChatMessageType: {},
  sendSelfPmFromServer: vi.fn(),
  sendChat: vi.fn(),
  getLastPrivateMessageSender: vi.fn(),
}));
vi.mock("./onlineUsers.ts", () => ({
  findOnlineUser: (username: string) => ({ username }),
}));
vi.mock("./Globals.ts", () => ({
  globals: {},
}));
vi.mock("./lobby/createGame.ts", () => ({}));
vi.mock("./modals.ts", () => ({}));
vi.mock("./lobby/createReplayJson.ts", () => ({
  createJsonFromReplay: vi.fn(),
}));
const { getLastPrivateMessageSender, sendSelfPmFromServer } =
  await import("./chat.ts");
const { globals } = await import("./Globals.ts");
const { parsePmHistoryCommandArgs, getVariantFromArgs, chatCommands } =
  await import("./chatCommands.ts");

const brownFivesPrism6Suits = "Brown-Fives & Prism (6 Suits)";

describe("functions", () => {
  describe("parsing PM history arguments", () => {
    test("uses five messages by default", () => {
      expect(parsePmHistoryCommandArgs([])).toEqual({ limit: 5 });
      expect(parsePmHistoryCommandArgs(["Alice"])).toEqual({
        recipient: "Alice",
        limit: 5,
      });
    });

    test("accepts an amount with or without a username", () => {
      expect(parsePmHistoryCommandArgs(["15"])).toEqual({ limit: 15 });
      expect(parsePmHistoryCommandArgs(["Alice", "15"])).toEqual({
        recipient: "Alice",
        limit: 15,
      });
    });

    test.each([
      [["0"]],
      [["101"]],
      [["Alice", "0"]],
      [["Alice", "101"]],
      [["Alice", "nope"]],
      [["Alice", "5", "extra"]],
    ])("rejects invalid arguments: %j", (args: readonly string[]) => {
      expect(parsePmHistoryCommandArgs(args)).toBeUndefined();
    });
  });

  // The server finds the variant that the text names, ignoring case, or the first one that starts
  // with it.
  describe("parsing variant from input", () => {
    test.each([
      ["Brown-Fives & Prism (6 Suits)", brownFivesPrism6Suits],
      ["Brown-Fives & Pri", "Brown-Fives & Pri"],
      ["   Brown-Fives   &  Prism   (6   Suits)    ", brownFivesPrism6Suits],
      ["   Brown -Fives& Prism(  6 Suits   )  ", brownFivesPrism6Suits],
      ["  bROWN -FivES   &prism(6 suits )", brownFivesPrism6Suits],
      ["rgb mix (6", "Rgb Mix (6"],
    ])("cleans up the spaces and case of %j", (input, expected) => {
      expect(getVariantFromArgs(input.split(" "))).toBe(expected);
    });
    test("is empty without input", () => {
      expect(getVariantFromArgs([])).toBe("");
    });
  });
});

test("runs the chat commands that the server lists as website commands", () => {
  // The chat box replaces the text of "/shrug" before the player sends it.
  expect([...chatCommands.keys(), "shrug"].toSorted()).toEqual(
    [...WEBSITE_CHAT_COMMANDS].toSorted(),
  );
});

describe("/r", () => {
  test("sends a private message to the last player who sent us one", () => {
    const send = vi.fn();
    Object.assign(globals, {
      connection: {
        send,
      },
    });
    vi.mocked(getLastPrivateMessageSender).mockReturnValue("Alice");
    chatCommands.get("r")?.(undefined, ["hello", "there"]);
    expect(send).toHaveBeenCalledWith("chatPm", {
      text: "hello there",
      recipient: "Alice",
    });
  });

  test("only tells the player when no one has sent them a private message", () => {
    const send = vi.fn();
    Object.assign(globals, {
      connection: {
        send,
      },
    });
    vi.mocked(getLastPrivateMessageSender).mockReturnValue(undefined);
    chatCommands.get("r")?.(undefined, ["hello"]);
    expect(send).not.toHaveBeenCalled();
    expect(sendSelfPmFromServer).toHaveBeenCalledWith(
      "No one has sent you a private message yet, so you cannot reply.",
      undefined,
      undefined,
    );
  });
});

describe("/setvariant", () => {
  test("does nothing outside a pre-game, even after we saw one", async () => {
    const { store } = await import("./store.ts");
    const { gameChanged } = await import("./lobby/pregame/pregameSlice.ts");
    const send = vi.fn();
    Object.assign(globals, {
      connection: {
        send,
      },
      tableId: 1,
    });
    // The details of a table can arrive while its pre-game does not show.
    store.dispatch(
      gameChanged({
        settings: {
          options: {},
        },
      } as Parameters<typeof gameChanged>[0]),
    );
    vi.mocked(sendSelfPmFromServer).mockClear();

    chatCommands.get("sv")?.(undefined, ["Rainbow", "(6", "Suits)"]);
    expect(send).not.toHaveBeenCalled();
    expect(sendSelfPmFromServer).toHaveBeenCalledWith(
      "You can only change the variant before the game starts.",
      undefined,
      undefined,
    );

    // In the pre-game, the command asks the server.
    const { screenChanged } = await import("./sessionSlice.ts");
    const { Screen } = await import("./lobby/types/Screen.ts");
    store.dispatch(screenChanged(Screen.PreGame));
    chatCommands.get("sv")?.(undefined, ["Rainbow", "(6", "Suits)"]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
