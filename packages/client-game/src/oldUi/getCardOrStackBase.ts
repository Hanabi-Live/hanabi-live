import type { CardOrder } from "@hanabi-live/game";
import { getStackBaseSuitIndex, isStackBase } from "../cardOrders.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import { globals } from "./UiGlobals.ts";

export function getCardOrStackBase(order: CardOrder): HanabiCard | undefined {
  if (isStackBase(order, globals.variant)) {
    const suitIndex = getStackBaseSuitIndex(order, globals.variant);
    const stackBase =
      suitIndex === undefined ? undefined : globals.stackBases[suitIndex];
    return stackBase === undefined || !stackBase.isStackBase
      ? undefined
      : stackBase;
  }

  // This is a normal card.
  const card = globals.deck[order];
  return card === undefined || card.isStackBase ? undefined : card;
}
