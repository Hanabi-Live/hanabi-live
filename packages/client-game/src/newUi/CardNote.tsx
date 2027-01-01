// The note on a card. Hovering over the card shows its notes, and a right-click edits the viewer's
// own note, as on the classic screen.

import { store } from "@hanabi-live/client-core/store.ts";
import {
  closeTooltip,
  openTooltipOnSide,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import type { CardOrder } from "@hanabi-live/game";
import { useEffect, useLayoutEffect, useRef } from "react";
import { RIGHT_MOUSE_BUTTON } from "../constants.ts";
import { NoteEditor } from "./NoteEditor.tsx";
import {
  getOpenPossibleCards,
  isHandCardBubbleBelow,
} from "./PossibleCardsBubble.tsx";
import { newUiNoteRead } from "./newUiSlice.ts";
import { getNoteSide } from "./useNoteBoxPosition.ts";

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
  // A right-click with Shift can come as both the right-click event and the release of the button
  // (see `onMouseUp`). The first of them acts, in whichever order they come.
  const shiftRightClickHandledRef = useRef(false);
  function handleRightClick(event: React.MouseEvent) {
    if (event.shiftKey) {
      if (shiftRightClickHandledRef.current) {
        shiftRightClickHandledRef.current = false;
        return;
      }
      shiftRightClickHandledRef.current = true;
    }
    onRightClickCard?.(event, order);
  }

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
              handleRightClick(event);
            }
      }
      // On some systems, the right-click event comes when the button goes down, before the press
      // moves the focus to the card. The press would then take the focus from the note box, which
      // closes it.
      onMouseDown={
        onRightClickCard === undefined
          ? undefined
          : (event) => {
              shiftRightClickHandledRef.current = false;
              if (event.button === RIGHT_MOUSE_BUTTON) {
                event.preventDefault();
              }
            }
      }
      // Firefox sends no right-click event to the page while Shift is held, and opens its own menu
      // instead. The shortcuts with Shift, such as "f", then act when the button comes up.
      onMouseUp={
        onRightClickCard === undefined
          ? undefined
          : (event) => {
              if (
                event.button === RIGHT_MOUSE_BUTTON
                && event.shiftKey
                && !(editing && event.target instanceof HTMLInputElement)
              ) {
                handleRightClick(event);
              }
            }
      }
      // Showing the note reads it.
      onPointerEnter={
        unread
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
