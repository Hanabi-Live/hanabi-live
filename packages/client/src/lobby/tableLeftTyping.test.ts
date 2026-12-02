// @vitest-environment jsdom

// When the server takes us out of a game or a replay ("tableLeft" on the game screen), the names of
// the people who were typing there stay. The server sends this when a shared replay closes for
// being idle and when a table fails. It does not say that they stopped typing, and the client
// ignores such a message for a table that is not ours. So the names show at the next table that we
// go to, for as long as we stay there. Every other way out of a table clears the list:
// `pregame.hide`, `backToLobby`, and a reconnect.

import { tableIdSchema } from "@hanabi-live/data";
import { beforeEach, expect, test, vi } from "vitest";
import { screenChanged } from "../sessionSlice.ts";
import { store } from "../store.ts";
import { Screen } from "../types/Screen.ts";
import { typingCleared } from "./pregame/pregameSlice.ts";

vi.mock("../Globals.ts", () => ({
  globals: {
    tableId: undefined,
  },
}));
vi.mock("../game/main.ts", () => ({ hide: vi.fn() }));
vi.mock("../game/ui/reactive/views/spectatorsView.ts", () => ({}));
vi.mock("../modals.ts", () => ({}));
vi.mock("../sounds.ts", () => ({}));
vi.mock("./history.ts", () => ({}));
vi.mock("./login.ts", () => ({ hide: vi.fn() }));
vi.mock("./url.ts", () => ({ parseAndGoto: vi.fn() }));
vi.mock("../theme.ts", () => ({ setDarkMode: vi.fn() }));
const { globals } = await import("../Globals.ts");
const gameMain = await import("../game/main.ts");
const { commands } = await import("../app/commands.ts");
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
  expect(store.getState().pregame.typing).toEqual(["Alice"]);

  // The server closes the replay.
  lobbyCommands.get("tableLeft")?.({ tableId: TABLE_ID });
  expect(gameMain.hide).toHaveBeenCalledTimes(1);
  expect(globals.tableId).toBeUndefined();

  expect(store.getState().pregame.typing).toEqual([]);
});
