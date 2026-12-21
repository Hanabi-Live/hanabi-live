import type { CardOrder, GameMetadata, Variant } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import type { Draft } from "immer";
import { castDraft, produce } from "immer";
import { parseNote } from "../noteParse.ts";
import type { NoteAction } from "../types/actions.ts";
import type { AuthorNote } from "../types/AuthorNote.ts";
import type { NotesState } from "../types/NotesState.ts";

export const notesReducer = produce(notesReducerFunction, {} as NotesState);

function notesReducerFunction(
  notes: Draft<NotesState>,
  action: NoteAction,
  metadata: GameMetadata,
  playing: boolean,
  finished: boolean,
) {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  switch (action.type) {
    case "setEfficiencyModifier": {
      notes.efficiencyModifier = action.efficiencyModifier;
      break;
    }

    case "editNote": {
      const newNote = parseNote(variant, action.text);
      notes.ourNotes[action.order] = castDraft(newNote);

      // A spectator sees the notes of everyone, which include their own. The server does not send
      // our own note back to us, so replace it here, or add it if we had none.
      if (!playing) {
        upsertAuthorNote(notes, action.order, {
          username: metadata.ourUsername,
          text: action.text,
          spectator: true,
        });
      }

      break;
    }

    case "noteListPlayer": {
      setOurNotes(notes, variant, action.texts);
      break;
    }

    case "receiveNote": {
      upsertAuthorNote(notes, action.order, action.note);
      break;
    }

    case "noteList": {
      // Reset any existing notes.
      for (const i of notes.allNotes.keys()) {
        notes.allNotes[i] = [];
      }

      // Set the new notes.
      for (const { notes: noteTextList, spectator, username } of action.notes) {
        // If we are a spectator, copy our notes from the combined list.
        if (!playing && !finished && username === metadata.ourUsername) {
          setOurNotes(notes, variant, noteTextList);
        }

        for (const [order, text] of noteTextList.entries()) {
          const spectatorNotes = notes.allNotes[order];
          if (spectatorNotes !== undefined) {
            spectatorNotes.push({
              username,
              text,
              spectator,
            });
          }
        }
      }

      break;
    }
  }
}

/** Replaces the author's note on a card, or adds it if they had none. */
function upsertAuthorNote(
  notes: Draft<NotesState>,
  order: CardOrder,
  note: AuthorNote,
) {
  const cardNotes = notes.allNotes[order];
  const existing = cardNotes?.find(
    (cardNote) => cardNote.username === note.username,
  );
  if (existing !== undefined) {
    existing.text = note.text;
  } else if (cardNotes === undefined) {
    notes.allNotes[order] = [castDraft(note)];
  } else {
    cardNotes.push(castDraft(note));
  }
}

/** Sets our notes from their texts, by card order. */
function setOurNotes(
  notes: Draft<NotesState>,
  variant: Variant,
  texts: readonly string[],
) {
  for (const [order, text] of texts.entries()) {
    notes.ourNotes[order] = castDraft(parseNote(variant, text));
  }
}
