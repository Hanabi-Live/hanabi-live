// The classic screen's note tooltips and note editing. What both game screens use is in
// "../notes.ts".

import {
  mountLengthCounter,
  rejectTooLong,
} from "@hanabi-live/client-core/LengthCounter.tsx";
import * as chat from "@hanabi-live/client-core/chatCompletion.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import type { CardOrder } from "@hanabi-live/game";
import { ReadonlySet } from "complete-common";
import type { Root } from "react-dom/client";
import { takesNote } from "../cardOrders.ts";
import { NOTE_SEPARATOR } from "../noteSections.ts";
import {
  getOurNote,
  getShownNoteHtml,
  NOTE_LENGTH_LIMIT,
  savedNote,
  set,
} from "../notes.ts";
import type { State } from "../types/State.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import { globals } from "./UiGlobals.ts";
import { getCardOrStackBase } from "./getCardOrStackBase.ts";
import type { GameTooltipName } from "./tooltips.ts";
import * as tooltips from "./tooltips.ts";

const CLOSE_NOTE_KEYS = new ReadonlySet(["Enter", "Escape"]);
const META_KEYS = new ReadonlySet(["Alt", "Control", "Shift"]);

/** The keys that remove the separator that editing adds, when they are the first key pressed. */
const REMOVE_PIPE_KEYS = new ReadonlySet([
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "Backspace",
  "Delete",
  "End",
  "Home",
]);

/** The character counter of the note that is being edited, and the tooltip that shows it. */
let noteCounter:
  { readonly tooltip: GameTooltipName; readonly root: Root } | undefined;

/**
 * Removes the character counter when its tooltip shows other content. (It stays while the tooltip
 * fades out.)
 */
function unmountNoteCounter(tooltip?: GameTooltipName) {
  if (
    noteCounter === undefined
    || (tooltip !== undefined && noteCounter.tooltip !== tooltip)
  ) {
    return;
  }

  noteCounter.root.unmount();
  noteCounter = undefined;
}

/** Draws on the classic screen's cards each change to our notes. */
export function onOurNotesChanged(
  ourNotes: State["notes"]["ourNotes"],
  previousNotes: State["notes"]["ourNotes"] | undefined,
): void {
  if (previousNotes === undefined) {
    return;
  }

  for (const [order, note] of ourNotes.entries()) {
    if (note === previousNotes[order]) {
      continue;
    }

    const card = getCardOrStackBase(order as CardOrder);
    if (card === undefined) {
      continue;
    }

    card.drawNote();
    card.setRaiseAndShadowOffset();
  }
}

export function update(card: HanabiCard, text: string): void {
  // Update the tooltip if it still needs to be shown.
  if (text === "" || globals.activeHover !== card) {
    tooltips.close(card.tooltipName);
  } else {
    tooltips.setEditingNote(undefined);
    show(card);
  }

  // Update the card indicator.
  const visibleOld = card.noteIndicator.visible();
  const visibleNew =
    text !== ""
    // A spectator also sees the notes of the other people on the card.
    || (!globals.state.playing && card.shouldShowNoteIndicator());
  if (visibleOld === visibleNew) {
    return;
  }

  card.noteIndicator.visible(visibleNew);
  globals.layers.card.batchDraw();
}

/** Open the tooltip for this card. */
export function show(card: HanabiCard): void {
  const tooltip = card.tooltipName;

  // Use the on-screen bounds so that cards in rotated hands are measured correctly.
  tooltips.setPosition(tooltip, card.getClientRect({}));

  // Update the tooltip content.
  unmountNoteCounter(tooltip);
  const note = getShownNoteHtml(card.order);
  // Players wrote the notes, so they are in the larger text.
  let shownNote =
    note === "" ? "" : `<div class="large-tooltip-text">${note}</div>`;
  // A card in the hole of a "Throw It in a Hole" variant is on the play stacks, but its suit can be
  // unknown.
  const suitDescription =
    card.state.location === "playStack"
      ? card.suitDescriptionNote()
      : undefined;
  if (suitDescription !== undefined) {
    // A line separates the notes from the description of the suit.
    shownNote =
      shownNote === ""
        ? suitDescription
        : `${shownNote}<div class="tw:mt-2 tw:border-t tw:border-border tw:pt-2">${suitDescription}</div>`;
  }
  tooltips.setContent(tooltip, shownNote);
  tooltips.open(tooltip);
}

/** Whether we can write a note on the card. */
export function canEditNote(card: HanabiCard): boolean {
  // Do not edit any notes in dedicated replays.
  return !globals.state.finished && takesNote(card.order, globals.variant);
}

