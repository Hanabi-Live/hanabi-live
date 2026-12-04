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
    const { joinedTableChanged } =
      await import("@hanabi-live/client-core/sessionSlice.ts");
    const send = vi.fn();
    Object.assign(globals, {
      connection: {
        send,
      },
    });
    store.dispatch(joinedTableChanged(1 as never));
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

    // In the pre-game, the command names the variant that the start of a name names.
    const { screenChanged } =
      await import("@hanabi-live/client-core/sessionSlice.ts");
    const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
    const { findVariant } =
      await import("@hanabi-live/client-core/variantNames.ts");
    const { setTestVariantNames } = await import("./test/variantNames.ts");
    setTestVariantNames();
    store.dispatch(screenChanged(Screen.PreGame));
    chatCommands.get("sv")?.(undefined, ["rainbow", "(6"]);
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
    expect(send.mock.calls[0]?.[1]).toHaveProperty(
      "settings.options.variantRecipe",
      findVariant("Rainbow (6 Suits)")?.recipe,
    );

    // A name that names no variant is explained.
    vi.mocked(sendSelfPmFromServer).mockClear();
    chatCommands.get("sv")?.(undefined, ["Nothing"]);
    await vi.waitFor(() => {
      expect(sendSelfPmFromServer).toHaveBeenCalledWith(
        'There is no variant named "Nothing".',
        undefined,
        undefined,
      );
    });
    expect(send).toHaveBeenCalledTimes(1);

    // A name that the server has not seen yet names a custom variant.
    chatCommands.get("sv")?.(undefined, ["Black", "&", "Pink-Ones"]);
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(2);
    });
    expect(send.mock.calls[1]?.[1]).toHaveProperty(
      "settings.options.variantRecipe",
      "r-y-g-b-bk_1pi",
    );

    // The variant that the table already has is not sent again.
    store.dispatch(
      gameChanged({
        settings: {
          options: {
            variantRecipe: "r-y-g-b-bk_1pi",
          },
        },
      } as Parameters<typeof gameChanged>[0]),
    );
    vi.mocked(sendSelfPmFromServer).mockClear();
    chatCommands.get("sv")?.(undefined, ["black", "&", "pink-ones"]);
    await vi.waitFor(() => {
      expect(sendSelfPmFromServer).toHaveBeenCalledWith(
        "The table already has this variant: Pink-Ones & Black",
        undefined,
        undefined,
      );
    });
    expect(send).toHaveBeenCalledTimes(2);
  });
});
