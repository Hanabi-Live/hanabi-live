// The "Bottom-Deck Blind Plays" option, which both game screens show.

import type { Variant } from "@hanabi-live/game";
import { getActionState, isOurTurn } from "./isOurTurn.ts";
import type { State } from "./types/State.ts";

/**
 * Whether the rules let us play the last card of the deck instead of drawing it, on our turn. Each
 * screen adds its own conditions, such as a move that waits for the server.
 */
export function canPlayLastDeckCard(state: State, variant: Variant): boolean {
  return (
    variant.deckPlays
    && isOurTurn(state)
    && getActionState(state).cardsRemainingInTheDeck === 1
  );
}
