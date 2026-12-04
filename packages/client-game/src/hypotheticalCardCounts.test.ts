import type { CardIdentity, CardOrder } from "@hanabi-live/game";
import {
  CardStatus,
  gameReducer,
  getDefaultMetadata,
  getInitialGameState,
} from "@hanabi-live/game";
import { draw } from "@hanabi-live/game/testing";
import { describe, expect, test } from "vitest";
import {
  hypotheticalStateReducer,
  initializeHypotheticalState,
} from "./hypotheticalState.ts";

const RED_4 = {
  suitIndex: 0,
  rank: 4,
} as const;
const RED_5 = {
  suitIndex: 0,
  rank: 5,
} as const;
const YELLOW_1 = {
  suitIndex: 1,
  rank: 1,
} as const;

const metadata = getDefaultMetadata(2);

// Alice holds the red 5 and a red 4. The other cards are yellow 1's, so the deck does not match the
// variant, but it does not have to: only the morphed cards count.
const cardIdentities: CardIdentity[] = [RED_5, RED_4];
while (cardIdentities.length < 50) {
  cardIdentities.push(YELLOW_1);
}

let startingState = getInitialGameState(metadata);
for (let order = 0; order < 10; order++) {
  const identity = cardIdentities[order] ?? YELLOW_1;
  startingState = gameReducer(
    startingState,
    draw(order < 5 ? 0 : 1, order, identity.suitIndex, identity.rank),
    "hypothetical",
    metadata,
  );
}

function morph(order: number, identity: CardIdentity) {
  const initial = initializeHypotheticalState(
    startingState,
    false,
    [],
    metadata,
    cardIdentities,
  );
  return hypotheticalStateReducer(
    initial,
    {
      type: "morph",
      order: order as CardOrder,
      identity,
    },
    metadata,
  );
}

describe("a morph changes the cards of the hypothetical's deck", () => {
  test("a second red 5 makes the red 5 not critical", () => {
    expect(startingState.cardStatus[0][5]).toBe(CardStatus.Critical);

    const state = morph(1, RED_5);

    expect(state.ongoing.cardStatus[0][5]).toBe(CardStatus.NeedsToBePlayed);
  });

  test("a red 5 shown as a red 4 lowers the max score", () => {
    const state = morph(0, RED_4);

    expect(state.ongoing.stats.maxScore).toBe(startingState.stats.maxScore - 1);
    expect(state.ongoing.cardStatus[0][4]).toBe(CardStatus.NeedsToBePlayed);
  });

  test("an unmorph restores the counts", () => {
    const morphed = morph(0, RED_4);

    const state = hypotheticalStateReducer(
      morphed,
      {
        type: "unmorph",
        order: 0 as CardOrder,
      },
      metadata,
    );

    expect(state.ongoing.stats.maxScore).toBe(startingState.stats.maxScore);
    expect(state.ongoing.cardStatus[0][5]).toBe(CardStatus.Critical);
  });
});
