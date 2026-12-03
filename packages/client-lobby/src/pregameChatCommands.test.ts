import { describe, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/chat.ts", () => ({
  SelfChatMessageType: {},
  sendSelfPmFromServer: vi.fn(),
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {},
}));
vi.mock("./createGame.ts", () => ({ rememberVariant: vi.fn() }));
const { sendSelfPmFromServer } =
  await import("@hanabi-live/client-core/chat.ts");
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const { chatCommands } =
  await import("@hanabi-live/client-core/chatCommands.ts");
const { addPregameChatCommands } = await import("./pregameChatCommands.ts");
addPregameChatCommands();

describe("/setvariant", () => {
  test("does nothing outside a pre-game, even after we saw one", async () => {
    const { store } = await import("@hanabi-live/client-core/store.ts");
    const { gameChanged } = await import("./pregame/pregameSlice.ts");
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
    const { screenChanged } =
      await import("@hanabi-live/client-core/sessionSlice.ts");
    const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
    store.dispatch(screenChanged(Screen.PreGame));
    chatCommands.get("sv")?.(undefined, ["Rainbow", "(6", "Suits)"]);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
