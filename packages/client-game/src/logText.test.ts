import type { ActionClue, CardOrder, LogEntry } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { play } from "@hanabi-live/game/testing";
import { describe, expect, test } from "vitest";
import { getLogEntryPlayerIndex, getLogLine } from "./logText.ts";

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
      getLogLine(entry, getDefaultMetadata(2, "r-y-g-b-p_duck")).text,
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

  test("writes a score of one point in the singular", () => {
    expect(
      getLogLine(
        {
          type: "gameOver",
          turn: 9,
          endCondition: "normal",
          playerIndex: 0,
          score: 1,
          voters: [],
        },
        getDefaultMetadata(2),
      ).text,
    ).toBe("Players score 1 point.");
  });
});

describe("getLogEntryPlayerIndex", () => {
  test("gives a move to the player who made it", () => {
    expect(
      getLogEntryPlayerIndex({
        type: "play",
        turn: 1,
        action: play(1, 0, 0, 1),
        slot: 1,
        touched: true,
        perspective: "seat",
      }),
    ).toBe(1);
  });

  test("gives the end of a game to the player who caused it", () => {
    const gameOver = {
      type: "gameOver",
      turn: 9,
      playerIndex: 1,
      score: 0,
      voters: [],
    } as const;
    expect(
      getLogEntryPlayerIndex({
        ...gameOver,
        endCondition: "terminatedByPlayer",
      }),
    ).toBe(1);
    expect(
      getLogEntryPlayerIndex({
        ...gameOver,
        endCondition: "terminatedByVote",
        voters: [0],
      }),
    ).toBe(0);
  });

  test("gives a vote by several players and the team's lines to no one", () => {
    const gameOver = {
      type: "gameOver",
      turn: 9,
      playerIndex: 1,
      score: 0,
      voters: [0, 1],
    } as const;
    expect(
      getLogEntryPlayerIndex({
        ...gameOver,
        endCondition: "terminatedByVote",
      }),
    ).toBeUndefined();
    expect(
      getLogEntryPlayerIndex({
        ...gameOver,
        endCondition: "normal",
      }),
    ).toBeUndefined();
    expect(
      getLogEntryPlayerIndex({
        type: "gameDuration",
        turn: 9,
        milliseconds: 1000,
      }),
    ).toBeUndefined();
  });
});
