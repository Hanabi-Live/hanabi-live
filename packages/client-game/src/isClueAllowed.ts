// Whether a player may give a clue, as both game screens check it before they send it.

import type { Clue, ClueType, GameState, Variant } from "@hanabi-live/game";
import { getVisibleClueType } from "@hanabi-live/game";

export interface ClueChoice {
  readonly clue: Clue;

  /**
   * How many cards of the hand the clue matches: the cards that it would touch if the variant were
   * not Color Blind or Number Blind (see `doesCardMatchClue`).
   */
  readonly numMatched: number;

  /** The type of the last clue (see `getLastClueType`). */
  readonly lastClueType: ClueType | undefined;
}

/**
 * The type of the last clue, or undefined before the first clue and for a clue whose type the
 * server hid. In a "Cow and Pig" variant, the players do not get the value of a clue, but they do
 * get its type.
 */
export function getLastClueType(
  clues: GameState["clues"],
): ClueType | undefined {
  const lastClue = clues.at(-1);
  return lastClue === undefined ? undefined : getVisibleClueType(lastClue);
}

/** In "Alternating Clues" variants, a clue cannot have the same type as the last clue. */
export function isClueTypeAllowed(
  clueType: ClueType,
  lastClueType: ClueType | undefined,
  variant: Variant,
): boolean {
  return !variant.alternatingClues || clueType !== lastClueType;
}

/**
 * Whether a clue may be given. Its type must follow the rule of "Alternating Clues" variants. It
 * must match a card, unless the variant has Empty Clues.
 */
export function isClueAllowed(
  { clue, numMatched, lastClueType }: ClueChoice,
  variant: Variant,
): boolean {
  return (
    isClueTypeAllowed(clue.type, lastClueType, variant)
    && (numMatched > 0 || variant.emptyClues)
  );
}
