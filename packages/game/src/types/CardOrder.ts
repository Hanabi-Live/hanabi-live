import type { z } from "zod";
import type { cardOrderSchema } from "../generated/protocol.ts";

/**
 * A number representing the order of the card in the initial deck. The stack bases come after the
 * cards, one for each suit, so the highest order is `MAX_DECK_SIZE + MAX_SUITS - 1`.
 *
 * The card order is used as an identifier. (Even though the card can be removed from the deck and
 * dealt to the players, it still retains its card order.)
 *
 * This type it is branded for extra type safety.
 */
// Adding `& number` makes the type opaque, which makes for cleaner mouseover tooltips.
export type CardOrder = z.infer<typeof cardOrderSchema> & number;
