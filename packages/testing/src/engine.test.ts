import { gameInitSchema } from "@hanabi-live/data";
import type {
  GameAction,
  GameMetadata,
  GameState,
  NumPlayers,
} from "@hanabi-live/game";
import {
  StackDirection,
  addVariant,
  gameEventSchema,
  gameOptionsSchema,
  gameReducer,
  getDefaultMetadata,
  getInitialGameState,
  hasReversedSuits,
  toGameAction,
} from "@hanabi-live/game";
import { test } from "bun:test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { z } from "zod";
import { ROOT } from "./mainProcessSupport.ts";

/** Plays a game of every variant and prints it as JSON. "runTests.ts" builds it. */
const GAMES = path.join(ROOT, "server/target/debug/examples/games");

/** The games take about 40 MB of JSON. */
const MAX_OUTPUT_BYTES = 128 * 1024 * 1024;

const TIMEOUT_MS = 600_000;

/** Card orders, such as the cards in a hand. */
const ordersSchema = z.array(z.number());

/** The engine's numbers after the first `numEvents` events of a game. */
const checkpointSchema = z.strictObject({
  numEvents: z.number(),
  turn: z.number(),
  currentPlayerIndex: z.number().nullable(),
  score: z.number(),
  maxScore: z.number(),
  clueTokens: z.number(),
  strikes: z.number(),
  cardsRemainingInTheDeck: z.number(),
  stackDirections: z.array(z.enum(StackDirection)),
  stackStarts: z.array(z.number().nullable()),
  endTurn: z.number().nullable(),
  hands: z.array(ordersSchema),
  playedOrders: z.array(ordersSchema),
  discardedOrders: z.array(ordersSchema),
});

const gameSchema = z.strictObject({
  variantRecipe: z.string(),
  rules: gameInitSchema.unwrap().shape.variant,
  numPlayers: z.number(),
  options: gameOptionsSchema,
  events: z.array(gameEventSchema),
  checkpoints: z.array(checkpointSchema),
});

type Checkpoint = z.infer<typeof checkpointSchema>;

/** Converts an event into the action that the game state applies. The games show every clue. */
function toVisibleGameAction(
  event: z.infer<typeof gameEventSchema>,
): GameAction {
  const action = toGameAction(event);
  if (action.type === "clue" && action.clue.type === undefined) {
    throw new Error("The engine hid a clue.");
  }
  return action;
}

/**
 * The numbers to compare. The engine tracks the direction of a stack only in variants with reversed
 * suits, so the directions are left out of the others.
 */
function comparable(
  checkpoint: Checkpoint,
  reversible: boolean,
): Partial<Checkpoint> {
  return reversible
    ? checkpoint
    : {
        ...checkpoint,
        stackDirections: [],
      };
}

/** The game library's numbers, in the shape of the engine's. */
function libraryCheckpoint(state: GameState, numEvents: number): Checkpoint {
  return {
    numEvents,
    turn: state.turn.turnNum,
    // eslint-disable-next-line unicorn/no-null -- The engine writes an absent player as JSON null.
    currentPlayerIndex: state.turn.currentPlayerIndex ?? null,
    score: state.score,
    maxScore: state.stats.maxScore,
    clueTokens: state.clueTokens,
    strikes: state.strikes.length,
    cardsRemainingInTheDeck: state.cardsRemainingInTheDeck,
    stackDirections: [...state.playStackDirections],
    // eslint-disable-next-line unicorn/no-null -- The engine writes an absent start as JSON null.
    stackStarts: state.playStackStarts.map((rank) => rank ?? null),
    // eslint-disable-next-line unicorn/no-null -- The engine writes an absent turn as JSON null.
    endTurn: state.turn.endTurnNum ?? null,
    hands: state.hands.map((hand) => [...hand]),
    playedOrders: [
      ...ordersBySuit(state, [...state.playStacks.flat(), ...state.hole]),
    ],
    discardedOrders: [...ordersBySuit(state, state.discardStacks.flat())],
  };
}

/** The given card orders, grouped by suit, from the lowest order. */
function ordersBySuit(
  state: GameState,
  orders: readonly number[],
): readonly number[][] {
  const result = state.playStacks.map((): number[] => []);
  for (const order of orders.toSorted((a, b) => a - b)) {
    const suitIndex = state.deck[order]?.suitIndex;
    if (suitIndex === undefined) {
      throw new Error(
        `The game library does not know the suit of card ${order}.`,
      );
    }
    result[suitIndex]?.push(order);
  }
  return result;
}

test(
  "the game library derives the same numbers as the server's rules from the same events",
  () => {
    const output = execFileSync(GAMES, {
      encoding: "utf8",
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    const games = z.array(gameSchema).parse(JSON.parse(output));

    for (const game of games) {
      // The game library has no catalog, so it builds each variant from the rules that the server
      // sends.
      const variant = addVariant(game.rules);
      const defaults = getDefaultMetadata(
        game.numPlayers as NumPlayers,
        game.variantRecipe,
      );
      const { numPlayers } = defaults.options;
      const metadata: GameMetadata = {
        ...defaults,
        options: {
          ...game.options,
          numPlayers,
        },
      };
      const reversible = hasReversedSuits(variant);
      let state = getInitialGameState(metadata);
      let applied = 0;
      for (const checkpoint of game.checkpoints) {
        const { numEvents } = checkpoint;
        for (const event of game.events.slice(applied, numEvents)) {
          state = gameReducer(
            state,
            toVisibleGameAction(event),
            "spectator",
            metadata,
          );
        }
        applied = numEvents;

        const library = JSON.stringify(
          comparable(libraryCheckpoint(state, numEvents), reversible),
        );
        const engine = JSON.stringify(comparable(checkpoint, reversible));
        if (library !== engine) {
          throw new Error(
            `The game library and the engine disagree in "${game.variantRecipe}" (${game.numPlayers} players, ${JSON.stringify(game.options)}) after ${numEvents} events.\nLibrary: ${library}\nEngine:  ${engine}`,
          );
        }
      }
    }
  },
  TIMEOUT_MS,
);
