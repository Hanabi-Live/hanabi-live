// The rules of whose turn it is and of which state a move changes, which both game screens use.

import type { CardState, GameState } from "@hanabi-live/game";
import { movesInHypothetical } from "./controlsHypothetical.ts";
import { isOurSeat } from "./ourSeat.ts";
import type { State } from "./types/State.ts";

/** The state that the player's moves change: the hypothetical's, or else the game's. */
export function getActionState(state: State): GameState {
  return state.replay.hypothetical?.ongoing ?? state.ongoingGame;
}

/**
 * Used to determine if it is our turn in the present. (For example, it can be our turn in the
 * present while we are looking through past actions in an in-game replay.)
 */
export function isOurTurn(state: State): boolean {
  // In a hypothetical, it is always the turn of whoever controls the hypothetical.
  return state.replay.hypothetical === undefined
    ? isOurTurnInOngoingGame(state)
    : movesInHypothetical(state);
}

/**
 * Whether it is our turn in the real game. A hypothetical does not change this, so that a player
 * who explores one during a game gets no notification and sends no premove on another player's
 * turn.
 */
export function isOurTurnInOngoingGame(state: State): boolean {
  return (
    state.playing
    && isOurSeat(state.ongoingGame.turn.currentPlayerIndex, state.metadata)
  );
}

/**
 * Whether we can move the cards of our own hand in the real game. (In a hypothetical, each screen
 * has its own rule.)
 */
export function canMoveOwnCards(
  state: State,
  settings: { readonly preplay: boolean; readonly speedrunFeatures: boolean },
): boolean {
  const ourTurn = isOurSeat(
    state.ongoingGame.turn.currentPlayerIndex,
    state.metadata,
  );

  return (
    // The speedrun controls use clicks instead of dragging.
    !settings.speedrunFeatures
    // Spectators and replays cannot move cards.
    && state.playing
    // Our cards can only move on our turn, unless pre-playing is enabled.
    && (ourTurn || settings.preplay)
    // A queued move must be canceled before another card moves.
    && state.premove === undefined
  );
}

/**
 * Whether a card on the screen has left its hand in the game now. The in-game replay shows the
 * hands of an old turn. A player can make a move from there, but only with a card that is still in
 * the same hand.
 */
export function hasLeftItsHand(state: State, card: CardState): boolean {
  return (
    state.replay.segment !== undefined
    && state.replay.hypothetical === undefined
    && state.ongoingGame.deck[card.order]?.location !== card.location
  );
}
