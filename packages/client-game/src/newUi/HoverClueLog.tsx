// The clue log, and the card that the mouse is over, which it highlights.

import type { CardOrder, CardState } from "@hanabi-live/game";
import { useSyncExternalStore } from "react";
import { ClueLog } from "./ClueLog.tsx";
import {
  DISCARD_PLACE_PREFIX,
  HAND_PLACE_PREFIX,
  STACK_PLACE_PREFIX,
} from "./cardMotion.ts";
import type { HoveredCard } from "./useCardInput.ts";

/**
 * The card that the mouse is over. It is outside of React's state, so that a hover draws only the
 * clue log again, not the whole screen.
 */
interface HoverStore {
  readonly get: () => HoveredCard | undefined;
  readonly set: (card: HoveredCard | undefined) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createHoverStore(): HoverStore {
  let hovered: HoveredCard | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => hovered,
    set: (card) => {
      hovered = card;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The hovered card, if it is still where the mouse went over it: in a hand, on top of a play stack,
 * or in the discard pile. A card that leaves its place, such as one just played, no longer counts.
 */
function getHoveredCardInPlace(
  hoveredCard: HoveredCard | undefined,
  deck: readonly CardState[],
): CardOrder | undefined {
  if (hoveredCard === undefined) {
    return undefined;
  }
  const { order, place = "" } = hoveredCard;
  const location = deck[order]?.location;
  if (place.startsWith(HAND_PLACE_PREFIX)) {
    return typeof location === "number" ? order : undefined;
  }
  if (place.startsWith(STACK_PLACE_PREFIX)) {
    return location === "playStack" ? order : undefined;
  }
  if (place.startsWith(DISCARD_PLACE_PREFIX)) {
    return location === "discard" ? order : undefined;
  }
  return undefined;
}

/** The clue log, with the card that the mouse is over. */
export function HoverClueLog({
  hoverStore,
  deck,
  ...props
}: Omit<React.ComponentProps<typeof ClueLog>, "hoveredCard"> & {
  readonly hoverStore: HoverStore;
  readonly deck: readonly CardState[];
}): React.JSX.Element {
  const hoveredCard = useSyncExternalStore(
    hoverStore.subscribe,
    hoverStore.get,
  );
  return (
    <ClueLog
      {...props}
      // No card counts while the player holds a card: the held card is under the pointer, not the
      // card below it.
      hoveredCard={
        props.dragging ? undefined : getHoveredCardInPlace(hoveredCard, deck)
      }
    />
  );
}
