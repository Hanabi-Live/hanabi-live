import type { Connection } from "@hanabi-live/client-core/Connection.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import type { Mock } from "vitest";

/**
 * Makes `send` the `send` of the connection, so that a test can check the requests. `canSend` is
 * whether the connection is open, for code that checks it.
 */
export function fakeConnection(send: Mock, canSend?: boolean): void {
  globals.conn = {
    send,
    ...(canSend !== undefined && { canSend: () => canSend }),
  } as unknown as Connection;
}

/** Answers the last request that `send` got with success, as the server does. */
export function answerLastRequest(send: Mock): void {
  const onReply = send.mock.calls.at(-1)?.[2] as
    ((reply: { readonly ok: true }) => void) | undefined;
  onReply?.({ ok: true });
}
