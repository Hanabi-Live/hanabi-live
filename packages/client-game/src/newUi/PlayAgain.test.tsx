// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { StoreProvider } from "../test/StoreProvider.tsx";
import type { SharedReplayState } from "../types/SharedReplayState.ts";

const decline = vi.fn<(declined: boolean, onReply?: () => void) => void>();
vi.mock("../restart.ts", () => ({
  decline,
  declinedPlayers: () => [],
  canRestart: () => true,
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
const { PlayAgain } = await import("./PlayAgain.tsx");

afterEach(() => {
  cleanup();
  decline.mockClear();
});

test("Ready is disabled until the server answers", () => {
  render(
    <PlayAgain
      ourUsername="Alice"
      playerNames={["Alice", "Bob"]}
      shared={
        {
          amLeader: false,
          leader: "Bob",
          restartDeclined: [],
        } as unknown as SharedReplayState
      }
    />,
    { wrapper: StoreProvider },
  );
  const ready = screen.getByRole("button", { name: "Ready" });

  // A double-click sends one answer.
  act(() => {
    ready.click();
  });
  act(() => {
    ready.click();
  });
  expect(decline).toHaveBeenCalledTimes(1);
  expect(ready.getAttribute("aria-disabled")).toBe("true");

  act(() => {
    decline.mock.calls[0]![1]!();
  });
  expect(ready.getAttribute("aria-disabled")).toBe("false");
});
