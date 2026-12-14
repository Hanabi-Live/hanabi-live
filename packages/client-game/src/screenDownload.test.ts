// @vitest-environment jsdom

// When a game screen's code cannot download, such as on a bad connection, and a reload already did
// not help, the player sees a message that asks them to reload. It is not a bug, so it is not
// reported to the developers.

import { beforeEach, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/outdatedClient.ts", () => ({
  reloadOutdatedClient: () => false,
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showError: vi.fn() }));
const { handleScreenDownloadError } = await import("./screenDownload.ts");
const modals = await import("@hanabi-live/client-core/modals.ts");

beforeEach(() => {
  vi.mocked(modals.showError).mockClear();
});

test("a failed download asks the player to reload", () => {
  // Safari's message. Every browser rejects the import with a `TypeError`.
  const error = new TypeError("Importing a module script failed.");

  expect(handleScreenDownloadError(error)).toBe(true);
  expect(modals.showError).toHaveBeenCalledOnce();
});

test("a bug in the screen's code is left for the caller to report", () => {
  expect(
    handleScreenDownloadError(new RangeError("Invalid array length")),
  ).toBe(false);
  expect(modals.showError).not.toHaveBeenCalled();
});
