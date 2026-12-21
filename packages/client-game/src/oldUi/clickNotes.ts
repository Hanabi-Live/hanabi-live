import * as gameSession from "../gameSession.ts";
import { getOurNote } from "../notes.ts";
import {
  appendToNote,
  getRightClickNoteAction,
  prependTurnToNote,
} from "../noteShortcuts.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import * as notes from "./notes.ts";
import { globals } from "./UiGlobals.ts";

export function clickRightCheckAddNote(
  event: MouseEvent,
  card: HanabiCard,
  isSpeedrun: boolean,
): void {
  // Note hotkeys should only work in ongoing games.
  if (!notes.canEditNote(card)) {
    return;
  }

  const action = getRightClickNoteAction(event, isSpeedrun);
  const ourNote = getOurNote(card.order);
  switch (action?.type) {
    case "append": {
      const note = appendToNote(globals.variant, ourNote, action.text);
      if (note !== undefined) {
        card.setNote(note);
      }
      break;
    }

    case "repeatLast": {
      // Repeating no note would erase this one.
      const lastNote = gameSession.getLastNote();
      if (lastNote !== "") {
        card.setNote(lastNote);
      }
      break;
    }

    case "currentTurn": {
      // The turn that shows, counted from 1, as the "Turn" label shows it.
      const turnNum = globals.state.visibleState?.turn.turnNum ?? 0;
      const note = prependTurnToNote(globals.variant, ourNote, turnNum + 1);
      if (note !== undefined) {
        card.setNote(note);
      }
      break;
    }

    case "edit": {
      notes.openEditTooltip(card);
      break;
    }

    case undefined: {
      break;
    }
  }
}
