import type { CardOrder, Variant } from "@hanabi-live/game";
import { isChopMovedByTurn } from "./reducers/notesReducer.ts";
import type { State } from "./types/State.ts";

/**
 * Whether a clue on a turn, counted from 1, marks a card as chop moved: a gray ring on its token in
 * the New UI, and a gray arrow on the classic screen. It needs the H-Group conventions setting and
 * the viewer's note on the card. A game that ended shows none, since its replay loads no notes into
 * `ourNotes`. Only the sections of the note up to the turn count.
 */
export function isClueChopMoved(
  state: Pick<State, "finished" | "notes">,
  hGroupConventions: boolean,
  variant: Variant,
  order: CardOrder,
  turn: number,
): boolean {
  const note = state.notes.ourNotes[order];
  return (
    hGroupConventions
    && !state.finished
    && note !== undefined
    && isChopMovedByTurn(variant, note.text, turn)
  );
}
