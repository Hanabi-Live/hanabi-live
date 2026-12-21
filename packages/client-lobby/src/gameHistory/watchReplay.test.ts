// @vitest-environment jsdom

import { beforeEach, describe, expect, test, vi } from "vitest";
import { answerLastRequest, fakeConnection } from "../test/fakeConnection.ts";
import { watchReplay } from "./watchReplay.ts";

const send = vi.fn();

beforeEach(() => {
  fakeConnection(send);
  send.mockClear();
});

describe("watchReplay", () => {
  test("ignores a second click until the server answers", () => {
    // A double-click on the button of a shared replay.
    watchReplay(42, true);
    watchReplay(42, true);
    expect(send).toHaveBeenCalledTimes(1);

    answerLastRequest(send);
    watchReplay(42, false);
    expect(send).toHaveBeenCalledTimes(2);
    answerLastRequest(send);
  });
});
