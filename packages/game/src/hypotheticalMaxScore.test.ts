import { expect, test } from "bun:test";
import { assertDefined } from "complete-common";
import { getVariant } from "./gameData.ts";
import type { HypotheticalCardView } from "./hypotheticalPlanning.ts";
import { planHypotheticalAction } from "./hypotheticalPlanning.ts";
import type { HypotheticalState } from "./hypotheticalState.ts";
import {
  hypotheticalStateReducer,
  initializeHypotheticalState,
} from "./hypotheticalState.ts";
import type { CardIdentity } from "./interfaces/CardIdentity.ts";
import type { CardNote } from "./interfaces/CardNote.ts";
import type { CardState } from "./interfaces/CardState.ts";
import { getDefaultMetadata } from "./metadata.ts";
import { gameReducer } from "./reducers/gameReducer.ts";
import { getInitialGameState } from "./reducers/initialStates/initialGameState.ts";
import { discard, draw, play } from "./testActions.ts";
import type { CardOrder } from "./types/CardOrder.ts";

const NOTE = {
  possibilities: [],
  knownTrash: false,
  needsFix: false,
  questionMark: false,
  exclamationMark: false,
  spook: false,
  chopMoved: false,
  finessed: false,
  discardPermission: false,
  blank: false,
  unclued: false,
  clued: false,
  text: "",
} as const satisfies CardNote;

/** The card that each hypothetical shows as another card. */
const MORPHED_ORDER = 5;

/** The state of the morphed card in a hypothetical. */
function morphedCardState(hypothetical: HypotheticalState): CardState {
  const state = hypothetical.ongoing.deck[MORPHED_ORDER];
  assertDefined(state, "The morphed card is not in the deck.");
  return state;
}

test("discarding a card shown as an identity whose copies are all gone does not raise the max score", () => {
  const metadata = getDefaultMetadata(2);
  const variant = getVariant("No Variant");

  // Card 0 is the red 5. Every other card is a red 1 or a yellow 1.
  const cardIdentities: CardIdentity[] = [];
  for (let order = 0; order < 50; order++) {
    cardIdentities.push(
      order === 0
        ? {
            suitIndex: 0,
            rank: 5,
          }
        : {
            suitIndex: order % 2 === 0 ? 0 : 1,
            rank: 1,
          },
    );
  }

  let game = getInitialGameState(metadata);
  for (const [order, { suitIndex, rank }] of cardIdentities
    .slice(0, 10)
    .entries()) {
    game = gameReducer(
      game,
      draw(order < 5 ? 0 : 1, order, suitIndex, rank),
      "spectator",
      metadata,
    );
  }

  // In the game, the first player discards the red 5. The red stack can no longer be completed.
  game = gameReducer(game, discard(0, 0, 0, 5), "spectator", metadata);
  game = gameReducer(game, draw(0, 10, 0, 1), "spectator", metadata);
  expect(game.stats.maxScore).toBe(24);
  expect(game.turn.currentPlayerIndex).toBe(1);

  // In a hypothetical, the leader shows card 5 as the red 5, and the second player discards it.
  let hypothetical: HypotheticalState = initializeHypotheticalState(
    game,
    true,
    [
      {
        type: "morph",
        order: 5 as CardOrder,
        identity: {
          suitIndex: 0,
          rank: 5,
        },
      },
    ],
    metadata,
  );
  const cardViews: HypotheticalCardView[] = [
    {
      state: morphedCardState(hypothetical),
      isStackBase: false,
      visibleSuitIndex: 0,
      visibleRank: 5,
    },
  ];
  const actions = planHypotheticalAction(
    {
      type: "discard",
      order: 5 as CardOrder,
    },
    {
      gameState: hypothetical.ongoing,
      metadata,
      variant,
      cardIdentities,
      morphedIdentities: hypothetical.morphedIdentities,
      showDrawnCards: true,
      startingPlayerIndex: hypothetical.startingPlayerIndex,
      notes: cardIdentities.map(() => NOTE),
      playing: false,
      cardViews,
    },
  );
  expect(actions).toBeDefined();
  if (actions !== undefined) {
    for (const action of actions) {
      hypothetical = hypotheticalStateReducer(hypothetical, action, metadata);
    }
  }

  // A discard can never raise the max score. The red 5 is still gone.
  expect(hypothetical.ongoing.stats.maxScorePerStack[0]).toBe(4);
  expect(hypothetical.ongoing.stats.maxScore).toBe(24);
});

test("a failed play of a card shown as a played card does not kill the stack", () => {
  const variant = getVariant("Black (5 Suits)");
  const metadata = getDefaultMetadata(2, variant.name);
  const black = 4;

  // Card 0 is the black 1, which has one copy. Every other card is a red 2 or a yellow 2.
  const cardIdentities: CardIdentity[] = [];
  for (let order = 0; order < 45; order++) {
    cardIdentities.push(
      order === 0
        ? {
            suitIndex: black,
            rank: 1,
          }
        : {
            suitIndex: order % 2 === 0 ? 0 : 1,
            rank: 2,
          },
    );
  }

  let game = getInitialGameState(metadata);
  for (const [order, { suitIndex, rank }] of cardIdentities
    .slice(0, 10)
    .entries()) {
    game = gameReducer(
      game,
      draw(order < 5 ? 0 : 1, order, suitIndex, rank),
      "spectator",
      metadata,
    );
  }

  // In the game, the first player plays the black 1.
  game = gameReducer(game, play(0, 0, black, 1), "spectator", metadata);
  game = gameReducer(game, draw(0, 10, 0, 2), "spectator", metadata);
  expect(game.score).toBe(1);
  expect(game.stats.maxScore).toBe(25);

  // In a hypothetical, the leader shows card 5 as the black 1, and the second player plays it.
  let hypothetical: HypotheticalState = initializeHypotheticalState(
    game,
    true,
    [
      {
        type: "morph",
        order: 5 as CardOrder,
        identity: {
          suitIndex: black,
          rank: 1,
        },
      },
    ],
    metadata,
  );
  const actions = planHypotheticalAction(
    {
      type: "play",
      order: 5 as CardOrder,
    },
    {
      gameState: hypothetical.ongoing,
      metadata,
      variant,
      cardIdentities,
      morphedIdentities: hypothetical.morphedIdentities,
      showDrawnCards: true,
      startingPlayerIndex: hypothetical.startingPlayerIndex,
      notes: cardIdentities.map(() => NOTE),
      playing: false,
      cardViews: [
        {
          state: morphedCardState(hypothetical),
          isStackBase: false,
          visibleSuitIndex: black,
          visibleRank: 1,
        },
      ],
    },
  );
  expect(actions?.[0]?.type).toBe("misplay");
  if (actions !== undefined) {
    for (const action of actions) {
      hypothetical = hypotheticalStateReducer(hypothetical, action, metadata);
    }
  }

  // The black 1 is on its stack, so the black stack can still be completed.
  expect(hypothetical.ongoing.stats.maxScorePerStack[black]).toBe(5);
  expect(hypothetical.ongoing.stats.maxScore).toBe(25);
});
