// The note popup of a card in a hand, which a tap on the card opens.

import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder } from "@hanabi-live/game";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { CardNote as CardNoteState } from "../types/CardNote.ts";
import type { CardNotes } from "./CardNote.tsx";
import { useCloseOnOutsideClick, useNoteFontSize } from "./hooks.ts";
import { Menu } from "./Menu.tsx";
import { newUiNoteRead } from "./newUiSlice.ts";
import { isHandCardBubbleBelow } from "./PossibleCardsBubble.tsx";
import { MENU_ICON_CLASS, MENU_ITEM_CLASS } from "./surfaces.ts";

/**
 * Opens and closes the note popup of a card in a hand. A tap anywhere else closes it. A tap on
 * another card then opens that card's popup. The container holds the card and its popup.
 */
export function useNotePopup(
  order: CardOrder,
  popupCard: CardOrder | undefined,
  onClosePopup: () => void,
): {
  readonly popupOpen: boolean;
  readonly popupSide: "above" | "below" | undefined;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
} {
  const popupOpen = popupCard === order;
  const containerRef = useRef<HTMLDivElement>(null);
  const setOpen = useCallback(
    (open: boolean) => {
      if (!open) {
        onClosePopup();
      }
    },
    [onClosePopup],
  );
  useCloseOnOutsideClick(popupOpen, containerRef, setOpen);

  // The popup goes on the side of the card where holding the card shows its notes: the other side
  // from its bubble of possible cards (see `CardNote`). The notes then show in the same place in
  // both ways. The side is set before the popup shows, so that it does not fade in on one side and
  // then move to the other.
  const [popupSide, setPopupSide] = useState<"above" | "below">();
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!popupOpen || container === null) {
      setPopupSide(undefined);
      return;
    }
    setPopupSide(isHandCardBubbleBelow(container) ? "above" : "below");
  }, [popupOpen]);

  return {
    popupOpen,
    popupSide,
    containerRef,
  };
}

/**
 * What the face of a card shows of its notes: whether it has any, and the text of the viewer's own
 * note, whose keywords change the face. The HTML of the notes also changes with the turn that a
 * replay shows, which does not change the face.
 */
export function getFaceNote(
  order: CardOrder,
  notes: CardNotes,
  ourNotes: readonly CardNoteState[],
): string | undefined {
  return notes.notesHtml.has(order) ? (ourNotes[order]?.text ?? "") : undefined;
}

/** Whether a card has a note popup: it has notes, or the viewer can write one. */
export function hasNotePopup(
  order: CardOrder,
  notes: CardNotes,
  onEditNote: ((order: CardOrder) => void) | undefined,
): boolean {
  return notes.notesHtml.has(order) || onEditNote !== undefined;
}

/**
 * The note popup of a card in a hand. It holds what a touch screen cannot do with hover or a
 * right-click: it shows the card's notes, and its button opens the box to type the viewer's note
 * in. The other things that a card does have gestures: a drag plays or discards it, and holding it
 * shows its holder's view of the hand and its bubble of possible cards.
 */
export function NotePopup({
  order,
  side,
  notes,
  onEditNote,
}: {
  readonly order: CardOrder;
  readonly side: "above" | "below";
  readonly notes: CardNotes;
  readonly onEditNote: ((order: CardOrder) => void) | undefined;
}): React.JSX.Element {
  const noteHtml = notes.notesHtml.get(order);
  const noteFontSize = useNoteFontSize();
  // Showing the note reads it.
  const unread = notes.unreadNotes.has(order);
  useEffect(() => {
    if (noteHtml !== undefined && unread) {
      store.dispatch(newUiNoteRead(order));
    }
  }, [noteHtml, unread, order]);
  // It is white, with the notes at the size of the card's tooltip, so that it looks like the
  // tooltip that hover and holding the card show, with a button added.
  return (
    <Menu
      align="center"
      className="tw:min-w-40 tw:whitespace-nowrap"
      color="paper"
      scrollIntoView
      side={side}
    >
      {noteHtml !== undefined && (
        <div
          className="tw:max-w-72 tw:px-2 tw:py-1 tw:text-card-ink tw:whitespace-normal"
          // The notes are already escaped, as for the card's tooltip (see `getNotesHtml`).
          dangerouslySetInnerHTML={{ __html: noteHtml }}
          style={{ fontSize: noteFontSize }}
        />
      )}
      {onEditNote !== undefined && (
        <button
          className={`tw:flex tw:items-center tw:gap-2.5 ${MENU_ITEM_CLASS} tw:bg-game-raised tw:text-game-text tw:enabled:hover:brightness-110`}
          onClick={() => {
            onEditNote(order);
          }}
          role="menuitem"
          type="button"
        >
          <i
            aria-hidden="true"
            className={`${MENU_ICON_CLASS} ${noteHtml === undefined ? "fa-note-sticky" : "fa-pencil"}`}
          />
          {noteHtml === undefined ? "Add note" : "Edit note"}
        </button>
      )}
    </Menu>
  );
}
