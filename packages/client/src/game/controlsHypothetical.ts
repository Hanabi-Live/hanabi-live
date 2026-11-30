import type { CardOrder } from "@hanabi-live/game";
import { isCardClued } from "@hanabi-live/game";
import {
  getHypotheticalStartSegment,
  getLastHypotheticalPosition,
} from "./hypotheticalTimeline.ts";
import type { State } from "./types/State.ts";

/**
 * We control our own hypothetical, and the leader controls the shared one. Spectators only watch.
 */
export function controlsHypothetical(state: State): boolean {
  const { shared, ownHypothetical, hypothetical } = state.replay;
  return (
    hypothetical !== undefined
    && (ownHypothetical !== undefined || shared?.amLeader === true)
  );
}

/**
 * The number of moves of the hypothetical that we control after the place on its timeline that we
 * show (see "hypotheticalTimeline.ts"). A change at an earlier place first undoes these moves, so
 * that the hypothetical goes on from there. Undefined if we cannot change the hypothetical: we do
 * not control it, or we show a turn of the game before it started.
 */
export function getMovesAfterShownPlace(state: State): number | undefined {
  if (!controlsHypothetical(state)) {
    return undefined;
  }

  const { shared, ownHypothetical, ownTimelinePosition } = state.replay;
  const hypothetical = ownHypothetical ?? shared?.hypothetical;
  if (hypothetical === undefined) {
    return undefined;
  }

  let position: number | undefined;
  if (ownHypothetical !== undefined) {
    position = ownTimelinePosition;
  } else if (shared !== undefined) {
    position = shared.useSharedSegments
      ? shared.hypotheticalPosition
      : shared.ownHypotheticalPosition;
  }
  if (position === undefined) {
    return 0;
  }
  if (position < getHypotheticalStartSegment(hypothetical)) {
    return undefined;
  }
  return Math.max(getLastHypotheticalPosition(hypothetical) - position, 0);
}

/**
 * Whether we can change the hypothetical now: we control it, and it shows one of its moves, or the
 * place where it started. It cannot change at a turn of the game before it started.
 */
export function movesInHypothetical(state: State): boolean {
  return getMovesAfterShownPlace(state) !== undefined;
}

/** Whether we control the hypothetical and show its newest move, where we can undo it. */
export function showsNewestHypotheticalMove(state: State): boolean {
  return getMovesAfterShownPlace(state) === 0;
}

/** Whether the player who controls the hypothetical can show or hide the cards drawn in it. */
export function canToggleDrawnCards(state: State): boolean {
  return (
    movesInHypothetical(state) && getDrawnCardsLockTurn(state) === undefined
  );
}

/**
 * A shared hypothetical keeps its drawn cards shown or hidden as they are once a drawn card has
 * been played, discarded, or clued, until the leader goes back to before that move. Returns the
 * turn of that move, counted from 1 as the screen shows it, or undefined if the drawn cards are not
 * locked.
 */
export function getDrawnCardsLockTurn(state: State): number | undefined {
  const { shared, hypothetical } = state.replay;
  if (hypothetical === undefined || hypothetical !== shared?.hypothetical) {
    return undefined;
  }

  const { states, drawnCardsInHypothetical } = hypothetical;
  // Each state follows one move, and the first state is the one that the hypothetical started on.
  const lockIndex = states.findIndex((gameState) =>
    drawnCardsInHypothetical.some((order) => {
      const card = gameState.deck[order];
      if (card === undefined) {
        // The card is not drawn yet in this state.
        return false;
      }
      const cardOrder = order as CardOrder;
      const inHand = gameState.hands.some((hand) => hand.includes(cardOrder));
      return !inHand || isCardClued(card);
    }),
  );
  const moveState = states[lockIndex - 1];
  return moveState === undefined ? undefined : moveState.turn.turnNum + 1;
}
