// A right-click on a card edits its note. With keys held down, it writes a common note at once, on
// both game screens.

import type { Variant } from "@hanabi-live/game";
import {
  BRACKETED_PATTERN,
  noteEqual,
  noteHasMeaning,
  parseNote,
} from "./noteParse.ts";
import {
  changeTurnSection,
  NOTE_SEPARATOR,
  parseNoteSections,
  sortSections,
  TURN_PATTERN,
} from "./noteSections.ts";

/** What a right-click on a card does to its note. */
export type RightClickNoteAction =
  /** Adds a word to the last part of the note, such as "f" for "finessed". */
  | { readonly type: "append"; readonly text: string }
  /** Writes the note that the player saved last. */
  | { readonly type: "repeatLast" }
  /**
   * The New UI opens the note box on the current turn of the game, rather than on the turn that
   * shows, such as in an in-game replay. The classic screen puts the turn that shows in front of
   * the last part of the note.
   */
  | { readonly type: "currentTurn" }
  /** Opens the note to type in it. */
  | { readonly type: "edit" };

export interface ModifierKeys {
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Returns what a right-click does with the keys that are held down. With the speedrun controls, a
 * plain right-click does something else, so Ctrl + right-click edits the note instead.
 */
export function getRightClickNoteAction(
  { ctrlKey, shiftKey, altKey, metaKey }: ModifierKeys,
  isSpeedrun: boolean,
): RightClickNoteAction | undefined {
  if (metaKey) {
    return undefined;
  }

  // "kt" is short for "known trash".
  if (ctrlKey && shiftKey && altKey) {
    return {
      type: "append",
      text: "kt",
    };
  }
  if (ctrlKey && shiftKey) {
    return { type: "repeatLast" };
  }
  if (ctrlKey && altKey) {
    return { type: "currentTurn" };
  }
  // "ptd" is short for "permission to discard".
  if (shiftKey && altKey) {
    return {
      type: "append",
      text: "ptd",
    };
  }
  // "f" is short for "finessed".
  if (shiftKey) {
    return {
      type: "append",
      text: "f",
    };
  }
  // "cm" is short for "chop moved".
  if (altKey) {
    return {
      type: "append",
      text: "cm",
    };
  }
  if (ctrlKey === isSpeedrun) {
    return { type: "edit" };
  }

  return undefined;
}

/**
 * Puts a note in brackets when they keep its meaning, such as "k3" to "[k3]", so that later text
 * does not change it.
 */
function protectNote(variant: Variant, text: string): string {
  const bracketed = `[${text}]`;
  const note = parseNote(variant, text);
  return noteHasMeaning(variant, note)
    && noteEqual(note, parseNote(variant, bracketed))
    ? bracketed
    : text;
}

/**
 * Removes all text that is not in square brackets, such as "[cm] some text [r4] more text" to "[cm]
 * [r4]".
 */
function stripProse(text: string): string {
  // A bracket that is not closed is prose. It must not take the text up to the end of the next
  // bracket with it.
  return Array.from(text.matchAll(BRACKETED_PATTERN), ([token]) => token).join(
    " ",
  );
}

/** Whether a note changes the border of a card: chop moved, finessed, or permission to discard. */
function affectsBorder(variant: Variant, text: string): boolean {
  const note = parseNote(variant, text);
  return note.chopMoved || note.finessed || note.discardPermission;
}

/**
 * Returns the last part of a note after a word is added to it, or `undefined` when the word does
 * not change what the note means. A pipe character separates the parts of a note. `combine` joins
 * the last part and the word. With `strip`, the result keeps only the text in brackets. Only one
 * word in brackets can change the card's border.
 */
function updateLastPart(
  variant: Variant,
  existingNote: string,
  added: string,
  combine: (last: string, added: string) => string,
  strip: boolean,
): string | undefined {
  const noteText = existingNote.trim();
  const note = protectNote(variant, added);
  const last = protectNote(
    variant,
    noteText.slice(noteText.lastIndexOf("|") + 1).trim(),
  );
  const combined = combine(last, note);
  const newLast = removeOtherBorderWords(
    variant,
    strip ? stripProse(combined) : combined,
    note,
  );

  return noteHasMeaning(variant, parseNote(variant, note))
    && noteEqual(parseNote(variant, last), parseNote(variant, newLast))
    ? undefined
    : newLast;
}

/**
 * Removes the words in brackets that change the border of a card, except `kept`, when `kept` also
 * changes it. A card has only one border.
 */
function removeOtherBorderWords(
  variant: Variant,
  text: string,
  kept: string,
): string {
  return affectsBorder(variant, kept)
    ? text
        .replaceAll(BRACKETED_PATTERN, (token) =>
          token === kept || !affectsBorder(variant, token) ? token : "",
        )
        .replaceAll(/\s+/gu, " ")
        .trim()
    : text;
}

/** Returns the note with a new last part in place of its last part. */
function replaceLastPart(note: string, last: string): string {
  const noteText = note.trim();
  const lastPipe = Math.max(noteText.lastIndexOf("|"), 0);
  return joinParts(noteText.slice(0, lastPipe).trim(), last);
}

/** Joins the parts of a note to a new last part. */
function joinParts(earlierParts: string, last: string): string {
  return `${earlierParts}${earlierParts === "" ? "" : NOTE_SEPARATOR}${last}`;
}

/** Adds a word, such as "f", after the last part of a note. */
function appendWord(last: string, word: string): string {
  return `${last} ${word}`;
}

/**
 * Returns the note after a shortcut word, such as "f", is added to it as a new part, or `undefined`
 * when the word does not change what the note means. The new part keeps the text in brackets of the
 * part before it.
 */
export function appendToNote(
  variant: Variant,
  existingNote: string,
  added: string,
): string | undefined {
  const newLast = updateLastPart(
    variant,
    existingNote,
    added,
    appendWord,
    true,
  );
  return newLast === undefined
    ? undefined
    : joinParts(existingNote.trim(), newLast);
}

/**
 * Returns the note after a shortcut word, such as "f", is added to the section of a turn, or
 * `undefined` when the word does not change what the note means. A section is already one step in
 * the note's evolution, so the word goes into it. A turn with no section gets a new one, which
 * keeps the text in brackets of the section before it.
 */
export function appendToTurnSection(
  variant: Variant,
  note: string,
  turn: number,
  added: string,
): string | undefined {
  const sections = parseNoteSections(note);
  const section = sections.find((s) => s.turn === turn);
  const text =
    section === undefined
      ? updateLastPart(
          variant,
          sortSections(sections).findLast((s) => (s.turn ?? 0) < turn)?.text
            ?? "",
          added,
          appendWord,
          true,
        )
      : updateSectionText(variant, section.text, added);
  return text === undefined
    ? undefined
    : changeTurnSection(note, turn, () => text);
}

/** Returns the text of a section after a word is added to its last part. */
function updateSectionText(
  variant: Variant,
  text: string,
  added: string,
): string | undefined {
  const newLast = updateLastPart(variant, text, added, appendWord, false);
  return newLast === undefined ? undefined : replaceLastPart(text, newLast);
}

/**
 * Returns the note with the turn number (counted from 1) in front of its last part, in place of any
 * turn number that was there.
 */
export function prependTurnToNote(
  variant: Variant,
  existingNote: string,
  turn: number,
): string | undefined {
  const newLast = updateLastPart(
    variant,
    existingNote,
    `#${turn}`,
    (last, word) => `${word} ${last.replace(TURN_PATTERN, "")}`,
    false,
  );
  return newLast === undefined
    ? undefined
    : replaceLastPart(existingNote, newLast);
}
