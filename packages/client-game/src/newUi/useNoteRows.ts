// The rows of the box to type a note in, and which of their fields has the focus.

import * as chat from "@hanabi-live/client-core/chatCompletion.ts";
import type { CardOrder } from "@hanabi-live/game";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { joinNoteSections } from "../noteSections.ts";
import * as notes from "../notes.ts";
import type { NoteRow } from "./noteRows.ts";
import { getNoteRows, getRowSections, leaveEmptyRows } from "./noteRows.ts";
import { getCurrentTurn, getShownTurn } from "./rightClickNote.ts";

export interface NoteRowsState {
  /** The turn that the box is open on, counted from 1. */
  readonly turn: number;
  readonly rows: readonly NoteRow[];
  readonly focusedIndex: number;
  readonly setFocusedIndex: (index: number) => void;
  /** The text field of each row. */
  readonly inputRefs: RefObject<Array<HTMLInputElement | null>>;
  /** The turn field of each row. */
  readonly turnInputRefs: RefObject<Array<HTMLInputElement | null>>;
  readonly updateRow: (index: number, change: Partial<NoteRow>) => void;
  readonly moveToRow: (index: number) => number;
  readonly addRow: () => void;
  readonly switchTurn: () => void;
}

/**
 * Puts the caret at the end of the text of a row, where the player goes on typing. The browser
 * would select all of it on a Tab. A copied text is selected, so that typing replaces it.
 */
export function focusText(input: HTMLInputElement | null | undefined): void {
  if (input === null || input === undefined) {
    return;
  }
  input.focus();
  if (input.dataset["copied"] === undefined) {
    input.setSelectionRange(input.value.length, input.value.length);
  } else {
    input.select();
  }
}

/** Keeps the rows of the note on a card, from when its box opens on a turn. */
export function useNoteRows(order: CardOrder, openTurn: number): NoteRowsState {
  // A tap on Ctrl + Alt moves the box to another turn.
  const [turn, setTurn] = useState(openTurn);
  const [rows, setRows] = useState<readonly NoteRow[]>(() =>
    getNoteRows(notes.getOurNote(order), turn),
  );
  const [focusedIndex, setFocusedIndex] = useState(() =>
    rows.findIndex((row) => row.turnText === String(turn)),
  );
  // The row whose turn field takes the focus, after the player adds a row. Each added row gets a
  // new object, because the focus can remove an empty row, and the next row is then at the same
  // index.
  const [turnFocus, setTurnFocus] = useState<{ readonly index: number }>();
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const turnInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  function updateRow(index: number, change: Partial<NoteRow>) {
    setRows((oldRows) =>
      oldRows.map((row, i) =>
        i === index
          ? {
              ...row,
              ...change,
            }
          : row,
      ),
    );
  }

  /**
   * The player moves to the row at an index. It returns the row's new index, since the empty rows
   * before it go.
   */
  function moveToRow(index: number): number {
    // The field that the player leaves can change its row in the same event, such as a turn field
    // that shows its turn again.
    setRows((oldRows) => leaveEmptyRows(oldRows, index).rows);
    const newIndex = leaveEmptyRows(rows, index).index;
    setFocusedIndex(newIndex);
    return newIndex;
  }

  function addRow() {
    setRows((oldRows) => [
      ...oldRows,
      {
        id: Math.max(-1, ...oldRows.map((row) => row.id)) + 1,
        turnText: "",
        text: "",
        turn,
      },
    ]);
    setTurnFocus({ index: rows.length });
  }

  // The caret goes at the end of the row of the turn. It stays in the row's turn field when the
  // player moved there.
  useEffect(() => {
    if (document.activeElement === turnInputRefs.current[focusedIndex]) {
      return;
    }
    focusText(inputRefs.current[focusedIndex]);
    chat.tabResetAutoCompleteList();
  }, [focusedIndex]);

  // When the box opens on a turn, the text that the note already has for the turn is selected, so
  // that typing replaces it. This runs after the effect above, which puts the caret at the end.
  const [selectedRow, setSelectedRow] = useState({ index: focusedIndex });
  useEffect(() => {
    const input = inputRefs.current[selectedRow.index];
    input?.focus();
    input?.select();
  }, [selectedRow]);

  /**
   * Moves the box between the turn that shows and the current turn of the game, as if it opened on
   * the other turn. What the player typed stays.
   */
  function switchTurn() {
    const shownTurn = getShownTurn();
    const nextTurn = turn === shownTurn ? getCurrentTurn() : shownTurn;
    if (nextTurn === turn) {
      return;
    }
    const note = joinNoteSections(
      getRowSections(rows, focusedIndex, rows[focusedIndex]?.text ?? ""),
    );
    const nextRows = getNoteRows(note, nextTurn);
    const nextIndex = nextRows.findIndex(
      (row) => row.turnText === String(nextTurn),
    );
    setTurn(nextTurn);
    setRows(nextRows);
    setFocusedIndex(nextIndex);
    setSelectedRow({ index: nextIndex });
  }

  useEffect(() => {
    if (turnFocus !== undefined) {
      turnInputRefs.current[turnFocus.index]?.focus();
    }
  }, [turnFocus]);

  return {
    turn,
    rows,
    focusedIndex,
    setFocusedIndex,
    inputRefs,
    turnInputRefs,
    updateRow,
    moveToRow,
    addRow,
    switchTurn,
  };
}
