// The box to type the viewer's note on a card in.

import type { LengthLimit } from "@hanabi-live/client-core/LengthCounter.tsx";
import {
  getLengthCounterPadding,
  LengthCounter,
  rejectTooLong,
} from "@hanabi-live/client-core/LengthCounter.tsx";
import * as chat from "@hanabi-live/client-core/chatCompletion.ts";
import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { setLastNote } from "../gameSession.ts";
import { hasModifier } from "../modifierKeys.ts";
import { joinNoteSections, readTypedSection } from "../noteSections.ts";
import * as notes from "../notes.ts";
import {
  MENU_LAYER_CLASS,
  MENU_SIDE_CLASS,
  MenuPointer,
  useMenuFade,
} from "./Menu.tsx";
import { onEscapeKey } from "./escapeKey.ts";
import { useNoteFontSize } from "./hooks.ts";
import type { NoteRow } from "./noteRows.ts";
import {
  getRowSections,
  getRowTurn,
  getRowTurnText,
  getTypedRowChange,
  MAX_TURN_DIGITS,
} from "./noteRows.ts";
import { RAISED_BUTTON_CLASS } from "./surfaces.ts";
import type { TurnButtonSide } from "./useNoteBoxPosition.ts";
import {
  NOTE_EDITOR_WIDTH,
  useNoteBoxPosition,
  useTurnButtonPlace,
} from "./useNoteBoxPosition.ts";
import type { NoteRowsState } from "./useNoteRows.ts";
import { focusText, useNoteRows } from "./useNoteRows.ts";

/**
 * The tab of the "Set to" button. It is white and has the outline of the box, but not on the side
 * where it joins the box. There, it covers the box's outline, so that the box and the tab have one
 * outline. Without room for a tab, the button goes over the end of the row's text.
 *
 * The tab has the same border and padding on every side, so that it has the same width wherever it
 * goes. Otherwise, a tab that fits on the left only as the narrower button over the text moves
 * between the two places forever.
 */
function getTurnTab(side: TurnButtonSide): {
  readonly className: string;
  readonly style: React.CSSProperties;
} {
  const tab = "tw:border tw:border-solid tw:p-1.5";
  const whiteTab = `${tab} tw:border-game-line tw:bg-white`;
  switch (side) {
    case "left": {
      return {
        className: `${whiteTab} tw:rounded-l-game-panel tw:border-r-0`,
        style: {
          right: "100%",
        },
      };
    }

    case "right": {
      return {
        className: `${whiteTab} tw:rounded-r-game-panel tw:border-l-0`,
        style: {
          left: "100%",
        },
      };
    }

    case "inside": {
      // The padding of the tab is the padding of the box, so the button ends where the text ends.
      // The clear tab lets presses through to the text around the button.
      return {
        className: `${tab} tw:pointer-events-none tw:border-r-0 tw:border-transparent`,
        style: {
          right: 0,
        },
      };
    }
  }
}

/** The size of a turn's label beside its section, as a fraction of the size of the note's text. */
const TURN_LABEL_SCALE = 0.75;

/** The look of a button of the note box: "Add turn" and "Set to". */
const NOTE_BUTTON_CLASS = `tw:flex tw:cursor-pointer tw:items-center tw:rounded-game-control tw:border-0 tw:bg-game-raised tw:px-[0.8em] tw:py-[0.35em] tw:font-semibold tw:text-game-text tw:hover:brightness-110 ${RAISED_BUTTON_CLASS}`;

/** A button of the note box: "Add turn" and "Set to". Its text is the size of a turn's label. */
function NoteButton({
  className,
  fontSize,
  tabIndex,
  ref,
  onClick,
  onBlur,
  onKeyDown,
  children,
}: {
  readonly className: string;
  /** The size of the note's text, in CSS pixels. */
  readonly fontSize: number;
  readonly tabIndex?: number;
  readonly ref?: React.Ref<HTMLButtonElement>;
  readonly onClick: () => void;
  readonly onBlur?: React.FocusEventHandler;
  readonly onKeyDown?: React.KeyboardEventHandler;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <button
      className={`${className} ${NOTE_BUTTON_CLASS}`}
      onBlur={onBlur}
      onClick={onClick}
      onKeyDown={onKeyDown}
      // A press keeps the focus where it is, such as in the turn field, so that the box does not
      // close.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      ref={ref}
      style={{ fontSize: fontSize * TURN_LABEL_SCALE }}
      tabIndex={tabIndex}
      type="button"
    >
      {children}
    </button>
  );
}

