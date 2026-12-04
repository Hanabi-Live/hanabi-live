// @vitest-environment jsdom
import { tableIdSchema } from "@hanabi-live/data";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Connection, Reply } from "./Connection.ts";
import { globals } from "./Globals.ts";
import { joinedTableChanged } from "./sessionSlice.ts";
import { store } from "./store.ts";

const TABLE_ID = tableIdSchema.parse(1);

type OnReply = (reply: Reply<"tableUnattend">) => void;

const send =
  vi.fn<(command: string, data: unknown, onReply?: OnReply) => void>();

/** Answers the last request as a connection that is down does. */
function dropLastRequest() {
  send.mock.lastCall?.[2]?.({
    ok: false,
    refused: false,
  });
}

describe("a table that we left while the connection was down", () => {
  beforeEach(() => {
    send.mockClear();
    globals.conn = { send } as unknown as Connection;
    store.dispatch(joinedTableChanged(TABLE_ID));
    globals.unattendTable();
    dropLastRequest();
    send.mockClear();
  });

  test("is left again when the server still lists us at it", () => {
    globals.resendDroppedUnattend([TABLE_ID]);

    expect(send).toHaveBeenCalledWith(
      "tableUnattend",
      { tableId: TABLE_ID },
      expect.any(Function),
    );

    // The request reached the server, so the next reconnect does not send it again.
    send.mock.lastCall?.[2]?.({
      ok: true,
      data: undefined,
    });
    send.mockClear();
    globals.resendDroppedUnattend([TABLE_ID]);

    expect(send).not.toHaveBeenCalled();
  });

  test("is left again after the next reconnect when the connection dropped the request again", () => {
    globals.resendDroppedUnattend([TABLE_ID]);
    dropLastRequest();
    send.mockClear();

    globals.resendDroppedUnattend([TABLE_ID]);

    expect(send).toHaveBeenCalledTimes(1);
  });

  test("is not left again when the server does not list us at it", () => {
    globals.resendDroppedUnattend([]);

    expect(send).not.toHaveBeenCalled();
  });

  test("is not left when we came back to it", () => {
    store.dispatch(joinedTableChanged(TABLE_ID));

    globals.resendDroppedUnattend([TABLE_ID]);

    expect(send).not.toHaveBeenCalled();
  });
});
