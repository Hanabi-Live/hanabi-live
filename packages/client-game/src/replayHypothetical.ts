// A replay link or a pasted game can end with the moves of a hypothetical (`hypotheticalStart` of
// the replay format). The server's replay has only the moves before it. Once the replay loads, we
// start a hypothetical at its end, as the player whose turn it is would start one by hand, and make
// the other moves in it.

import type { ReplayHypotheticalMove } from "@hanabi-live/client-core/replayHypothetical.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { currentState } from "./gameSession.ts";
import { gameUpdated } from "./gameSlice.ts";
import { isAfterGameEnd, shareOwnHypothetical } from "./hypothetical.ts";
import type { HypotheticalCardView } from "./hypotheticalPlanning.ts";
import type {
  ActionIncludingHypothetical,
  HypotheticalState,
} from "./hypotheticalState.ts";
import {
  hypotheticalStateReducer,
  initializeHypotheticalState,
} from "./hypotheticalState.ts";
import { planClientHypotheticalAction } from "./planClientHypotheticalAction.ts";
import * as replay from "./replay.ts";
import type { State } from "./types/State.ts";

/**
 * The actions of a hypothetical that starts at a state of the replay and makes the moves. Like a
 * hypothetical that a player starts, it hides the cards that are drawn in it. The moves still act
 * on the cards themselves: a clue touches the hidden cards of its color or rank. A hidden card
 * shows when it is played or discarded, as it would in a game. The moves stop before the first move
 * that the hypothetical cannot make, such as the end of the game.
 */
export function planReplayHypothetical(
  state: Pick<State, "metadata" | "cardIdentities" | "notes">,
  start: HypotheticalState["ongoing"],
  moves: readonly ReplayHypotheticalMove[],
): readonly ActionIncludingHypothetical[] {
  const { metadata, cardIdentities } = state;
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  let hypothetical = initializeHypotheticalState(
    start,
    false,
    [],
    metadata,
    cardIdentities,
  );
  const actions: ActionIncludingHypothetical[] = [];
  for (const move of moves) {
    if (move.type === "gameOver") {
      break;
    }

    const gameState = hypothetical.ongoing;
    const orders: readonly CardOrder[] =
      move.type === "clue"
        ? (gameState.hands[move.receiverIndex] ?? [])
        : [move.order];
    const cardViews: HypotheticalCardView[] = [];
    for (const order of orders) {
      const cardState = gameState.deck[order];
      const identity = cardIdentities[order];
      if (cardState !== undefined && identity !== undefined) {
        cardViews.push({
          state: cardState,
          isStackBase: false,
          visibleSuitIndex: identity.suitIndex,
          visibleRank: identity.rank,
        });
      }
    }

    // The cards themselves decide what the moves do, not the hidden cards that the screen shows.
    const moveActions = planClientHypotheticalAction(move, {
      gameState,
      metadata,
      variant,
      cardIdentities,
      morphedIdentities: [],
      showDrawnCards: hypothetical.showDrawnCards,
      startingPlayerIndex: hypothetical.startingPlayerIndex,
      notes: state.notes.ourNotes,
      playing: false,
      cardViews,
    });
    if (moveActions === undefined) {
      break;
    }

    const shown: ActionIncludingHypothetical[] =
      move.type === "clue"
      || hypothetical.morphedIdentities[move.order] === undefined
        ? []
        : [
            {
              type: "unmorph",
              order: move.order,
            },
          ];
    const before = hypothetical.states.length;
    let next = hypothetical;
    for (const action of [...shown, ...moveActions]) {
      next = hypotheticalStateReducer(next, action, metadata);
    }
    if (next.states.length === before) {
      break;
    }
    hypothetical = next;
    actions.push(...shown, ...moveActions);
  }

  return actions;
}

/**
 * Starts the hypothetical of a replay link at the end of the replay, which is where the server's
 * replay stops. In the New UI, the screen shows the place on the hypothetical's timeline of the
 * turn in the link, or else the hypothetical's start, so that the moves can be stepped through. The
 * classic screen cannot step through the moves of a hypothetical, so it shows the newest move.
 * Returns false if the replay cannot start the hypothetical.
 */
export function startReplayHypothetical(
  moves: readonly ReplayHypotheticalMove[],
  turn: number | undefined,
): boolean {
  const state = currentState();
  const { shared } = state.replay;
  if (
    state.replay.hypothetical !== undefined
    || (shared !== undefined && !shared.amLeader)
  ) {
    return false;
  }

  const segment = replay.getLastSegment(state);
  replay.enter(segment);
  replay.goToSegment(segment, true);
  const shownState = currentState();
  const start = shownState.replay.states[segment];
  if (
    start === undefined
    || shownState.replay.segment !== segment
    || isAfterGameEnd(shownState)
  ) {
    return false;
  }

  store.dispatch(
    gameUpdated({
      type: "hypotheticalStart",
      shared: false,
      showDrawnCards: false,
      actions: planReplayHypothetical(shownState, start, moves),
    }),
  );

  // A leader's hypothetical is the shared one.
  if (shared !== undefined) {
    shareOwnHypothetical();
    return true;
  }

  if (store.getState().newUi.shown) {
    store.dispatch(
      gameUpdated({
        type: "replayOwnHypotheticalPosition",
        position: turn === undefined ? segment : turn - 1,
      }),
    );
  }
  return true;
}
