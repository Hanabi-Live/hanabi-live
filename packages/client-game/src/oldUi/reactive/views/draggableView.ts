import { store } from "@hanabi-live/client-core/store.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { movesInHypothetical } from "../../../controlsHypothetical.ts";
import { canMoveOwnCards } from "../../../isOurTurn.ts";
import type { State } from "../../../types/State.ts";
import { globals } from "../../UiGlobals.ts";

/** Returns the index of the player whose cards can be dragged, or undefined if no cards can be. */
export function draggablePlayerIndex(state: State): PlayerIndex | undefined {
  // In a hypothetical, whoever controls it drags the cards of whoever's turn it is.
  if (state.replay.hypothetical !== undefined) {
    return movesInHypothetical(state)
      ? (state.visibleState?.turn.currentPlayerIndex ?? undefined)
      : undefined;
  }

  return canMoveOwnCards(state, store.getState().session.settings)
    ? state.metadata.ourPlayerIndex
    : undefined;
}

export function onDraggablePlayerIndexChanged(): void {
  for (const hand of globals.elements.playerHands) {
    hand.checkSetDraggableAll();
  }
}
