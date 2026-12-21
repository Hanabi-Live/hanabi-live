// Parses the text of a note into what it says about its card.

import type { Variant } from "@hanabi-live/game";
import { assertDefined, objectMap, ReadonlySet } from "complete-common";
import equal from "fast-deep-equal";
import type { NoteFlag } from "./abbreviations.ts";
import { ALL_RESERVED_NOTES, NOTE_FLAG_KEYWORDS } from "./abbreviations.ts";
import {
  joinNoteSections,
  parseNoteSections,
  removeSectionTurn,
} from "./noteSections.ts";
import * as noteIdentity from "./reducers/noteIdentity.ts";
import type { CardNote } from "./types/CardNote.ts";

/** Text in square brackets, such as "[r1]". A bracket that is not closed is not part of it. */
export const BRACKETED_PATTERN = /\[[^[\]]*\]/gu;

/** The note that each variant gives an empty text, by the recipe of the variant. */
const emptyNotes: Map<string, CardNote> = new Map<string, CardNote>();

function getNoteKeywords(note: string): readonly string[] {
  if (note !== "" && !note.includes("[") && !note.includes("|")) {
    return [note.trim()];
  }

  // Consume unterminated brackets too, so repeated opening brackets do not cause backtracking.
  const regexp = /\[(?<keyword>[^\n\r\]\u{2028}\u{2029}]*)(?<closing>\])?/gu;
  const keywords: string[] = [];
  let lastBracketEnd = 0;

  for (const match of note.matchAll(regexp)) {
    if (match.groups?.["closing"] !== "]") {
      continue;
    }

    const { keyword } = match.groups;
    assertDefined(keyword, "Failed to get the bracketed note keyword.");
    keywords.push(keyword.trim());
    lastBracketEnd = match.index + match[0].length;
  }

  const lastPipe = note.lastIndexOf("|");
  const trailingKeyword = note.slice(lastPipe + 1);
  if (lastPipe >= lastBracketEnd && !trailingKeyword.includes("[")) {
    keywords.push(trailingKeyword.trim());
  }

  return keywords;
}

const TRAILING_MARK_NOTES = new ReadonlySet<string>([
  ...NOTE_FLAG_KEYWORDS.questionMark,
  ...NOTE_FLAG_KEYWORDS.exclamationMark,
]);

/**
 * Splits a trailing question mark or exclamation mark off a keyword when the rest is a keyword on
 * its own. Keywords that are not recognized stay as they are, so prose does not change. A question
 * mark after a card identity marks a guess, so the identity is dropped and the card face stays the
 * same.
 */
function splitTrailingMarks(
  variant: Variant,
  keywords: readonly string[],
): readonly string[] {
  const splitKeywords: string[] = [];

  for (const keyword of keywords) {
    const mark = keyword.at(-1);
    const rest = keyword.slice(0, -1).trim();
    if (mark === undefined || !TRAILING_MARK_NOTES.has(mark)) {
      splitKeywords.push(keyword);
    } else if (ALL_RESERVED_NOTES.has(rest)) {
      splitKeywords.push(rest, mark);
    } else if (noteIdentity.isIdentityKeyword(variant, rest)) {
      splitKeywords.push(
        ...(checkNoteKeywordsForMatch(NOTE_FLAG_KEYWORDS.questionMark, [mark])
          ? [mark]
          : [rest, mark]),
      );
    } else {
      splitKeywords.push(keyword);
    }
  }

  return splitKeywords;
}

/**
 * Splits a comma list of keywords, such as `b3, b4, cm`, into the keywords that brackets would give
 * (`[b3, b4] [cm]`). The card identities stay together in one keyword, because a comma between
 * identities means "or". A question mark or exclamation mark after any identity applies to the
 * whole group. When a part is not a keyword, the list is prose and stays as it is.
 */
