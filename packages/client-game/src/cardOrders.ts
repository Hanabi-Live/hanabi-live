// Each card has an order: the cards of the deck are numbered in the order that they are drawn, and
// the stack bases use the orders after the final card in the deck.

import type { CardOrder, SuitIndex, Variant } from "@hanabi-live/game";
import { getTotalCardsInDeck } from "@hanabi-live/game";

/** The number of card orders: the cards of the deck, then the stack base of each suit. */
export function getNumCardOrders(variant: Variant): number {
  return getTotalCardsInDeck(variant) + variant.suits.length;
}

/** The order of the final card in the deck, which is the card that a "deck play" plays. */
export function getLastDeckOrder(variant: Variant): CardOrder {
  return (getTotalCardsInDeck(variant) - 1) as CardOrder;
}

export function isStackBase(order: CardOrder, variant: Variant): boolean {
  return order >= getTotalCardsInDeck(variant);
}

/** The order of the stack base of a suit. */
export function getStackBase(
  variant: Variant,
  suitIndex: SuitIndex,
): CardOrder {
  return (getTotalCardsInDeck(variant) + suitIndex) as CardOrder;
}

/** The suit of a stack base, or undefined if the order is not one. */
export function getStackBaseSuitIndex(
  order: CardOrder,
  variant: Variant,
): SuitIndex | undefined {
  const suitIndex = order - getTotalCardsInDeck(variant);
  return suitIndex >= 0 && suitIndex < variant.suits.length
    ? (suitIndex as SuitIndex)
    : undefined;
}

/**
 * The order of the stack base of a suit, when it takes notes: only in "Throw It in a Hole"
 * variants, as on the classic screen.
 */
export function getNotedStackBase(
  variant: Variant,
  suitIndex: SuitIndex,
): CardOrder | undefined {
  return variant.throwItInAHole ? getStackBase(variant, suitIndex) : undefined;
}

/** Whether a card takes notes. Only the stack bases of "Throw It in a Hole" variants do. */
export function takesNote(order: CardOrder, variant: Variant): boolean {
  return !isStackBase(order, variant) || variant.throwItInAHole;
}
