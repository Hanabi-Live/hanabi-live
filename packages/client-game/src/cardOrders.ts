import type { CardOrder, Variant } from "@hanabi-live/game";
import { getTotalCardsInDeck } from "@hanabi-live/game";

/** The number of card orders: the cards of the deck, then the stack base of each suit. */
export function getNumCardOrders(variant: Variant): number {
  return getTotalCardsInDeck(variant) + variant.suits.length;
}

/** Stack bases use the orders after the final card in the deck. */
export function isStackBase(order: CardOrder, variant: Variant): boolean {
  return order >= getTotalCardsInDeck(variant);
}

/** Whether a card takes notes. Only the stack bases of "Throw It in a Hole" variants do. */
export function takesNote(order: CardOrder, variant: Variant): boolean {
  return !isStackBase(order, variant) || variant.throwItInAHole;
}
