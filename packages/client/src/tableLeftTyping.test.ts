// @vitest-environment jsdom

// When the server takes us out of a game or a replay ("tableLeft" on the game screen), the names of
// the people who were typing there stay. The server sends this when a shared replay closes for
// being idle and when a table fails. It does not say that they stopped typing, and the client
// ignores such a message for a table that is not ours. So the names show at the next table that we
// go to, for as long as we stay there. Every other way out of a table clears the list:
// `pregame.hide`, `backToLobby`, and a reconnect.

import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { typingCleared } from "@hanabi-live/client-core/typingSlice.ts";
import { tableIdSchema } from "@hanabi-live/data";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    tableId: undefined,
  },
}));
vi.mock("@hanabi-live/client-game/main.ts", () => ({ hide: vi.fn() }));
vi.mock(
  "@hanabi-live/client-game/oldUi/reactive/views/spectatorsView.ts",
  () => ({}),
);
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/sounds.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/history.ts", () => ({}));
vi.mock("@hanabi-live/client-lobby/login.ts", () => ({ hide: vi.fn() }));
vi.mock("@hanabi-live/client-lobby/url.ts", () => ({ parseAndGoto: vi.fn() }));
vi.mock("@hanabi-live/client-core/theme.ts", () => ({ setDarkMode: vi.fn() }));
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const gameMain = await import("@hanabi-live/client-game/main.ts");
const { commands } = await import("./commands.ts");
const { lobbyCommands } = await import("./lobbyCommands.ts");

const TABLE_ID = tableIdSchema.parse(1);

beforeEach(() => {
  store.dispatch(typingCleared());
});

test("a game that the server closes leaves no one typing", () => {
  // We watch a shared replay, and Alice starts to type in its chat.
  globals.tableId = TABLE_ID;
  store.dispatch(screenChanged(Screen.Game));
  commands.get("chatTyping")?.({
    tableId: TABLE_ID,
    username: "Alice",
    typing: true,
  });
  expect(store.getState().typing).toEqual(["Alice"]);

  // The server closes the replay.
  lobbyCommands.get("tableLeft")?.({ tableId: TABLE_ID });
  expect(gameMain.hide).toHaveBeenCalledTimes(1);
  expect(globals.tableId).toBeUndefined();

  expect(store.getState().typing).toEqual([]);
});