export function openEditTooltip(card: HanabiCard, isDesktop = true): void {
  if (!canEditNote(card)) {
    return;
  }

  // If a note tooltip is open on a card and we right-click on the card again, the "focusout"
  // handler will automatically close the tooltip, but then this code will run and immediately
  // re-open the tooltip. Detect if this is happening and do nothing. The "focusout" event does not
  // fire on mobile, therefore we only check for desktop clients.
  const tooltip = card.tooltipName;
  if (isDesktop && tooltips.isClosing(tooltip)) {
    return;
  }

  show(card);

  tooltips.setEditingNote(tooltip);
  const note = getOurNote(card.order);

  const input = document.createElement("input");
  input.setAttribute("id", `tooltip-${card.tooltipName}-input`);
  input.setAttribute("type", "text");
  input.setAttribute("value", note);
  input.setAttribute("autocomplete", "off");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("autocorrect", "off");
  input.setAttribute("autocapitalize", "off");

  // The counter is positioned in the input's container.
  const counterId = `tooltip-${card.tooltipName}-length-counter`;
  tooltips.setContent(
    tooltip,
    `<div class="large-tooltip-text"><span class="tw:relative tw:inline-block">${input.outerHTML}<span id="${counterId}"></span></span></div>`,
  );

  // A card without a note has an empty tooltip, which "show" leaves closed.
  tooltips.open(tooltip);

  const inputElement = getHtmlElement(
    `#tooltip-${card.tooltipName}-input`,
    HTMLInputElement,
  );
  unmountNoteCounter();
  noteCounter = {
    tooltip,
    root: mountLengthCounter(
      getHtmlElement(`#${counterId}`),
      inputElement,
      NOTE_LENGTH_LIMIT,
    ),
  };

  let shouldRemovePipe = true;
  inputElement.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const { key } = event;

    // Only check the first time if the key is a special one.
    if (!META_KEYS.has(key)) {
      if (shouldRemovePipe && REMOVE_PIPE_KEYS.has(key)) {
        // Restore the old note, removing the pipe.
        if (key !== "Home") {
          event.preventDefault();
        }
        inputElement.value = note;
      }
      shouldRemovePipe = false;
    }

    if (key === "Tab") {
      event.preventDefault();
      inputElement.value = chat.completeFinalWord(
        inputElement,
        inputElement.value,
        event.shiftKey,
      );
      return;
    }

    if (!CLOSE_NOTE_KEYS.has(key)) {
      return;
    }

    let newNote: string;
    if (key === "Escape") {
      // If Escape is pressed, use the existing note, if any.
      newNote = getOurNote(card.order);
    } else {
      // If Enter is pressed, get the value of the input box.
      const val = inputElement.value;

      // Keep a note that is too long open, so that the player can shorten it.
      if (rejectTooLong(inputElement, val, NOTE_LENGTH_LIMIT)) {
        return;
      }

      newNote = savedNote(val);
      set(card.order, newNote);
    }

    update(card, newNote);
  });

  // Reset the tab-complete variables after we have typed a new character.
  inputElement.addEventListener("keypress", () => {
    chat.tabResetAutoCompleteList();
  });

  inputElement.addEventListener("input", (event) => {
    const text = inputElement.value;

    // Check for emoji substitution.
    const newText = chat.substituteEmoji(text);
    if (newText === undefined) {
      return;
    }

    inputElement.value = newText;
    event.preventDefault();
  });

  // Automatically add a pipe to a non-empty note input box when it is focused.
  inputElement.addEventListener("focus", () => {
    const oldNote = inputElement.value;

    let newNote = oldNote;
    if (oldNote !== "" && !oldNote.endsWith(NOTE_SEPARATOR)) {
      newNote += NOTE_SEPARATOR;
    }
    if (newNote !== oldNote) {
      inputElement.value = newNote;
    }

    chat.tabResetAutoCompleteList();
  });

  // Remove the pipe if the user clicks with the mouse buttons.
  inputElement.addEventListener("mousedown", () => {
    if (!shouldRemovePipe) {
      return;
    }

    inputElement.value = note;
    shouldRemovePipe = false;
  });

  // Automatically focus the new text input box. (This will not work properly with the speedrun
  // controls unless we put it in a callback.)
  requestAnimationFrame(() => {
    inputElement.focus();

    // Automatically close the tooltip if we click elsewhere on the screen.
    inputElement.addEventListener("focusout", () => {
      chat.tabResetAutoCompleteList();
      tooltips.close(tooltip);
    });
  });

  // On mobile, if the focus event is wrapped in a callback then it will not trigger the keyboard to
  // open (due to security restrictions where only user inputs can trigger certain things).
  inputElement.focus();
}

/**
 * We just got a list of a bunch of notes, so show the note indicator for currently-visible cards.
 */
export function setAllCardIndicators(): void {
  // We iterate through the whole deck instead of using the index of the last drawn card to avoid
  // race conditions where we can get the notes before all of the game's actions are applied.
  for (const card of globals.deck) {
    card.setNoteIndicator();
  }
  for (const stackBase of globals.stackBases) {
    stackBase.setNoteIndicator();
  }
}
