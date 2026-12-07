import type { GameMetadata, Variant } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { assertDefined, ReadonlySet } from "complete-common";
import equal from "fast-deep-equal";
import type { Draft } from "immer";
import { castDraft, produce } from "immer";
import {
  ALL_RESERVED_NOTES,
  BLANK_NOTES,
  CHOP_MOVED_NOTES,
  CLUED_NOTES,
  DISCARD_PERMISSION_NOTES,
  EXCLAMATION_MARK_NOTES,
  FINESSED_NOTES,
  KNOWN_TRASH_NOTES,
  NEEDS_FIX_NOTES,
  QUESTION_MARK_NOTES,
  SPOOK_NOTES,
  UNCLUED_NOTES,
} from "../abbreviations.ts";
import {
  joinNoteSections,
  parseNoteSections,
  removeSectionTurn,
} from "../noteSections.ts";
import type { NoteAction } from "../types/actions.ts";
import type { CardNote } from "../types/CardNote.ts";
import type { NotesState } from "../types/NotesState.ts";
import * as noteIdentity from "./noteIdentity.ts";

export const notesReducer = produce(notesReducerFunction, {} as NotesState);

/** The note that each variant gives an empty text, by the recipe of the variant. */
const emptyNotes: Map<string, CardNote> = new Map<string, CardNote>();

function notesReducerFunction(
  notes: Draft<NotesState>,
  action: NoteAction,
  metadata: GameMetadata,
  playing: boolean,
  finished: boolean,
) {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  switch (action.type) {
    case "setEfficiencyModifier": {
      notes.efficiencyModifier = action.efficiencyModifier;
      break;
    }

    case "editNote": {
      const newNote = parseNote(variant, action.text);
      notes.ourNotes[action.order] = castDraft(newNote);

      // A spectator sees the notes of everyone, which include their own. The server does not send
      // our own note back to us, so replace it here, or add it if we had none.
      if (!playing) {
        const cardNotes = notes.allNotes[action.order];
        const existing = cardNotes?.find(
          (note) => note.username === metadata.ourUsername,
        );
        const note = {
          username: metadata.ourUsername,
          text: action.text,
          spectator: true,
        };
        if (existing !== undefined) {
          existing.text = action.text;
        } else if (cardNotes === undefined) {
          notes.allNotes[action.order] = [note];
        } else {
          cardNotes.push(note);
        }
      }

      break;
    }

    case "noteListPlayer": {
      for (const [i, text] of action.texts.entries()) {
        const newNote = parseNote(variant, text);
        notes.ourNotes[i] = castDraft(newNote);
      }
      break;
    }

    case "receiveNote": {
      // Replace the author's note on the card, or add it if they had none.
      const cardNotes = notes.allNotes[action.order];
      const existing = cardNotes?.find(
        (note) => note.username === action.note.username,
      );
      if (existing !== undefined) {
        existing.text = action.note.text;
      } else if (cardNotes === undefined) {
        notes.allNotes[action.order] = [castDraft(action.note)];
      } else {
        cardNotes.push(castDraft(action.note));
      }
      break;
    }

    case "noteList": {
      // Reset any existing notes.
      for (const i of notes.allNotes.keys()) {
        notes.allNotes[i] = [];
      }

      // Set the new notes.
      for (const { notes: noteTextList, spectator, username } of action.notes) {
        // If we are a spectator, copy our notes from the combined list.
        if (!playing && !finished && username === metadata.ourUsername) {
          for (const [order, text] of noteTextList.entries()) {
            const newNote = parseNote(variant, text);
            notes.ourNotes[order] = castDraft(newNote);
          }
        }

        for (const [order, text] of noteTextList.entries()) {
          const spectatorNotes = notes.allNotes[order];
          if (spectatorNotes !== undefined) {
            spectatorNotes.push({
              username,
              text,
              spectator,
            });
          }
        }
      }

      break;
    }
  }
}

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
  ...QUESTION_MARK_NOTES,
  ...EXCLAMATION_MARK_NOTES,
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
        ...(checkNoteKeywordsForMatch(QUESTION_MARK_NOTES, [mark])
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

    for (const segmentRaw of keyword.split(",")) {
      const segment = segmentRaw.trim();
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
  return !noteEqual(noteWithoutText(note), getEmptyNote(variant));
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
  const chopMoved = checkNoteKeywordsForMatch(CHOP_MOVED_NOTES, keywords);
  const finessed = checkNoteKeywordsForMatch(FINESSED_NOTES, keywords);
  const discardPermission = checkNoteKeywordsForMatch(
    DISCARD_PERMISSION_NOTES,
    keywords,
  );
  const knownTrash = checkNoteKeywordsForMatch(KNOWN_TRASH_NOTES, keywords);
  const needsFix = checkNoteKeywordsForMatch(NEEDS_FIX_NOTES, keywords);
  const questionMark = checkNoteKeywordsForMatch(QUESTION_MARK_NOTES, keywords);
  const exclamationMark = checkNoteKeywordsForMatch(
    EXCLAMATION_MARK_NOTES,
    keywords,
  );
  const spook = checkNoteKeywordsForMatch(SPOOK_NOTES, keywords);
  const blank = checkNoteKeywordsForMatch(BLANK_NOTES, keywords);
  const unclued = checkNoteKeywordsForMatch(UNCLUED_NOTES, keywords);
  const clued = checkNoteKeywordsForMatch(CLUED_NOTES, keywords);

  return {
    possibilities,
    chopMoved,
    finessed,
    discardPermission,
    knownTrash,
    needsFix,
    questionMark,
    exclamationMark,
    spook,
    blank,
    unclued,
    clued,
    text,
  };
}
