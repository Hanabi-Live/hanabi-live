import type { ActionClue, CardOrder, LogEntry } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { getLogLine } from "./logText.ts";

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
