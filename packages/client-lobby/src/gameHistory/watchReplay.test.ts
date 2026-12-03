// @vitest-environment jsdom

import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { watchReplay } from "./watchReplay.ts";

const send = vi.fn();

beforeEach(() => {
  globals.conn = { send } as unknown as Connection;
  send.mockClear();
});

/** Answers the last request, as the server does after the replay opens or is refused. */
function answer() {
  const onReply = send.mock.calls.at(-1)?.[2] as
    ((reply: { ok: boolean }) => void) | undefined;
  onReply?.({ ok: true });
}

describe("watchReplay", () => {
  test("ignores a second click until the server answers", () => {
    // A double-click on the button of a shared replay.
    watchReplay(42, true);
    watchReplay(42, true);
    expect(send).toHaveBeenCalledTimes(1);

    answer();
    watchReplay(42, false);
    expect(send).toHaveBeenCalledTimes(2);
    answer();
  });
});
