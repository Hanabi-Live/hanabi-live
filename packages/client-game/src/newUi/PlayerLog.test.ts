import type { CardOrder, LogEntry, Perspective } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { colorClue, discard, misplay, play } from "@hanabi-live/game/testing";
import { describe, expect, test, vi } from "vitest";
import type { ClueLogEntry } from "./ClueLog.tsx";

// The modals need a page.
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
const { getPlayerLog, getLogSegments, getPlayerActions } =
  await import("./PlayerLog.tsx");

// Alice is seat 0 and Bob is seat 1.
const METADATA = getDefaultMetadata(2);

function playEntry(
  turn: number,
  action: ReturnType<typeof play> | ReturnType<typeof misplay>,
  slot: number | undefined,
  touched: boolean,
  perspective: Perspective = "spectator",
): LogEntry {
  return {
    type: "play",
    turn,
    action,
    slot,
    touched,
    perspective,
  };
}

function discardEntry(
  turn: number,
  action: ReturnType<typeof discard>,
  slot: number | undefined,
  touched: boolean,
  critical = false,
): LogEntry {
  return {
    type: "discard",
    turn,
    action,
    slot,
    touched,
    critical,
    perspective: "spectator",
  };
}

function clueEntry(turn: number): LogEntry {
  return {
    type: "clue",
    turn,
    action: colorClue(0, 0, [5], 1),
    targetHand: [5 as CardOrder],
    perspective: "spectator",
  };
}

describe("getPlayerLog", () => {
  const log: readonly LogEntry[] = [
    {
      type: "goesFirst",
      turn: 1,
      playerIndex: 0,
    },
    playEntry(1, play(0, 0, 0, 1), 1, true),
    clueEntry(2),
    discardEntry(3, discard(1, 9, 3, 4), 5, false),
  ];

  test("lists only the actions of the player", () => {
    expect(getPlayerLog(log, 0).map((entry) => entry.turn)).toEqual([1, 2]);
    expect(getPlayerLog(log, 1).map((entry) => entry.turn)).toEqual([3]);
  });

  test("leaves out the end of a game that several players voted for", () => {
    const voteLog: readonly LogEntry[] = [
      ...log,
      {
        type: "gameOver",
        turn: 4,
        endCondition: "terminatedByVote",
        playerIndex: undefined,
        score: 0,
        voters: [0, 1],
      },
    ];
    for (const playerIndex of [0, 1] as const) {
      expect(
        getPlayerLog(voteLog, playerIndex).map((entry) => entry.turn),
      ).not.toContain(4);
    }
  });

  test("includes the entries of a hypothetical", () => {
    const hypoLog = [
      ...log,
      playEntry(5, play(0, 1, 0, 2), 1, true, "hypothetical"),
    ];
    expect(getPlayerLog(hypoLog, 0).map((entry) => entry.turn)).toEqual([
      1, 2, 5,
    ]);
  });
});

describe("getPlayerActions", () => {
  const clue = {
    segment: 1,
    turn: 2,
    giverName: "Alice",
    targetName: "Bob",
    clueName: "Red",
    marker: {
      type: "color",
      name: "Red",
      fill: "red",
    },
    touchedCards: [],
    missedCards: [],
  } as const satisfies ClueLogEntry;

  test("reads the card or the clue of each entry", () => {
    const actions = getPlayerActions(
      [
        playEntry(1, play(0, 0, 0, 1), 1, false),
        clueEntry(2),
        playEntry(3, misplay(0, 9, 3, 4), undefined, true),
        discardEntry(4, discard(0, 2, undefined, undefined), 2, true),
        discardEntry(5, discard(0, 3, 2, 5), 3, false, true),
        {
          type: "gameOver",
          turn: 6,
          endCondition: "timeout",
          playerIndex: 0,
          score: 0,
          voters: [],
        },
      ],
      METADATA,
      [clue],
    );
    expect(actions.map((entry) => entry.action)).toEqual([
      {
        type: "play",
        card: {
          suitIndex: 0,
          rank: 1,
        },
        slot: 1,
        note: "blind",
      },
      {
        type: "clue",
        clue,
      },
      {
        type: "misplay",
        card: {
          suitIndex: 3,
          rank: 4,
        },
        slot: undefined,
        note: undefined,
      },
      {
        type: "discard",
        card: undefined,
        slot: 2,
        note: "clued",
      },
      {
        type: "discard",
        card: {
          suitIndex: 2,
          rank: 5,
        },
        slot: 3,
        note: "critical",
      },
      {
        type: "other",
        text: "Ran out of time!",
      },
    ]);
  });

  test("gives each action the time of its turn, but not in a hypothetical", () => {
    const times = [4000, 0, 2500];
    const actions = getPlayerActions(
      [
        playEntry(1, play(0, 0, 0, 1), 1, true),
        clueEntry(3),
        playEntry(4, play(0, 1, 0, 2), 1, true, "hypothetical"),
      ],
      METADATA,
      [clue],
      new Map(),
      (turn) => times[turn],
    );
    expect(actions.map((entry) => entry.time)).toEqual([4000, 2500, undefined]);
  });

  test("hides the card of a failed play from a seat in Throw It in a Hole", () => {
    const actions = getPlayerActions(
      [playEntry(1, misplay(0, 0, 0, 1), 1, true, "seat")],
      getDefaultMetadata(2, "Throw It in a Hole (5 Suits)"),
      [],
    );
    expect(actions.map((entry) => entry.action)).toEqual([
      {
        type: "play",
        card: undefined,
        slot: 1,
        note: undefined,
      },
    ]);
  });
});

describe("getLogSegments", () => {
  const metadata = getDefaultMetadata(2);

  // A game that a player terminates. The last lines get segments without a new turn.
  const log: readonly LogEntry[] = [
    {
      type: "goesFirst",
      turn: 1,
      playerIndex: 0,
    },
    {
      type: "play",
      turn: 1,
      action: play(0, 0, 0, 1),
      slot: 1,
      touched: true,
      perspective: "spectator",
    },
    {
      type: "gameOver",
      turn: 2,
      endCondition: "terminatedByPlayer",
      playerIndex: 1,
      score: 1,
      voters: [],
    },
    {
      type: "playerTime",
      turn: 2,
      playerIndex: 0,
      milliseconds: 10_000,
    },
  ];
  const states = [
    { log: log.slice(0, 1) },
    { log: log.slice(0, 2) },
    { log: log.slice(0, 3) },
    { log },
  ];

  test("gives each line the first segment that has it", () => {
    const segments = getLogSegments(log, states, metadata);
    expect(log.map((entry) => segments.get(entry))).toEqual([0, 1, 2, 3]);
  });

  test("leaves out the lines of a hypothetical", () => {
    const hypoLog: readonly LogEntry[] = [
      ...log.slice(0, 2),
      {
        type: "play",
        turn: 2,
        action: play(1, 5, 0, 2),
        slot: 1,
        touched: true,
        perspective: "hypothetical",
      },
    ];
    const segments = getLogSegments(hypoLog, states, metadata);
    expect(hypoLog.map((entry) => segments.get(entry))).toEqual([
      0,
      1,
      undefined,
    ]);
  });
});
