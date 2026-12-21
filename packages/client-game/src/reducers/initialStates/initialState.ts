import type { GameMetadata } from "@hanabi-live/game";
import {
  BLANK_IDENTITY,
  getInitialGameState,
  getTotalCardsInDeck,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { newArray } from "complete-common";
import { getNumCardOrders } from "../../cardOrders.ts";
import { BLANK_NOTE } from "../../types/CardNote.ts";
import type { State } from "../../types/State.ts";

export function initialState(metadata: GameMetadata): State {
  const gameState = getInitialGameState(metadata);

  const { options } = metadata;
  const variant = getVariantByRecipe(options.variantRecipe);
  const totalCardsInDeck = getTotalCardsInDeck(variant);
  // Notes are indexed by card order. The stack bases use the orders after the deck's final card.
  const numNoteOrders = getNumCardOrders(variant);

  return {
    visibleState: undefined,
    ongoingGame: gameState,
    replay: {
      segment: undefined,
      states: [],
      actions: [],

      gameId: undefined,
      shared: undefined,
      ownHypothetical: undefined,
      ownTimelinePosition: undefined,
      ownHypotheticalLog: undefined,
      hypothetical: undefined,
    },

    playing: true,
    shadowing: false,
    finished: false,

    startedAt: undefined,
    finishedAt: undefined,

    notes: {
      ourNotes: newArray(numNoteOrders, BLANK_NOTE),
      allNotes: newArray(numNoteOrders, []),
      efficiencyModifier: 0,
    },

    metadata,
    cardIdentities: newArray(totalCardsInDeck, BLANK_IDENTITY),
    premove: undefined,
    pause: {
      pausingPlayerIndex: undefined,
      queued: false,
    },
    spectators: [],
  };
}
