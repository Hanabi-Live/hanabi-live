// Users can right-click cards to record information on them. This file holds what both game screens
// use. The classic screen draws and edits notes in "oldUi/notes.ts".

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import type { LengthLimit } from "@hanabi-live/client-core/LengthCounter.tsx";
import { countCharacters } from "@hanabi-live/client-core/LengthCounter.tsx";
import * as chat from "@hanabi-live/client-core/chatCompletion.ts";
import { chatTextHtml } from "@hanabi-live/client-core/chatText.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import { ReadonlySet, trimSuffix } from "complete-common";
import { currentState, currentVariant } from "./gameSession.ts";
import { gameUpdated } from "./gameSlice.ts";
import { checkOurNote } from "./noteCheckImpossibility.ts";
import { normalizeNote } from "./noteNormalize.ts";

/** The keys that remove the separator that editing adds, when they are the first key pressed. */
export const REMOVE_PIPE_KEYS = new ReadonlySet([
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "Backspace",
  "Delete",
  "End",
  "Home",
]);
/** The separator that editing adds after a note, so that the player can add to it. */
export const NOTE_SEPARATOR = " | ";

export const NOTE_LENGTH_LIMIT = {
  max: MAX_NOTE_LENGTH,
  left: (text) => MAX_NOTE_LENGTH - countCharacters(savedNote(text)),
  tooLongText: "Note is too long.",
} as const satisfies LengthLimit;

/**
 * The note that the text of a note input saves. It writes card identities with the suit before the
 * rank and a space after each comma, such as "1r,y1" to "r1, y1".
 */
export function savedNote(text: string): string {
  const note = trimSuffix(text, NOTE_SEPARATOR);
  return normalizeNote(currentVariant(), chat.substituteEmoji(note) ?? note);
}

function prepareContent(rawNote: string): string {
  return chatTextHtml(rawNote);
}

/** Get the contents of the note tooltip. */
function get(order: CardOrder, our: boolean, process = false) {
  const state = currentState();
  // If the calling function specifically wants our note or we are a player in an ongoing game,
  // return our note.
  // eslint-disable-next-line func-style
  const processFunc = (text: string) => (process ? prepareContent(text) : text);
  if (our || state.playing) {
    return processFunc(state.notes.ourNotes[order]?.text ?? "");
  }

  // Build a string that shows the combined notes from the players & spectators.
  let content = "";
  const noteObjectArray = state.notes.allNotes[order] ?? [];
  let firstSpectator = false;
  for (const noteObject of noteObjectArray) {
    const text = processFunc(noteObject.text);
    const { spectator } = noteObject;
    if (noteObject.text === "") {
      continue;
    }

    if (!firstSpectator && spectator) {
      firstSpectator = true;
      if (content !== "") {
        content = `<div class='note-title'><span>Players</span></div>${content}`;
      }
      content += "<div class='note-title'><span>Spectators</span></div>";
    }
    content += `<strong>${escapeHtml(noteObject.username)}:</strong> ${text}<br />`;
  }

  content = trimSuffix(content, "<br />");

  return content;
}

/** The viewer's own note on a card. */
export function getOurNote(order: CardOrder): string {
  return get(order, true);
}

/**
 * The HTML of the notes that the tooltip of a card shows: the viewer's own note when they play in
 * the game, and otherwise the notes of every player and spectator.
 */
export function getShownNoteHtml(order: CardOrder): string {
  return get(order, false, true);
}

/**
 * A note has been updated, so:
 * 1) Send the new note to the server.
 * 2) Dispatch an event with the updated note.
 * 3) Warn when the note names an identity that the card cannot be.
 */
export function set(order: CardOrder, text: string): void {
  const state = currentState();
  const oldNote = state.notes.ourNotes[order]!.text;

  // Send the note to the server.
  if (text !== oldNote && !state.finished) {
    lobbyGlobals.connection.send("note", {
      tableId: getJoinedTableId(),
      order,
      text,
    });
  }

  store.dispatch(
    gameUpdated({
      type: "editNote",
      order,
      text,
    }),
  );

  // The classic screen draws the note on its card (see "oldUi/notes.ts").
  checkOurNote(order);
}
