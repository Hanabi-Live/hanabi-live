// The rows of the box to type a note in: the sections of the note while the player edits it.

import type { NoteSection } from "../noteSections.ts";
import {
  getEditedSections,
  readTypedSection,
  splitTypedTurn,
} from "../noteSections.ts";

/** The most digits in the turn of a row of the note box. */
export const MAX_TURN_DIGITS = 3;

/** A row of the note box: a section of the note while the player edits it. */
export interface NoteRow {
  /** Keeps the row's fields when its turn changes. */
  readonly id: number;

  /** The turn as the player types it. It can be empty while they type. */
  readonly turnText: string;

  readonly text: string;

  /**
   * The turn of the row when its turn field is empty or 0: the row's turn when the box opened. A
   * row that the player adds gets the turn when the box opened. It is `undefined` for the text of
   * an old note with no turn.
   */
  readonly turn: number | undefined;

  /**
   * The text of the section before the row, which the row starts with when the box opens on a turn
   * that has no section yet. The player can change it a little instead of typing it again. The row
   * saves nothing while its text is still this one.
   */
  readonly copiedText?: string;
}

/**
 * The rows of the note box for a note, with a row for the turn when the box opened. When the note
 * has no section for that turn yet, its row starts with a copy of the section before it.
 */
export function getNoteRows(
  note: string,
  openTurn: number,
): readonly NoteRow[] {
  const sections = getEditedSections(note, openTurn);
  return sections.map((section, id) => {
    const previous = sections[id - 1];
    const copiedText =
      section.turn === openTurn && section.text === ""
        ? previous?.text
        : undefined;
    return {
      id,
      turnText: section.turn === undefined ? "" : String(section.turn),
      text: copiedText ?? section.text,
      turn: section.turn,
      ...(copiedText !== undefined && { copiedText }),
    };
  });
}

/**
 * The sections that the rows of the note box save, with a text in place of the text of a row. A row
 * whose text is still the copy that it started with saves nothing.
 */
export function getRowSections(
  rows: readonly NoteRow[],
  index: number,
  text: string,
): readonly NoteSection[] {
  return rows.map((row, i) => {
    const rowText = i === index ? text : row.text;
    return readTypedSection({
      turn: getRowTurn(row),
      text: rowText === row.copiedText ? "" : rowText,
    });
  });
}

/**
 * The rows of the note box after the player moves to the row at an index, and that row's new index.
 * A row that saves nothing goes away when the player moves to another row: a row with no text, or
 * one that still has the copied text that it started with.
 */
export function leaveEmptyRows(
  rows: readonly NoteRow[],
  index: number,
): { readonly rows: readonly NoteRow[]; readonly index: number } {
  const keptRows = rows.filter(
    (row, i) =>
      i === index || (row.text.trim() !== "" && row.text !== row.copiedText),
  );
  return keptRows.length === rows.length
    ? {
        rows,
        index,
      }
    : {
        rows: keptRows,
        index: keptRows.indexOf(rows[index]!),
      };
}

/** The index of the row of a turn, or -1 if no row has the turn. */
export function getTurnRowIndex(
  rows: readonly NoteRow[],
  turn: number,
): number {
  return rows.findIndex((row) => row.turnText === String(turn));
}

/** The turn of a row: the one that the player typed, or the row's own turn. */
export function getRowTurn(row: NoteRow): number | undefined {
  const typed = Number(row.turnText);
  return typed > 0 ? typed : row.turn;
}

/**
 * The change to a row when the player types a text in it. A turn at the start of the text, such as
 * "#5 ", moves to the row's turn field, so that the player sees the turn that the row saves with.
 */
export function getTypedRowChange(text: string): Partial<NoteRow> {
  const typed = splitTypedTurn(text);
  if (
    typed === undefined
    || typed.turn === 0
    || String(typed.turn).length > MAX_TURN_DIGITS
  ) {
    return { text };
  }
  return {
    turnText: String(typed.turn),
    text: typed.text,
  };
}

/**
 * The text of a row's turn field after the player leaves it: the turn that the row saves with. A 0
 * or an empty field shows the row's own turn again, and "05" shows as "5".
 */
export function getRowTurnText(row: NoteRow): string {
  return getRowTurn(row)?.toString() ?? "";
}
