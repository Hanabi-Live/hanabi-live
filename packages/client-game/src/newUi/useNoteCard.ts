import type { CardOrder, CardState } from "@hanabi-live/game";
import { useState } from "react";
import type { State } from "../types/State.ts";

/**
 * The card whose note the viewer is typing, and the function that sets it. The box closes without
 * saving when the game ends, because notes are only for games that are still going. It also closes
 * when the card moves to another place, such as from a hand to a play stack. Otherwise, a new box
 * would open at the new place without the text that the viewer typed.
 */
export function useNoteCard(
  state: State | undefined,
): readonly [
  CardOrder | undefined,
  React.Dispatch<React.SetStateAction<CardOrder | undefined>>,
] {
  const [noteCard, setNoteCard] = useState<CardOrder>();
  // A stack base is not in the deck, so it has no place, and it never moves.
  const card: CardState | undefined =
    noteCard === undefined ? undefined : state?.visibleState?.deck[noteCard];
  const place = card?.location;
  // The card and its place at the last render.
  const [last, setLast] = useState({
    noteCard,
    place,
  });
  const moved = last.noteCard === noteCard && last.place !== place;
  if (last.noteCard !== noteCard || last.place !== place) {
    setLast({
      noteCard,
      place,
    });
  }
  // After a state change during a render, React renders again before it draws the screen. Thus, the
  // box never shows at the new place.
  if (noteCard !== undefined && (moved || state?.finished === true)) {
    setNoteCard(undefined);
    return [undefined, setNoteCard];
  }
  return [noteCard, setNoteCard];
}
