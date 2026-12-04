import type { Variant } from "@hanabi-live/game";
import { getTotalCardsInDeck } from "@hanabi-live/game";

/** The number of card orders: the cards of the deck, then the stack base of each suit. */
export function getNumCardOrders(variant: Variant): number {
  return getTotalCardsInDeck(variant) + variant.suits.length;
}
