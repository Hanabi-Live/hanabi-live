// Integration tests, involving loading a full game and checking state at different points.

import type { GameState } from "@hanabi-live/game";
import {
  getVariantByRecipe,
  reversibleIsCardCritical,
  START_CARD_RANK,
} from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import { beforeAll, describe, expect, test } from "vitest";
import upOrDownGame from "../../test_data/up_or_down_critical.json";
import { loadGameJson } from "../test/loadGameJson.ts";
import type { State } from "../types/State.ts";

let testState: State;

const variant = getVariantByRecipe("r-y-g-b-p-br_updown");
const redSuit = 0;

describe("UI", () => {
  describe("Up or Down test game", () => {
    beforeAll(() => {
      // Load the game and get the final state.
      testState = loadGameJson(upOrDownGame);
    });

    describe("at turn 3", () => {
      test("red S is not critical", () => {
        const turnState = getGameStateAtTurn(testState, 2);
        expect(
          reversibleIsCardCritical(
            redSuit,
            START_CARD_RANK,
            turnState.deck,
            turnState.playStackDirections,
            variant,
            testState.metadata.cardCounts,
          ),
        ).toBe(false);
      });
    });

    describe("at turn 6", () => {
      test("red 1 is not critical", () => {
        const turnState = getGameStateAtTurn(testState, 5);
        expect(
          reversibleIsCardCritical(
            redSuit,
            1,
            turnState.deck,
            turnState.playStackDirections,
            variant,
            testState.metadata.cardCounts,
          ),
        ).toBe(false);
      });
    });

    describe("at turn 22", () => {
      test("red 5 is critical", () => {
        const turnState = getGameStateAtTurn(testState, 21);
        expect(
          reversibleIsCardCritical(
            redSuit,
            5,
            turnState.deck,
            turnState.playStackDirections,
            variant,
            testState.metadata.cardCounts,
          ),
        ).toBe(true);
      });
    });
  });
});

function getGameStateAtTurn(state: State, turn: number): GameState {
  const gameState = state.replay.states[turn];
  assertDefined(gameState, `Failed to get the game state at turn: ${turn}`);

  return gameState;
}
