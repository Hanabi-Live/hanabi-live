import type { SuitIndex, Variant } from "@hanabi-live/game";

/**
 * The order in which the game screen shows the suits of a variant, by recipe, when it is not the
 * order of the variant. In Dual-Color, each suit then sits between the two clue colors that touch
 * it (Red, Yellow, Green, Blue, Purple), as the suits did before the canonical recipes. The suits
 * keep their indices, so this changes only where they are drawn.
 */
const SUIT_DISPLAY_ORDERS: ReadonlyMap<string, readonly number[]> = new Map([
  // Peach, Lime, Cyan, Indigo, Cardinal.
  ["peach-cardinal-lime-cyan-indigo", [0, 2, 3, 4, 1]],
]);

/** The suit indexes of a variant, in the order in which the game screen shows the suits. */
export function getSuitDisplayOrder(variant: Variant): readonly SuitIndex[] {
  const order =
    SUIT_DISPLAY_ORDERS.get(variant.recipe)
    ?? variant.suits.map((_suit, i) => i);
  return order as readonly SuitIndex[];
}

/** Sorts items in the order in which the game screen shows their suits. */
export function sortBySuitDisplayOrder<T>(
  variant: Variant,
  items: readonly T[],
  getSuitIndex: (item: T) => number,
): readonly T[] {
  const order = SUIT_DISPLAY_ORDERS.get(variant.recipe);
  return order === undefined
    ? items
    : items.toSorted(
        (a, b) =>
          order.indexOf(getSuitIndex(a)) - order.indexOf(getSuitIndex(b)),
      );
}
