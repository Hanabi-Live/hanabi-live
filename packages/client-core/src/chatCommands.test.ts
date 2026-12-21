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
vi.mock("./modals.ts", () => ({}));
const { getLastPrivateMessageSender, sendSelfPmFromServer } =
  await import("./chat.ts");
const { globals } = await import("./Globals.ts");
const { getVariantFromArgs, chatCommands } = await import("./chatCommands.ts");

const brownFivesPrism6Suits = "Brown-Fives & Prism (6 Suits)";

describe("functions", () => {
  // The server finds the variant that the text names, ignoring case, or the first one that starts
  // with it.
  describe("parsing variant from input", () => {
    test.each([
      ["Brown-Fives & Prism (6 Suits)", brownFivesPrism6Suits],
      ["Brown-Fives & Pri", "Brown-Fives & Pri"],
      ["   Brown-Fives   &  Prism   (6   Suits)    ", brownFivesPrism6Suits],
      ["   Brown -Fives& Prism(  6 Suits   )  ", brownFivesPrism6Suits],
      ["  bROWN -FivES   &prism(6 suits )", brownFivesPrism6Suits],
      ["black & rainbow (6", "Black & Rainbow (6"],
    ])("cleans up the spaces and case of %j", (input, expected) => {
      expect(getVariantFromArgs(input.split(" "))).toBe(expected);
    });
    test("is empty without input", () => {
      expect(getVariantFromArgs([])).toBe("");
    });
  });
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

/** Runs "/pmhistory" and returns the data that it requested, if any. */
function pmHistory(args: readonly string[]): unknown {
  const send = vi.fn();
  Object.assign(globals, {
    connection: {
      send,
    },
  });
  chatCommands.get("pmhistory")?.(undefined, args);
  return send.mock.calls[0]?.[1];
}

describe("/pmhistory", () => {
  test("requests five messages by default", () => {
    expect(pmHistory([])).toEqual({ limit: 5 });
    expect(pmHistory(["Alice"])).toEqual({
      recipient: "Alice",
      limit: 5,
    });
  });

  test("accepts an amount with or without a username", () => {
    expect(pmHistory(["15"])).toEqual({ limit: 15 });
    expect(pmHistory(["Alice", "15"])).toEqual({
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
    expect(pmHistory(args)).toBeUndefined();
  });
});
