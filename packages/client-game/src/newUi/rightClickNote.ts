// What a right-click on a card does to the viewer's note on it.

import type { CardOrder } from "@hanabi-live/game";
import {
  currentState,
  currentVariant,
  getLastNote,
  getLastNoteTurn,
} from "../gameSession.ts";
import { changeTurnSection } from "../noteSections.ts";
import {
  appendToTurnSection,
  getRightClickNoteAction,
} from "../noteShortcuts.ts";
import * as notes from "../notes.ts";

/** The turn that shows, counted from 1. */
export function getShownTurn(): number {
  return (currentState().visibleState?.turn.turnNum ?? 0) + 1;
}

/** The current turn of the game, counted from 1, such as during an in-game replay. */
export function getCurrentTurn(): number {
  return currentState().ongoingGame.turn.turnNum + 1;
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
