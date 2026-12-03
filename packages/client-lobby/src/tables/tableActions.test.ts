import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { tableIdSchema } from "@hanabi-live/data";
import { beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.fn();

vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
  },
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
const { tableSpectate, tableJoin } = await import("./tableActions.ts");

const TABLE = {
  tableId: tableIdSchema.parse(1),
  passwordProtected: false,
} as Table;

/** Answers the last request, as the server does after we enter the table or it refuses. */
function answer() {
  const onReply = send.mock.calls.at(-1)?.[2] as
    ((reply: { readonly ok: true }) => void) | undefined;
  onReply?.({ ok: true });
}

beforeEach(() => {
  send.mockClear();
  store.dispatch(screenChanged(Screen.Lobby));
});

describe("entering a table", () => {
  test.each([
    ["joins", tableJoin],
    ["spectates", tableSpectate],
  ] as const)("%s once when a row is double-clicked", (_name, action) => {
    action(TABLE);
    action(TABLE);
    expect(send).toHaveBeenCalledTimes(1);

    answer();
    action(TABLE);
    expect(send).toHaveBeenCalledTimes(2);
    answer();
  });
});
