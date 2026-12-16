// A saved note writes card identities with the suit before the rank and a space after each comma,
// such as "1r,y1" to "r1, y1", so that notes are easier to read.

import { countCharacters } from "@hanabi-live/client-core/LengthCounter.tsx";
import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import type { Variant } from "@hanabi-live/game";
import { spaceIdentityKeyword } from "./reducers/noteIdentity.ts";

/** The turn at the start of a part of a note, such as "#3 ". */
const TURN_PATTERN = /^#\d+\s+/u;

/**
 * Writes card identities with the suit before the rank and a space after each comma, such as
 * "[1r,y1] [f]" to "[r1, y1] [f]". It changes the text in each pair of brackets, and each part of
 * the note between pipes, when the text is only card identities. Other text stays as it is. A note
 * that would become too long stays as it is.
 */
export function normalizeNote(variant: Variant, note: string): string {
  const normalized = note
    .replaceAll(/\[(?<keyword>[^[\]]*)\]/gu, (bracketed, keyword: string) => {
      const identities = spaceIdentityKeyword(variant, keyword);
      return identities === undefined ? bracketed : `[${identities}]`;
    })
    .split("|")
    .map((part) => {
      const trimmed = part.trim();
      const turn = TURN_PATTERN.exec(trimmed)?.[0] ?? "";
      const text = trimmed.slice(turn.length);
      const identities = text.includes("[")
        ? undefined
        : spaceIdentityKeyword(variant, text);
      if (identities === undefined) {
        return part;
      }
      const start = part.slice(0, part.length - part.trimStart().length);
      const end = part.slice(part.trimEnd().length);
      return `${start}${turn}${identities}${end}`;
    })
    .join("|");

  return countCharacters(normalized) > MAX_NOTE_LENGTH ? note : normalized;
}
