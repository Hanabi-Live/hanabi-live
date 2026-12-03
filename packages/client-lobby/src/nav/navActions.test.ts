import { store } from "@hanabi-live/client-core/store.ts";
import { tableIdSchema } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";

const TABLE_ID = tableIdSchema.parse(1);
const TABLE = {
  tableId: TABLE_ID,
  spectators: [],
} as const;
const send = vi.fn();

vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
      canSend: () => true,
    },
    tableId: undefined,
    leftTableId: undefined,
    spectatingInsteadTableId: undefined,
    joinedTableId: TABLE_ID,
  },
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("../pregame/pregame.ts", () => ({}));
vi.mock(import("../tables/tableActions.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  tableSpectate: vi.fn<() => void>(),
}));
vi.mock(
  import("@hanabi-live/client-core/tablesSlice.ts"),
  async (importOriginal) => ({
    ...(await importOriginal()),
    selectTable: () => TABLE as never,
  }),
);
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const { tableSpectate } = await import("../tables/tableActions.ts");
const { spectateGame, leaveGame } = await import("./navActions.ts");

test("spectating instead of playing ignores the reply to our leave", () => {
  globals.tableId = TABLE_ID;

  spectateGame();

  expect(send).toHaveBeenCalledWith("tableLeave", {
    tableId: TABLE_ID,
  });
  expect(tableSpectate).toHaveBeenCalledWith(TABLE);
  // "tableLeft" then does not hide the pre-game. The table stays ours, so that the pre-game's
  // buttons and chat still work before "tableJoined" arrives.
  expect(globals.tableId).toBe(TABLE_ID);
  expect(globals.spectatingInsteadTableId).toBe(TABLE_ID);
});

test("leaving a pre-game sends one leave when the button is double-clicked", () => {
  send.mockClear();

  leaveGame();
  // The flag disables the pregame's buttons until the server answers.
  expect(store.getState().pregame.tableRequestSent).toBe(true);
  leaveGame();
  expect(send).toHaveBeenCalledTimes(1);

  // The server answers, so a later click sends again.
  (send.mock.calls[0]![2] as () => void)();
  expect(store.getState().pregame.tableRequestSent).toBe(false);
  leaveGame();
  expect(send).toHaveBeenCalledTimes(2);
});
