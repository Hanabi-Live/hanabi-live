import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { tableIdSchema } from "@hanabi-live/data";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { answerLastRequest } from "../test/fakeConnection.ts";

// The mock of "Globals.ts" uses it, so it must exist before the imports.
const send = vi.hoisted(() => vi.fn());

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

beforeEach(() => {
  send.mockClear();
  store.dispatch(screenChanged(Screen.Lobby));
});

describe("entering a table", () => {
  test.each([
    [
      "joins",
      () => {
        tableJoin(TABLE);
      },
    ],
    [
      "spectates",
      () => {
        tableSpectate(TABLE.tableId);
      },
    ],
  ] as const)("%s once when a row is double-clicked", (_name, action) => {
    action();
    action();
    expect(send).toHaveBeenCalledTimes(1);

    answerLastRequest(send);
    action();
    expect(send).toHaveBeenCalledTimes(2);
    answerLastRequest(send);
  });
});
