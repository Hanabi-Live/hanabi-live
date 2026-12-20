// The note on a card. Hovering over the card shows its notes, and a right-click edits the viewer's
// own note, as on the classic screen.

import type { LengthLimit } from "@hanabi-live/client-core/LengthCounter.tsx";
import {
  getLengthCounterPadding,
  LengthCounter,
  rejectTooLong,
} from "@hanabi-live/client-core/LengthCounter.tsx";
import type { TooltipSide } from "@hanabi-live/client-core/Tooltip.ts";
import {
  LARGE_TEXT_SCALE,
  FONT_SIZE_IN_EMS as TOOLTIP_FONT_SIZE_IN_EMS,
} from "@hanabi-live/client-core/Tooltip.ts";
import * as chat from "@hanabi-live/client-core/chatCompletion.ts";
import { getScreenScaleForWindow } from "@hanabi-live/client-core/screenScale.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import {
  closeTooltip,
  openTooltipOnSide,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { pixels } from "@hanabi-live/client-core/visibleEdge.ts";
import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RIGHT_MOUSE_BUTTON } from "../constants.ts";
import {
  currentState,
  currentVariant,
  getLastNote,
  getLastNoteTurn,
  setLastNote,
} from "../gameSession.ts";
import type { NoteSection } from "../noteSections.ts";
import {
  changeTurnSection,
  getEditedSections,
  joinNoteSections,
  readTypedSection,
  splitTypedTurn,
} from "../noteSections.ts";
import {
  appendToTurnSection,
  getRightClickNoteAction,
} from "../noteShortcuts.ts";
import * as notes from "../notes.ts";
import {
  getSideWithRoom,
  MENU_LAYER_CLASS,
  MenuPointer,
  useMenuFade,
} from "./Menu.tsx";
import {
  getOpenPossibleCards,
  isHandCardBubbleBelow,
} from "./PossibleCards.tsx";
import { onEscapeKey } from "./escapeKey.ts";
import { useWindowSize } from "./hooks.ts";
import { newUiNoteRead } from "./newUiSlice.ts";
import { RAISED_BUTTON_CLASS } from "./surfaces.ts";

/**
 * Where the "Set to" button goes: in a tab out of the left or the right side of the box to type a
 * note in, or inside the box.
 */
type TurnButtonSide = "left" | "right" | "inside";

/**
 * The tab of the "Set to" button. It is white and has the outline of the box, but not on the side
 * where it joins the box. There, it covers the box's outline, so that the box and the tab have one
 * outline. Without room for a tab, the button goes over the end of the row's text.
 */
function getTurnTab(side: TurnButtonSide): {
  readonly className: string;
  readonly style: React.CSSProperties;
} {
  const tab =
    "tw:border tw:border-solid tw:border-game-line tw:bg-white tw:p-1.5";
  switch (side) {
    case "left": {
      return {
        className: `${tab} tw:rounded-l-game-panel tw:border-r-0`,
        style: {
          right: "100%",
        },
      };
    }

    case "right": {
      return {
        className: `${tab} tw:rounded-r-game-panel tw:border-l-0`,
        style: {
          left: "100%",
        },
      };
    }

    case "inside": {
      return {
        className: "",
        style: {
          right: NOTE_EDITOR_PADDING,
        },
      };
    }
  }
}

/** The width of the box to type a note in, in CSS pixels. */
const NOTE_EDITOR_WIDTH = 260;

/** The least space between the box to type a note in and the edge of the window, in CSS pixels. */
const NOTE_EDITOR_WINDOW_MARGIN = 8;

/**
 * The gap between the box to type a note in and its card (`tw:mt-3` or `tw:mb-3`), in CSS pixels.
 */
const NOTE_EDITOR_GAP = 12;

/** The padding of the box to type a note in (`tw:p-1.5`), in CSS pixels. */
const NOTE_EDITOR_PADDING = 6;

/** The size of a turn's label beside its section, as a fraction of the size of the note's text. */
const TURN_LABEL_SCALE = 0.75;

const NOTE_EDITOR_SIDE_CLASS = {
  above: "tw:bottom-full tw:mb-3",
  below: "tw:top-full tw:mt-3",
} as const;

/**
 * The size of a note's text in the card tooltips, in the CSS pixels of the zoomed screen. The
 * tooltip is outside the zoomed screen, and its size comes from the page's text, which is smaller
 * in a smaller window. Use it for notes on the screen, so that they have the same size.
 */
