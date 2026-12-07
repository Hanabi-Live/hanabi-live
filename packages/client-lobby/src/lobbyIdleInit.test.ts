// @vitest-environment jsdom

import { MINUTE_IN_MILLISECONDS } from "complete-common";
import { expect, test, vi } from "vitest";

const send = vi.fn<(command: string, data: unknown) => void>();
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    conn: {
      send,
    },
  },
}));
const { lobbyIdleInit, getInactiveToReport } =
  await import("./lobbyIdleInit.ts");

test("reports only what the server does not know", () => {
  expect(getInactiveToReport(14, false)).toBeUndefined();
  expect(getInactiveToReport(15, false)).toBe(true);
  // A new connection starts as active, so we report again long after the threshold.
  expect(getInactiveToReport(40, false)).toBe(true);
  expect(getInactiveToReport(40, true)).toBeUndefined();
  expect(getInactiveToReport(0, true)).toBe(false);
});

test("a player who presses only arrow keys stays active", () => {
  vi.useFakeTimers();
  lobbyIdleInit();
  // The browser sends no "keypress" event for a key that types nothing, such as the arrow keys that
  // step through a replay.
  for (let minute = 0; minute < 20; minute++) {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    vi.advanceTimersByTime(MINUTE_IN_MILLISECONDS);
  }
  vi.useRealTimers();
  expect(send).not.toHaveBeenCalled();
});
