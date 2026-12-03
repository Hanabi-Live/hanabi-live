// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, expect, test, vi } from "vitest";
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
    <Provider store={store}>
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
      />
    </Provider>,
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