export function useNoteFontSize(): number {
  const windowSize = useWindowSize();
  const screenScale = getScreenScaleForWindow(
    windowSize.width,
    windowSize.height,
  );
  return (
    (pixels(getComputedStyle(document.body).fontSize)
      * TOOLTIP_FONT_SIZE_IN_EMS
      * LARGE_TEXT_SCALE)
    / screenScale
  );
}

/**
 * Saves the note that a shortcut made, unless it is too long. The server cuts a note that is too
 * long, which would lose what the shortcut added at its end. The note box refuses such a note too.
 */
function setShortcutNote(order: CardOrder, note: string) {
  if (notes.NOTE_LENGTH_LIMIT.left(note) >= 0) {
    notes.set(order, note);
  }
}

/** The turn that shows, counted from 1. */
export function getShownTurn(): number {
  return (currentState().visibleState?.turn.turnNum ?? 0) + 1;
}

/** The current turn of the game, counted from 1, such as during an in-game replay. */
function getCurrentTurn(): number {
  return currentState().ongoingGame.turn.turnNum + 1;
}

/** The modifier keys that the note box reads as one press of Ctrl + Alt. */
const CTRL_ALT_KEYS: ReadonlySet<string> = new Set([
  "Alt",
  "AltGraph",
  "Control",
]);

/**
 * Applies a right-click on a card to its note. It returns the turn of the note box that opens, as a
 * plain right-click opens it on the turn that shows. Ctrl + Alt opens it on the current turn of the
 * game instead, such as during an in-game replay. Other keys held down write a common note at once,
 * such as "f" with Shift, and open no box.
 */
export function rightClickNote(
  event: React.MouseEvent,
  order: CardOrder,
): number | undefined {
  // Both a plain right-click and Ctrl + right-click (the way to edit a note with the speedrun
  // controls on the classic screen) edit the note, since a right-click does nothing else on this
  // screen.
  const action =
    getRightClickNoteAction(event, false)
    ?? getRightClickNoteAction(event, true);
  switch (action?.type) {
    case "append": {
      // The word goes in the section of the turn that shows.
      const note = appendToTurnSection(
        currentVariant(),
        notes.getOurNote(order),
        getShownTurn(),
        action.text,
      );
      if (note !== undefined) {
        setShortcutNote(order, note);
      }
      return undefined;
    }

    case "repeatLast": {
      // The note goes in the section of the turn that it was written on, or of the turn that shows
      // when it has no turn. The card keeps its other turns. Repeating no note would erase this
      // section.
      const lastNote = getLastNote();
      if (lastNote !== "") {
        setShortcutNote(
          order,
          changeTurnSection(
            notes.getOurNote(order),
            getLastNoteTurn() ?? getShownTurn(),
            () => lastNote,
          ),
        );
      }
      return undefined;
    }

    case "currentTurn": {
      return getCurrentTurn();
    }

    case "edit": {
      return getShownTurn();
    }

    case undefined: {
      return undefined;
    }
  }
}

/** The notes of the cards on the screen, and how the viewer edits them. */
export interface CardNotes {
  /** The notes that each card's tooltip shows, as HTML. Cards without notes are not in it. */
  readonly notesHtml: ReadonlyMap<CardOrder, string>;

  /** The cards whose notes someone else changed while we spectate, and that we have not read. */
  readonly unreadNotes: ReadonlySet<CardOrder>;

  /** The card whose note the viewer is typing. */
  readonly noteCard: CardOrder | undefined;

  /** The turn that the note box opened on, counted from 1. The note gets a section for it. */
  readonly noteTurn: number;

  /** Handles a right-click on a card, or is `undefined` when the viewer cannot write notes. */
  readonly onRightClickCard:
    ((event: React.MouseEvent, order: CardOrder) => void) | undefined;

  readonly onCloseNote: () => void;
}

/**
 * Wraps a card. It shows the card's notes on hover, and the box to type the viewer's note in while
 * the viewer edits it.
 */
