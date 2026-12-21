import type { SuitRankTuple } from "@hanabi-live/game";

export interface CardNote {
  /** The possible card identities included in the note (or an empty array if there are none). */
  readonly possibilities: readonly SuitRankTuple[];

  readonly knownTrash: boolean;
  readonly needsFix: boolean;
  readonly questionMark: boolean;
  readonly exclamationMark: boolean;
  readonly spook: boolean;
  readonly chopMoved: boolean;
  readonly finessed: boolean;
  readonly discardPermission: boolean;
  readonly blank: boolean;
  readonly unclued: boolean;
  readonly clued: boolean;
  readonly text: string;
}

/** The note on a card that has none. */
export const BLANK_NOTE = {
  possibilities: [],
  knownTrash: false,
  needsFix: false,
  questionMark: false,
  exclamationMark: false,
  spook: false,
  chopMoved: false,
  finessed: false,
  discardPermission: false,
  blank: false,
  unclued: false,
  clued: false,
  text: "",
} as const satisfies CardNote;
