import type { AuthorNote } from "./AuthorNote.ts";
import type { CardNote } from "./CardNote.ts";

export interface NotesState {
  /** A sparse array indexed by card order. */
  readonly ourNotes: readonly CardNote[];

  /** A sparse array indexed by card order. */
  readonly allNotes: ReadonlyArray<readonly AuthorNote[]>;

  readonly efficiencyModifier: number;
}