export function CardNote({
  order,
  notes: cardNotes,
  possibleCards = false,
  touched = false,
  tapOpens = true,
  className = "",
  style,
  children,
}: {
  readonly order: CardOrder;
  readonly notes: CardNotes;
  /**
   * Whether the card shows its bubble of possible cards on hover (see `PossibleCardsBubble`). The
   * bubble takes the place of the note's tooltip while it shows.
   */
  readonly possibleCards?: boolean;
  /**
   * Whether a finger holds the card, which shows its notes until it lets go, as on the classic
   * screen. They go on the other side of the card from its bubble of possible cards.
   */
  readonly touched?: boolean;
  /**
   * Whether a tap on a touch screen shows the notes. A card in a hand opens its note popup instead,
   * which shows them at its top.
   */
  readonly tapOpens?: boolean;
  readonly className?: string;
  readonly style?: React.CSSProperties;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const { onRightClickCard } = cardNotes;
  const editing = cardNotes.noteCard === order;
  const noteHtml = cardNotes.notesHtml.get(order) ?? "";
  const touchNoteShown = touched && !editing && noteHtml !== "";
  const anchorRef = useRef<HTMLDivElement>(null);
  const tooltip = tooltipRefHtml(
    editing || (possibleCards && !touchNoteShown) ? "" : noteHtml,
    // The arrow points at the card, which can be raised in its slot, such as when it is clued.
    {
      instant: true,
      target: "[data-card-face]",
      tapOpens,
      side: getNoteSide,
    },
  );
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!touchNoteShown || anchor === null) {
      return undefined;
    }

    // The bubble takes its place after this render, so the note waits a frame to go clear of it.
    const frame = requestAnimationFrame(() => {
      const face = anchor.querySelector("[data-card-face]");
      openTooltipOnSide(
        anchor,
        isHandCardBubbleBelow(anchor) ? "top" : "bottom",
        face === null ? undefined : getOpenPossibleCards(face),
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      closeTooltip(anchor);
    };
  }, [touchNoteShown]);
  // Showing the note reads it.
  const unread = cardNotes.unreadNotes.has(order);
  useEffect(() => {
    if (touchNoteShown && unread) {
      store.dispatch(newUiNoteRead(order));
    }
  }, [touchNoteShown, unread, order]);

  return (
    // The note box shows above the clue buttons of the other hands (`tw:z-20`) and above a clue
    // menu (`tw:z-30`), which can open over the box when the player's turn starts.
    <div
      className={`tw:relative ${editing ? "tw:z-40" : ""} ${className}`}
      data-card-note
      onContextMenu={
        onRightClickCard === undefined
          ? undefined
          : (event) => {
              // A right-click in the box leaves it open.
              if (editing && event.target instanceof HTMLInputElement) {
                return;
              }
              event.preventDefault();
              onRightClickCard(event, order);
            }
      }
      // On some systems, the right-click event comes when the button goes down, before the press
      // moves the focus to the card. The press would then take the focus from the note box, which
      // closes it.
      onMouseDown={
        onRightClickCard === undefined
          ? undefined
          : (event) => {
              if (event.button === RIGHT_MOUSE_BUTTON) {
                event.preventDefault();
              }
            }
      }
      // Showing the note reads it.
      onPointerEnter={
        cardNotes.unreadNotes.has(order)
          ? () => {
              store.dispatch(newUiNoteRead(order));
            }
          : undefined
      }
      // While the box is open, it shows the note instead. The note opens at once, as on the classic
      // screen, so that players can read the notes by moving the pointer along a hand.
      ref={(element) => {
        anchorRef.current = element;
        return tooltip(element);
      }}
      style={style}
    >
      {children}
      {editing && (
        <NoteEditor
          onClose={cardNotes.onCloseNote}
          order={order}
          turn={cardNotes.noteTurn}
        />
      )}
    </div>
  );
}

/**
 * The side of a card that its note goes on. A card in a hand shows it on the same side as its
 * bubble of possible cards, so that the viewer looks in one place for what they know about the
 * card. Other cards have no bubble, so their notes go on the top, as other tooltips do.
 */
function getNoteSide(anchor: HTMLElement): TooltipSide {
  return anchor.closest("[data-hand]") !== null && isHandCardBubbleBelow(anchor)
    ? "bottom"
    : "top";
}

/** The closest element around an element that scrolls up and down, such as the hands on a phone. */
function getScrollArea(element: HTMLElement): HTMLElement | undefined {
  for (
    let ancestor = element.parentElement;
    ancestor !== null;
    ancestor = ancestor.parentElement
  ) {
    const { overflowY } = getComputedStyle(ancestor);
    if (overflowY === "auto" || overflowY === "scroll") {
      return ancestor;
    }
  }
  return undefined;
}

/** The most digits in the turn of a row of the note box. */
const MAX_TURN_DIGITS = 3;

