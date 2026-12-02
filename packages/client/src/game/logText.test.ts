import type { ActionClue, CardOrder, LogEntry } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import {
  getLogLine,
  millisecondsToClockString,
  secondsToClockString,
} from "./logText.ts";

describe("secondsToClockString", () => {
  test("omits hours under an hour", () => {
    expect(secondsToClockString(0)).toBe("0:00");
    expect(secondsToClockString(90)).toBe("1:30");
    expect(secondsToClockString(3599)).toBe("59:59");
  });

  test("shows hours without wrapping at a day", () => {
    expect(secondsToClockString(3600)).toBe("1:00:00");
    expect(secondsToClockString(9000)).toBe("2:30:00");
    expect(secondsToClockString(7 * 24 * 3600 + 65)).toBe("168:01:05");
  });
});

describe("millisecondsToClockString", () => {
  test("rounds up and shows a negative duration as 0", () => {
    expect(millisecondsToClockString(61_001)).toBe("1:02");
    expect(millisecondsToClockString(-61_001)).toBe("0:00");
    expect(millisecondsToClockString(7_200_000)).toBe("2:00:00");
  });
});

describe("getLogLine", () => {
  test("writes a hidden Duck clue as a quack", () => {
    const action: ActionClue = {
      type: "clue",
      clue: {
        type: undefined,
        value: undefined,
        visibleType: undefined,
      },
      playerIndex: 0,
      receiverIndex: 1,
      orders: [0 as CardOrder],
      ignoreNegative: false,
    };
    const entry: LogEntry = {
      type: "clue",
      turn: 1,
      action,
      targetHand: [0 as CardOrder, 1 as CardOrder],
      perspective: "seat",
    };
    expect(
      getLogLine(entry, getDefaultMetadata(2, "Duck (5 Suits)")).text,
    ).toContain("quacks");
  });

  test("writes the times at the end of the game", () => {
    const metadata = getDefaultMetadata(2);
    expect(
      getLogLine(
        {
          type: "playerTime",
          turn: 3,
          playerIndex: 1,
          milliseconds: 65_000,
        },
        metadata,
      ).text,
    ).toBe("Bob took: 1:05");
    expect(
      getLogLine(
        {
          type: "gameDuration",
          turn: 3,
          milliseconds: 65_000,
        },
        metadata,
      ).text,
    ).toBe("The total game duration was: 1:05");
  });
});
