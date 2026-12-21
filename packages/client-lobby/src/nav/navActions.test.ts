import { getTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { joinedTableChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { tableIdSchema } from "@hanabi-live/data";
import { expect, test, vi } from "vitest";
import { makeTable } from "../test/makeTable.ts";

const TABLE_ID = tableIdSchema.parse(1);
const TABLE = makeTable({ tableId: TABLE_ID });
const OLD_TABLE_ID = tableIdSchema.parse(2);
const send = vi.fn();
const askForPassword =
  vi.fn<(tableId: number, leaveTableId?: number) => void>();
let selectedTable: object = TABLE;

vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
      canSend: () => true,
    },
    leftTableId: undefined,
    spectatingInsteadTableId: undefined,
  },
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ askForPassword }));
vi.mock("../pregame/pregame.ts", () => ({ hide: vi.fn() }));
vi.mock(import("../tables/tableActions.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  tableSpectate:
    vi.fn<
      (table: unknown, shadowing?: unknown, onRefused?: () => void) => void
    >(),
}));
vi.mock(
  import("@hanabi-live/client-core/tablesSlice.ts"),
  async (importOriginal) => ({
    ...(await importOriginal()),
    selectTable: () => selectedTable as never,
  }),
);
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const { usernameChanged, screenChanged } =
  await import("@hanabi-live/client-core/sessionSlice.ts");
const { tablesListed } =
  await import("@hanabi-live/client-core/tablesSlice.ts");
const { Screen } = await import("@hanabi-live/client-core/types/Screen.ts");
const pregame = await import("../pregame/pregame.ts");
const { tableRequestSentChanged } = await import("../pregame/pregameSlice.ts");
const { tableSpectate } = await import("../tables/tableActions.ts");
const { joinGame, spectateGame, leaveGame } = await import("./navActions.ts");

test("spectating instead of playing ignores the reply to our leave", () => {
  store.dispatch(joinedTableChanged(TABLE_ID));

  spectateGame();

  expect(send).toHaveBeenCalledWith("tableLeave", {
    tableId: TABLE_ID,
  });
  expect(tableSpectate).toHaveBeenCalledWith(
    TABLE_ID,
    undefined,
    expect.any(Function),
  );
  // "tableLeft" then does not hide the pre-game. The table stays ours, so that the pre-game's
  // buttons and chat still work before "tableJoined" arrives.
  expect(getTableId()).toBe(TABLE_ID);
  expect(globals.spectatingInsteadTableId).toBe(TABLE_ID);
});

test("a refused spectate after our leave hides the pre-game", () => {
  store.dispatch(joinedTableChanged(TABLE_ID));
  store.dispatch(screenChanged(Screen.PreGame));

  spectateGame();
  // "tableLeft" arrives first: the server took us out of the table.
  globals.spectatingInsteadTableId = undefined;
  const onRefused = vi.mocked(tableSpectate).mock.lastCall?.[2];
  onRefused?.();

  expect(pregame.hide).toHaveBeenCalledWith();
  expect(getTableId()).toBeUndefined();
});

test("leaving a pre-game sends one leave when the button is double-clicked", () => {
  store.dispatch(joinedTableChanged(TABLE_ID));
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

test("joining a table with a password keeps our other table until the password is sent", () => {
  // The server answered the leave of the test before this one.
  store.dispatch(tableRequestSentChanged(false));
  store.dispatch(screenChanged(Screen.PreGame));
  store.dispatch(usernameChanged("Alice"));
  store.dispatch(
    tablesListed([
      {
        tableId: OLD_TABLE_ID,
        playerNames: ["Alice"],
        phase: {
          type: "pregame",
        },
      } as never,
    ]),
  );
  selectedTable = {
    ...TABLE,
    passwordProtected: true,
  };

  joinGame();
  selectedTable = TABLE;

  // The player can still cancel the password modal, so we have not left the other table.
  expect(send).not.toHaveBeenCalled();
  expect(askForPassword).toHaveBeenCalledWith(TABLE_ID, OLD_TABLE_ID);
});