/** A row of the note box: a section of the note while the player edits it. */
interface NoteRow {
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

/**
 * Whether an arrow key is pressed with no modifier key, which would select text or move by word.
 */
function isPlainArrow(event: React.KeyboardEvent): boolean {
  return !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
}

/** Whether the caret of an input is at a position, with no text selected. */
function isCaretAt(input: HTMLInputElement, position: number): boolean {
  return input.selectionStart === position && input.selectionEnd === position;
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

/**
 * The box to type a note in, beside its card, with a pointer at the card. It goes on the same side
 * as the card's note tooltip, so that the note does not jump to the other side of the card when the
 * player edits it. It goes on the other side when there is no room, so that the player can see what
 * they type. Enter saves the note. Escape, or a click elsewhere, closes the box without saving it,
 * as on the classic screen.
 */
function NoteEditor({
  order,
  turn: openTurn,
  onClose,
}: {
  readonly order: CardOrder;
  /** The turn that the box opened on, counted from 1. The note gets a section for it. */
  readonly turn: number;
  readonly onClose: () => void;
}): React.JSX.Element {
  // A tap on Ctrl + Alt moves the box to another turn.
  const [turn, setTurn] = useState(openTurn);
  const layerRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // The box is centered on its card, but moves sideways to stay in the window, such as for a play
  // stack at the edge of the screen. It moves again when the window changes size.
  const windowSize = useWindowSize();
  const noteFontSize = useNoteFontSize();
  const [shift, setShift] = useState(0);
  const [side, setSide] = useState<"above" | "below">("above");

  // The box also moves when what scrolls around it changes size, which can happen a frame after the
  // window changes size, such as when the hands on a phone fit themselves to the new width.
  const [layoutChanges, setLayoutChanges] = useState(0);
  useEffect(() => {
    const scrollArea = getScrollArea(boxRef.current!);
    if (scrollArea === undefined) {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      setLayoutChanges((count) => count + 1);
    });
    observer.observe(scrollArea);
    for (const child of scrollArea.children) {
      observer.observe(child);
    }
    return () => {
      observer.disconnect();
    };
  }, [windowSize]);

  useLayoutEffect(() => {
    const box = boxRef.current!;
    const card = layerRef.current!.parentElement!;
    // The card can be out of view, such as in the hands that scroll on a phone after the window
    // becomes smaller. It scrolls into view first, so that the box goes on the side with room.
    card.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    const rect = box.getBoundingClientRect();
    // The screen's scale comes from the box itself. The scale that "screenScale.ts" keeps is set
    // after this runs when the window changes size.
    const scale = rect.width / NOTE_EDITOR_WIDTH;

    // The box goes on the side of the note's tooltip if it fits there.
    const nextSide = getSideWithRoom(
      card,
      getNoteSide(card) === "top" ? "above" : "below",
      rect.height + (NOTE_EDITOR_GAP + NOTE_EDITOR_WINDOW_MARGIN) * scale,
    );
    // The box is still on the old side, so it does not move or scroll until it renders on the new
    // side. Otherwise, when neither side has room, the scroll to the box on the old side gives the
    // old side more room, and the box goes back and forth between the sides forever.
    if (nextSide !== side) {
      setSide(nextSide);
      return;
    }

    // Where the box is without its shift, in the window's pixels.
    const left = rect.left - shift * scale;
    const right = rect.right - shift * scale;
    const tooFarLeft = NOTE_EDITOR_WINDOW_MARGIN - left;
    const tooFarRight = right - (windowSize.width - NOTE_EDITOR_WINDOW_MARGIN);
    let next = 0;
    if (tooFarLeft > 0) {
      next = tooFarLeft / scale;
    } else if (tooFarRight > 0) {
      next = -tooFarRight / scale;
    }
    if (Math.abs(next - shift) >= 1) {
      setShift(next);
    }

    // The box can still reach past the area, such as when the area is short.
    box.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }, [windowSize, shift, side, layoutChanges]);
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
  const focusedInputRef = useRef<HTMLInputElement | null>(null);
  const newRowButtonRef = useRef<HTMLButtonElement>(null);
  // The row whose turn field has the focus. Beside it, a button sets its turn to the turn that the
  // box opened on, such as a turn of a replay.
  const [turnFieldIndex, setTurnFieldIndex] = useState<number>();
  const turnTabRef = useRef<HTMLDivElement>(null);
  const [turnButtonPlace, setTurnButtonPlace] = useState<{
    readonly top: number;
    readonly side: TurnButtonSide;
  }>();
  const turnFieldRow =
    turnFieldIndex === undefined ? undefined : rows[turnFieldIndex];
  const showTurnButton =
    turnFieldRow !== undefined && getRowTurn(turnFieldRow) !== turn;

  // The button goes in a tab out of the left side of the box, beside the turn field. The tab goes
  // on the right side when the window has no room on the left, such as for a card at the left of a
  // tablet. On a phone, where neither side has room, the button goes over the end of the row's
  // text.
  useLayoutEffect(() => {
    if (!showTurnButton || turnFieldIndex === undefined) {
      setTurnButtonPlace(undefined);
      return;
    }
    const field = turnInputRefs.current[turnFieldIndex]?.parentElement;
    const tab = turnTabRef.current;
    if (field === null || field === undefined || tab === null) {
      return;
    }
    const top = field.offsetTop + field.offsetHeight / 2;
    const box = boxRef.current!.getBoundingClientRect();
    const tabWidth = (tab.offsetWidth * box.width) / NOTE_EDITOR_WIDTH;
    let buttonSide: TurnButtonSide = "inside";
    if (box.left - tabWidth >= NOTE_EDITOR_WINDOW_MARGIN) {
      buttonSide = "left";
    } else if (
      box.right + tabWidth
      <= windowSize.width - NOTE_EDITOR_WINDOW_MARGIN
    ) {
      buttonSide = "right";
    }
    if (turnButtonPlace?.top !== top || turnButtonPlace.side !== buttonSide) {
      setTurnButtonPlace({
        top,
        side: buttonSide,
      });
    }
  }, [
    showTurnButton,
    turnFieldIndex,
    rows,
    windowSize,
    shift,
    layoutChanges,
    turnButtonPlace,
  ]);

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

  /**
   * Puts the caret at the end of the text of a row, where the player goes on typing. The browser
   * would select all of it on a Tab. A copied text is selected, so that typing replaces it.
   */
  function focusText(input: HTMLInputElement | null | undefined) {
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

  useEffect(() => {
    if (turnFocus !== undefined) {
      turnInputRefs.current[turnFocus.index]?.focus();
    }
  }, [turnFocus]);

  // The button of the box is not a text box, so Escape on it would close the menu under the box
  // (see "escapeKey.ts"). The text boxes close the box themselves.
  useEffect(() => onEscapeKey(onClose), [onClose]);

  // It fades in and out as a menu does.
  useMenuFade(layerRef, side);

  // The pointer stays at the middle of the card when the box moves sideways.
  return (
    <div className={MENU_LAYER_CLASS} data-note-editor ref={layerRef}>
      <div
        className={`tw:absolute tw:left-1/2 tw:-translate-x-1/2 ${NOTE_EDITOR_SIDE_CLASS[side]} tw:rounded-game-panel tw:bg-white tw:p-1.5 tw:shadow-lg tw:ring-1 tw:ring-game-line`}
        onKeyDownCapture={onKeyDownCapture}
        onKeyUpCapture={onKeyUpCapture}
        ref={boxRef}
        style={{
          width: NOTE_EDITOR_WIDTH,
          marginLeft: shift,
        }}
      >
        <div className="tw:grid tw:grid-cols-[auto_1fr] tw:items-center tw:gap-x-1.5">
          {rows.map((row, index) => {
            const focused = index === focusedIndex;
            const limit = getLimit(index);
            const rowTurn = getRowTurn(row);
            return (
              <Fragment key={row.id}>
                {/* The "#" and the number are one field: a press anywhere on it edits the turn.
                    A thin ring shows on a hover. While the player types in it, the field turns
                    yellow and has the focus ring, as the text does. It is not a label, since the
                    site's rules give labels a margin. */}
                <span
                  className={`tw:flex tw:cursor-text tw:items-baseline tw:rounded-game-control tw:px-1.5 tw:py-1 tw:tabular-nums tw:hover:text-card-ink tw:not-focus-within:hover:ring-1 tw:not-focus-within:hover:ring-current/40 tw:focus-within:bg-card-note tw:focus-within:text-card-ink tw:focus-within:ring-2 tw:focus-within:ring-focus ${rowTurn === turn ? "tw:font-bold tw:text-card-ink" : "tw:text-card-ink/60"}`}
                  onMouseDown={(event) => {
                    const input = turnInputRefs.current[index];
                    if (
                      input === null
                      || input === undefined
                      || event.target === input
                    ) {
                      return;
                    }

                    event.preventDefault();
                    input.focus();
                    input.select();
                  }}
                  style={{ fontSize: noteFontSize * TURN_LABEL_SCALE }}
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
                      setTurnFieldIndex(undefined);
                      closeOnBlur(event);
                    }}
                    onChange={(event) => {
                      updateRow(index, {
                        turnText: event.currentTarget.value.replaceAll(
                          /\D/gu,
                          "",
                        ),
                      });
                    }}
                    onFocus={() => {
                      setTurnFieldIndex(moveToRow(index));
                    }}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      const { key } = event;
                      // Right from the end of the turn goes to the start of the row's text.
                      if (
                        key === "ArrowRight"
                        && isPlainArrow(event)
                        && isCaretAt(
                          event.currentTarget,
                          event.currentTarget.value.length,
                        )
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
                          turnText: String(
                            Math.max(1, (rowTurn ?? turn) + step),
                          ),
                        });
                        return;
                      }
                      if (key === "Escape") {
                        onClose();
                        return;
                      }
                      // Enter and Tab go on to the row's text, since a row with no text saves
                      // nothing. Shift + Tab goes back to the text of the row before.
                      let textIndex = -1;
                      if (
                        key === "Enter"
                        || (key === "Tab" && !event.shiftKey)
                      ) {
                        textIndex = index;
                      } else if (key === "Tab") {
                        textIndex = index - 1;
                      }
                      if (textIndex < 0) {
                        return;
                      }
                      event.preventDefault();
                      focusText(inputRefs.current[textIndex]);
                    }}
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
                    onBlur={closeOnBlur}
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
                    onKeyDown={(event) => {
                      // The game's hotkeys do not apply while the player types.
                      event.stopPropagation();
                      const input = event.currentTarget;
                      const { key } = event;

                      // Left from the start of the text goes to the end of the row's turn.
                      if (
                        key === "ArrowLeft"
                        && isPlainArrow(event)
                        && isCaretAt(input, 0)
                      ) {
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

                      // Tab completes a name or an emote. When there is nothing to complete, it
                      // moves to the next field, and Shift + Tab to the one before, as in a form.
                      if (key === "Tab") {
                        if (!chat.canCompleteFinalWord(input, row.text)) {
                          return;
                        }
                        event.preventDefault();
                        updateRow(index, {
                          text: chat.completeFinalWord(
                            input,
                            row.text,
                            event.shiftKey,
                          ),
                        });
                        return;
                      }

                      if (key === "Escape") {
                        onClose();
                        return;
                      }

                      // Only Enter saves the note.
                      if (key === "Enter") {
                        save(index);
                      }
                    }}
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
                      fontSize: noteFontSize,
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
              </Fragment>
            );
          })}
          {/* The button goes under the texts, beside no turn. */}
          <span />
          <button
            className={`tw:mt-1.5 tw:mb-1 tw:flex tw:cursor-pointer tw:items-center tw:gap-[0.4em] tw:justify-self-start tw:rounded-game-control tw:border-0 tw:bg-game-raised tw:px-[0.8em] tw:py-[0.35em] tw:font-semibold tw:text-game-text tw:hover:brightness-110 ${RAISED_BUTTON_CLASS}`}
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
            // A press keeps the focus where it is, so that the box does not close.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            ref={newRowButtonRef}
            style={{ fontSize: noteFontSize * TURN_LABEL_SCALE }}
            type="button"
          >
            <i aria-hidden="true" className="fas fa-plus" />
            Add turn
          </button>
        </div>
        {showTurnButton && turnFieldIndex !== undefined && (
          // Until the tab is measured, it is a hidden tab on the left.
          <div
            className={`tw:absolute tw:-translate-y-1/2 ${getTurnTab(turnButtonPlace?.side ?? "left").className} ${turnButtonPlace === undefined ? "tw:invisible" : ""}`}
            ref={turnTabRef}
            style={{
              top: turnButtonPlace?.top ?? 0,
              ...getTurnTab(turnButtonPlace?.side ?? "left").style,
            }}
          >
            <button
              className={`tw:flex tw:cursor-pointer tw:items-center tw:rounded-game-control tw:border-0 tw:bg-game-raised tw:px-[0.8em] tw:py-[0.35em] tw:font-semibold tw:whitespace-nowrap tw:text-game-text tw:hover:brightness-110 ${RAISED_BUTTON_CLASS}`}
              onClick={() => {
                updateRow(turnFieldIndex, {
                  turnText: String(turn),
                });
              }}
              // A press keeps the focus in the turn field, so that the box does not close.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              style={{ fontSize: noteFontSize * TURN_LABEL_SCALE }}
              tabIndex={-1}
              type="button"
            >
              Set to #{turn}
            </button>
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