function splitCommaLists(
  variant: Variant,
  keywords: readonly string[],
): readonly string[] {
  const splitKeywords: string[] = [];

  for (const keyword of keywords) {
    // The letters of some suits spell a reserved word, such as "kt" with a black suit and a tomato
    // suit. Such a part is the reserved word, so the list is not only identities.
    const segments = keyword.split(",").map((segment) => segment.trim());
    if (
      segments.length === 1
      || (noteIdentity.isIdentityKeyword(variant, keyword)
        && segments.every((segment) => !ALL_RESERVED_NOTES.has(segment)))
    ) {
      splitKeywords.push(keyword);
      continue;
    }

    const identities: string[] = [];
    const others: string[] = [];
    let identityMark: string | undefined;
    let isList = true;

    for (const segment of segments) {
      const mark = segment.at(-1);
      const rest = segment.slice(0, -1).trim();
      const hasMark = mark !== undefined && TRAILING_MARK_NOTES.has(mark);

      if (ALL_RESERVED_NOTES.has(segment)) {
        others.push(segment);
      } else if (noteIdentity.isIdentityKeyword(variant, segment)) {
        identities.push(segment);
      } else if (hasMark && ALL_RESERVED_NOTES.has(rest)) {
        others.push(segment);
      } else if (hasMark && noteIdentity.isIdentityKeyword(variant, rest)) {
        identities.push(rest);
        identityMark ??= mark;
      } else {
        isList = false;
        break;
      }
    }

    if (!isList) {
      splitKeywords.push(keyword);
      continue;
    }

    if (identities.length > 0) {
      splitKeywords.push(identities.join(",") + (identityMark ?? ""));
    }
    splitKeywords.push(...others);
  }

  return splitKeywords;
}

function checkNoteKeywordsForMatch(
  patterns: readonly string[],
  keywords: readonly string[],
) {
  return keywords.some((k) => patterns.includes(k));
}

function getEmptyNote(variant: Variant): CardNote {
  const note: CardNote =
    emptyNotes.get(variant.recipe) ?? parseNote(variant, "");
  emptyNotes.set(variant.recipe, note);
  return note;
}

function noteWithoutText(note: CardNote): CardNote {
  return {
    ...note,
    text: "",
  };
}

export function noteEqual(note1: CardNote, note2: CardNote): boolean {
  return equal(noteWithoutText(note1), noteWithoutText(note2));
}

export function noteHasMeaning(variant: Variant, note: CardNote): boolean {
  return !noteEqual(note, getEmptyNote(variant));
}

/**
 * Whether a note marks its card as chop moved by a turn, counted from 1. Sections of later turns do
 * not count, so that a replay of an earlier turn does not show a chop move that came later.
 */
export function isChopMovedByTurn(
  variant: Variant,
  text: string,
  turn: number,
): boolean {
  const sections = parseNoteSections(text).filter(
    (section) => (section.turn ?? 0) <= turn,
  );
  return parseNote(variant, joinNoteSections(sections)).chopMoved;
}

export function parseNote(variant: Variant, text: string): CardNote {
  const lastPipeIndex = text.lastIndexOf("|");

  // No special handling is needed for the -1 case. The turn of a section, such as "#3", is not a
  // keyword.
  const textAfterLastPipe = removeSectionTurn(text.slice(lastPipeIndex + 1));

  // We make all letters lowercase to simplify the matching logic below.
  const fullNote = textAfterLastPipe.toLowerCase().trim();

  const keywords = splitTrailingMarks(
    variant,
    splitCommaLists(variant, getNoteKeywords(fullNote)),
  );
  const possibilities = noteIdentity.getPossibilitiesFromKeywords(
    variant,
    keywords,
  );
  const flags: Readonly<Record<NoteFlag, boolean>> = objectMap(
    NOTE_FLAG_KEYWORDS,
    (_flag, flagKeywords) => checkNoteKeywordsForMatch(flagKeywords, keywords),
  );

  return {
    possibilities,
    ...flags,
    text,
  };
}
