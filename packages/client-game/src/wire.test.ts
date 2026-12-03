import {
  replaySoundEffectSchema,
  SERVER_EVENT_SCHEMAS,
} from "@hanabi-live/data";
import { MAX_DECK_SIZE, MAX_SUITS, toGameAction } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { toCardIdentity, toSoundType } from "./wire.ts";

/** Validates a game event as the connection does. */
function event(data: unknown) {
  const [parsed] = SERVER_EVENT_SCHEMAS.gameEvent.parse({
    tableId: 1,
    events: [data],
  }).events;
  if (parsed === undefined) {
    throw new Error("The message has no event.");
  }
  return parsed;
}

describe("server game events", () => {
  test("the final turn and an unattributed game over have no seat", () => {
    expect(
      toGameAction({
        type: "turn",
        turn: 30,
      }),
    ).toEqual({
      type: "turn",
      turn: 30,
    });
    expect(
      toGameAction({
        type: "gameOver",
        endCondition: "normal",
        voters: [],
      }),
    ).toEqual({
      type: "gameOver",
      endCondition: "normal",
      voters: [],
    });
  });

  test("hidden clues stay hidden", () => {
    const action = toGameAction(
      event({
        type: "clue",
        playerIndex: 0,
        receiverIndex: 1,
        orders: [3, 4],
      }),
    );
    if (action.type !== "clue") {
      throw new Error("Expected a clue action");
    }
    expect(action.clue).toEqual({
      type: undefined,
      value: undefined,
      visibleType: undefined,
    });
    expect(action.orders.map(Number)).toEqual([3, 4]);
  });

  test("a clue keeps only its type when the server hides its value", () => {
    const action = toGameAction(
      event({
        type: "clue",
        clue: {
          type: "rank",
        },
        playerIndex: 0,
        receiverIndex: 1,
        orders: [3],
      }),
    );
    if (action.type !== "clue") {
      throw new Error("Expected a clue action");
    }
    expect(action.clue).toEqual({
      type: undefined,
      value: undefined,
      visibleType: "rank",
    });
  });

  test("values outside the game's types are rejected", () => {
    expect(() =>
      SERVER_EVENT_SCHEMAS.pause.parse({
        tableId: 1,
        active: true,
        playerIndex: 6,
      }),
    ).toThrow();
    expect(() =>
      event({
        type: "clue",
        clue: {
          type: 1,
          value: 6,
        },
        playerIndex: 0,
        receiverIndex: 1,
        orders: [3],
        turn: 2,
      }),
    ).toThrow();
    expect(() =>
      event({
        type: "draw",
        playerIndex: 0,
        // The orders after the cards of the largest deck are its stack bases, one for each suit.
        order: MAX_DECK_SIZE + MAX_SUITS,
        identity: {
          suitIndex: 0,
          rank: 1,
        },
      }),
    ).toThrow();
    expect(() =>
      event({
        type: "draw",
        playerIndex: 0,
        order: 0,
        identity: {
          suitIndex: MAX_SUITS,
          rank: 1,
        },
      }),
    ).toThrow();
    expect(() =>
      event({
        type: "draw",
        playerIndex: 0,
        order: 0,
        identity: {
          suitIndex: 0,
          rank: 6,
        },
      }),
    ).toThrow();
  });
});

describe("card identities", () => {
  test("every identity names a suit and a rank", () => {
    const learned = event({
      type: "draw",
      playerIndex: 0,
      order: 0,
      identity: {
        suitIndex: 2,
        rank: 7,
      },
    });
    expect(learned.type === "draw" && learned.identity).toBeTruthy();
    if (learned.type === "draw" && learned.identity !== undefined) {
      expect(toCardIdentity(learned.identity)).toEqual({
        suitIndex: 2,
        rank: 7,
      });
    }
    expect(() =>
      event({
        type: "draw",
        playerIndex: 0,
        order: 0,
        identity: {
          rank: 7,
        },
      }),
    ).toThrow();
  });
});

describe("sounds", () => {
  test("every sound a leader can send can be played", () => {
    for (const sound of replaySoundEffectSchema.options) {
      expect(toSoundType(sound)).toBe(sound);
    }
  });
});
