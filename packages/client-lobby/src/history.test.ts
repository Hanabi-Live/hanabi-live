// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest";

const { showOtherScoresFromHistory, hideOtherScores } =
  await import("./history.ts");

beforeEach(() => {
  globalThis.history.replaceState(undefined, "", "/lobby#history");
});

test("leaving the other scores goes back to the past games", () => {
  const back = vi.spyOn(globalThis.history, "back");
  showOtherScoresFromHistory("p2v0s1");

  hideOtherScores();

  expect(back).toHaveBeenCalledOnce();
  back.mockRestore();
});

test("leaving the other scores after a replay from them does not go back", () => {
  const back = vi.spyOn(globalThis.history, "back");
  showOtherScoresFromHistory("p2v0s1");
  const { hash } = globalThis.location;
  // A replay opened from the other scores adds an entry, which it leaves at the other scores.
  globalThis.history.pushState(undefined, "", "/replay/1");
  globalThis.history.replaceState(undefined, "", `/lobby${hash}`);

  hideOtherScores();

  expect(back).not.toHaveBeenCalled();
  expect(globalThis.location.hash).toBe("#history");
  back.mockRestore();
});