/** The modifier keys that the note box reads as one press of Ctrl + Alt. */
const CTRL_ALT_KEYS: ReadonlySet<string> = new Set([
  "Alt",
  "AltGraph",
  "Control",
]);

/** Whether the caret of an input is at a position, with no text selected. */
function isCaretAt(input: HTMLInputElement, position: number): boolean {
  return input.selectionStart === position && input.selectionEnd === position;
}

/** The turn field and the text field of a row of the note box. */
function NoteRowFields({
  row,
  index,
  noteRows: {
    turn,
    rows,
    focusedIndex,
    setFocusedIndex,
    inputRefs,
    turnInputRefs,
    updateRow,
    moveToRow,
  },
  limit,
  fontSize,
  newRowButtonRef,
  onTurnField,
  onSave,
  onClose,
  onBlur,
}: {
  readonly row: NoteRow;
  readonly index: number;
  readonly noteRows: NoteRowsState;
  readonly limit: LengthLimit;
  readonly fontSize: number;
  readonly newRowButtonRef: RefObject<HTMLButtonElement | null>;
  /** Runs when the turn field of a row gets the focus, or with `undefined` when it loses it. */
  readonly onTurnField: (index: number | undefined) => void;
  readonly onSave: (index: number) => void;
  readonly onClose: () => void;
  readonly onBlur: (event: React.FocusEvent) => void;
}): React.JSX.Element {
  const focused = index === focusedIndex;
  const focusedInputRef = useRef<HTMLInputElement | null>(null);
  const rowTurn = getRowTurn(row);

  /** Handles a key in the turn field. */
  function onTurnKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation();
    const { key } = event;
    // Right from the end of the turn goes to the start of the row's text.
    if (
      key === "ArrowRight"
      // A modifier key would select text or move by word.
      && !hasModifier(event)
      && isCaretAt(event.currentTarget, event.currentTarget.value.length)
    ) {
      event.preventDefault();
      const textInput = inputRefs.current[index];
      textInput?.focus();
      textInput?.setSelectionRange(0, 0);
      return;
    }
    // The arrows step the turn, as in a number field.
    if (key === "ArrowUp" || key === "ArrowDown") {
      event.preventDefault();
      const step = key === "ArrowUp" ? 1 : -1;
      updateRow(index, {
        turnText: String(Math.max(1, (rowTurn ?? turn) + step)),
      });
      return;
    }
    if (key === "Escape") {
      onClose();
      return;
    }
    // Enter and Tab go on to the row's text, since a row with no text saves nothing. Shift + Tab
    // goes back to the text of the row before.
    let textIndex = -1;
    if (key === "Enter" || (key === "Tab" && !event.shiftKey)) {
      textIndex = index;
    } else if (key === "Tab") {
      textIndex = index - 1;
    }
    if (textIndex < 0) {
      return;
    }
    event.preventDefault();
    focusText(inputRefs.current[textIndex]);
  }

  /** Handles a key in the text field. */
  function onTextKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    // The game's hotkeys do not apply while the player types.
    event.stopPropagation();
    const input = event.currentTarget;
    const { key } = event;

    // Left from the start of the text goes to the end of the row's turn.
    if (key === "ArrowLeft" && !hasModifier(event) && isCaretAt(input, 0)) {
      event.preventDefault();
      const turnInput = turnInputRefs.current[index];
      turnInput?.focus();
      turnInput?.setSelectionRange(
        turnInput.value.length,
        turnInput.value.length,
      );
      return;
    }

    if (key === "ArrowUp" || key === "ArrowDown") {
      const next = index + (key === "ArrowUp" ? -1 : 1);
      if (next >= 0 && next < rows.length) {
        event.preventDefault();
        setFocusedIndex(next);
      } else if (next === rows.length) {
        // Down from the last row goes to the button that adds a row.
        event.preventDefault();
        newRowButtonRef.current?.focus();
      }
      return;
    }

    // Tab completes a name or an emote. When there is nothing to complete, it moves to the next
    // field, and Shift + Tab to the one before, as in a form.
    if (key === "Tab") {
      if (!chat.canCompleteFinalWord(input, row.text)) {
        return;
      }
      event.preventDefault();
      updateRow(index, {
        text: chat.completeFinalWord(input, row.text, event.shiftKey),
      });
      return;
    }

    if (key === "Escape") {
      onClose();
      return;
    }

    // Only Enter saves the note.
    if (key === "Enter") {
      onSave(index);
    }
  }

  return (
    <>
      {/* The "#" and the number are one field: a press anywhere on it edits the turn. A thin ring
          shows on a hover. While the player types in it, the field turns yellow and has the focus
          ring, as the text does. It is not a label, since the site's rules give labels a margin. */}
      <span
        className={`tw:flex tw:cursor-text tw:items-baseline tw:rounded-game-control tw:px-1.5 tw:py-1 tw:tabular-nums tw:hover:text-card-ink tw:not-focus-within:hover:ring-1 tw:not-focus-within:hover:ring-current/40 tw:focus-within:bg-card-note tw:focus-within:text-card-ink tw:focus-within:ring-2 tw:focus-within:ring-focus ${rowTurn === turn ? "tw:font-bold tw:text-card-ink" : "tw:text-card-ink/60"}`}
        onMouseDown={(event) => {
          const input = turnInputRefs.current[index];
          if (input === null || input === undefined || event.target === input) {
            return;
          }

          event.preventDefault();
          input.focus();
          input.select();
        }}
        style={{ fontSize: fontSize * TURN_LABEL_SCALE }}
      >
        #
        <input
          aria-label="Turn"
          autoComplete="off"
          className="tw:box-border tw:block tw:h-auto tw:cursor-text tw:rounded-none tw:border-0 tw:bg-transparent tw:p-0 tw:text-left tw:text-inherit tw:shadow-none tw:outline-none tw:focus:shadow-none"
          inputMode="numeric"
          maxLength={MAX_TURN_DIGITS}
          onBlur={(event) => {
            updateRow(index, {
              turnText: getRowTurnText(row),
            });
            onTurnField(undefined);
            onBlur(event);
          }}
          onChange={(event) => {
            updateRow(index, {
              turnText: event.currentTarget.value.replaceAll(/\D/gu, ""),
            });
          }}
          onFocus={() => {
            onTurnField(moveToRow(index));
          }}
          onKeyDown={onTurnKeyDown}
          onKeyUp={(event) => {
            event.stopPropagation();
          }}
          ref={(element) => {
            turnInputRefs.current[index] = element;
          }}
          spellCheck={false}
          // The site's rules give every input its own font size.
          style={{
            width: `${MAX_TURN_DIGITS}ch`,
            font: "inherit",
          }}
          type="text"
          value={row.turnText}
        />
      </span>
      <span className="tw:relative tw:block">
        <input
          aria-label={
            rowTurn === undefined ? "Note" : `Note on turn ${rowTurn}`
          }
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className={`tw:box-border tw:block tw:h-auto tw:w-full tw:rounded-game-control tw:border-0 tw:px-2 tw:py-1 tw:outline-none ${row.text === row.copiedText ? "tw:text-card-ink/60" : "tw:text-card-ink"} tw:bg-white tw:focus:bg-card-note`}
          data-copied={row.text === row.copiedText ? "" : undefined}
          onBlur={onBlur}
          onChange={(event) => {
            const { value } = event.currentTarget;
            chat.tabResetAutoCompleteList();
            // A substituted text moves the caret to the end.
            updateRow(
              index,
              getTypedRowChange(chat.substituteEmoji(value) ?? value),
            );
          }}
          onFocus={() => {
            moveToRow(index);
          }}
          onKeyDown={onTextKeyDown}
          onKeyUp={(event) => {
            event.stopPropagation();
          }}
          ref={(element) => {
            inputRefs.current[index] = element;
            if (focused) {
              focusedInputRef.current = element;
            }
          }}
          spellCheck={false}
          style={{
            fontSize,
            paddingRight: focused
              ? getLengthCounterPadding(limit, row.text)
              : undefined,
          }}
          type="text"
          value={row.text}
        />
        {focused && (
          <LengthCounter
            input={focusedInputRef}
            limit={limit}
            text={row.text}
          />
        )}
      </span>
    </>
  );
}

