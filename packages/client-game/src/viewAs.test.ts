// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { joinedTableChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { tableIdSchema } from "@hanabi-live/data";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { viewAs } from "./viewAs.ts";

vi.mock("./gameSession.ts", () => ({
  currentState: () => ({
    playing: false,
    finished: false,
  }),
}));

const TABLE_ID = tableIdSchema.parse(7);
const send = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  globals.conn = { send } as unknown as Connection;
  store.dispatch(joinedTableChanged(TABLE_ID));
  send.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  store.dispatch(joinedTableChanged(undefined));
});

describe("viewAs", () => {
  test("shadows a player of an ongoing game without leaving the table", () => {
    viewAs(2);
    vi.runAllTimers();

    // Leaving the table would show the lobby until the game opens again.
    expect(send.mock.calls).toEqual([
      [
        "tableSpectate",
        {
          tableId: TABLE_ID,
          shadowingPlayerIndex: 2,
        },
      ],
    ]);
    expect(getTableId()).toBe(TABLE_ID);
  });

  test("does nothing after we left the table", () => {
    viewAs(2);
    store.dispatch(joinedTableChanged(undefined));
    vi.runAllTimers();

    expect(send).not.toHaveBeenCalled();
  });
});