/**
 * The box to type a note in, beside its card, with a pointer at the card. It goes on the same side
 * as the card's note tooltip, so that the note does not jump to the other side of the card when the
 * player edits it. It goes on the other side when there is no room, so that the player can see what
 * they type. Enter saves the note. Escape, or a click elsewhere, closes the box without saving it,
 * as on the classic screen.
 */
export function NoteEditor({
  order,
  turn: openTurn,
  onClose,
}: {
  readonly order: CardOrder;
  /** The turn that the box opened on, counted from 1. The note gets a section for it. */
  readonly turn: number;
  readonly onClose: () => void;
}): React.JSX.Element {
  const layerRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const noteFontSize = useNoteFontSize();
  const position = useNoteBoxPosition(layerRef, boxRef);
  const { side, shift } = position;
  const noteRows = useNoteRows(order, openTurn);
  const {
    turn,
    rows,
    inputRefs,
    turnInputRefs,
    updateRow,
    addRow,
    switchTurn,
  } = noteRows;
  const newRowButtonRef = useRef<HTMLButtonElement>(null);
  // The row whose turn field has the focus. Beside it, a button sets its turn to the turn that the
  // box opened on, such as a turn of a replay.
  const [turnFieldIndex, setTurnFieldIndex] = useState<number>();
  const turnFieldRow =
    turnFieldIndex === undefined ? undefined : rows[turnFieldIndex];
  const showTurnButton =
    turnFieldRow !== undefined && getRowTurn(turnFieldRow) !== turn;
  const turnTabRef = useRef<HTMLDivElement>(null);
  const turnButtonPlace = useTurnButtonPlace({
    showTurnButton,
    turnFieldIndex,
    rows,
    turnInputRefs,
    turnTabRef,
    boxRef,
    position,
  });
  const turnTab = getTurnTab(turnButtonPlace?.side ?? "left");

  /** The note that the box saves, with a text in place of the text of a row. */
  function getNote(index: number, text: string): string {
    return notes.savedNote(joinNoteSections(getRowSections(rows, index, text)));
  }

  /**
   * The limit on the whole note, for the text of one row. The rows look like separate notes, so the
   * message says that the limit is for all of them.
   */
  function getLimit(index: number): LengthLimit {
    return {
      ...notes.NOTE_LENGTH_LIMIT,
      left: (text) => notes.NOTE_LENGTH_LIMIT.left(getNote(index, text)),
      tooLongText: `This card's note is too long. All of its turns together can have ${MAX_NOTE_LENGTH} characters.`,
    };
  }

  /** Saves the note and closes the box, unless the note is too long. */
  function save(index: number) {
    const input = inputRefs.current[index];
    const { text } = rows[index]!;
    if (
      input === null
      || input === undefined
      || rejectTooLong(input, text, getLimit(index))
    ) {
      return;
    }
    notes.set(order, getNote(index, text));
    // A repeat copies the text and the turn of this row only. Another card has its own turns.
    const section = readTypedSection({
      turn: getRowTurn(rows[index]!),
      text,
    });
    setLastNote(section.text, section.turn);
    onClose();
  }

  /** Moving to another field of the box leaves it open. */
  function closeOnBlur(event: React.FocusEvent) {
    if (
      event.relatedTarget instanceof Node
      && boxRef.current!.contains(event.relatedTarget)
    ) {
      return;
    }
    chat.tabResetAutoCompleteList();
    onClose();
  }

  // Ctrl + Alt counts only when no other key goes down before they come up. On many keyboards, Ctrl
  // + Alt is AltGr, which types characters such as "#". A key that is held down repeats. Its
  // repeats do not start a tap, so that the keys of Ctrl + Alt + right-click, which opened the box,
  // do not move the box when the player lets go of them.
  const ctrlAltTapRef = useRef(false);
  function onKeyDownCapture(event: React.KeyboardEvent) {
    if (event.repeat && CTRL_ALT_KEYS.has(event.key)) {
      return;
    }
    ctrlAltTapRef.current =
      CTRL_ALT_KEYS.has(event.key)
      && event.ctrlKey
      && event.altKey
      && !event.shiftKey
      && !event.metaKey;
  }

  function onKeyUpCapture(event: React.KeyboardEvent) {
    if (!(CTRL_ALT_KEYS.has(event.key) && ctrlAltTapRef.current)) {
      return;
    }

    ctrlAltTapRef.current = false;
    switchTurn();
  }

  // The button of the box is not a text box, so Escape on it would close the menu under the box
  // (see "escapeKey.ts"). The text boxes close the box themselves.
  useEffect(() => onEscapeKey(onClose), [onClose]);

  // It fades in and out as a menu does.
  useMenuFade(layerRef, side);

  // The pointer stays at the middle of the card when the box moves sideways.
  return (
    <div className={MENU_LAYER_CLASS} data-note-editor ref={layerRef}>
      <div
        className={`tw:absolute tw:left-1/2 tw:-translate-x-1/2 ${MENU_SIDE_CLASS[side]} tw:rounded-game-panel tw:bg-white tw:p-1.5 tw:shadow-lg tw:ring-1 tw:ring-game-line`}
        onKeyDownCapture={onKeyDownCapture}
        onKeyUpCapture={onKeyUpCapture}
        ref={boxRef}
        style={{
          width: NOTE_EDITOR_WIDTH,
          marginLeft: shift,
        }}
      >
        <div className="tw:grid tw:grid-cols-[auto_1fr] tw:items-center tw:gap-x-1.5">
          {rows.map((row, index) => (
            <NoteRowFields
              fontSize={noteFontSize}
              index={index}
              key={row.id}
              limit={getLimit(index)}
              newRowButtonRef={newRowButtonRef}
              noteRows={noteRows}
              onBlur={closeOnBlur}
              onClose={onClose}
              onSave={save}
              onTurnField={setTurnFieldIndex}
              row={row}
            />
          ))}
          {/* The button goes under the texts, beside no turn. */}
          <span />
          <NoteButton
            className="tw:mt-1.5 tw:mb-1 tw:gap-[0.4em] tw:justify-self-start"
            fontSize={noteFontSize}
            onBlur={closeOnBlur}
            onClick={addRow}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key !== "ArrowUp") {
                return;
              }

              event.preventDefault();
              inputRefs.current[rows.length - 1]?.focus();
            }}
            ref={newRowButtonRef}
          >
            <i aria-hidden="true" className="fas fa-plus" />
            Add turn
          </NoteButton>
        </div>
        {showTurnButton && turnFieldIndex !== undefined && (
          // Until the tab is measured, it is a hidden tab on the left.
          <div
            className={`tw:absolute tw:-translate-y-1/2 ${turnTab.className} ${turnButtonPlace === undefined ? "tw:invisible" : ""}`}
            ref={turnTabRef}
            style={{
              top: turnButtonPlace?.top ?? 0,
              ...turnTab.style,
            }}
          >
            <NoteButton
              className="tw:pointer-events-auto tw:whitespace-nowrap"
              fontSize={noteFontSize}
              onClick={() => {
                updateRow(turnFieldIndex, {
                  turnText: String(turn),
                });
              }}
              tabIndex={-1}
            >
              Set to #{turn}
            </NoteButton>
          </div>
        )}
      </div>
      <MenuPointer
        insideClassName="tw:bg-white"
        outlineClassName="tw:bg-game-line"
        side={side}
      />
    </div>
  );
}
