// Click functions for the HanabiCard object.

import { isCardDiscarded, isCardPlayed } from "@hanabi-live/game";
import type Konva from "konva";
import * as modals from "../../modals.ts";
import { store } from "../../store.ts";
import { movesInHypothetical } from "../controlsHypothetical.ts";
import { canDrawArrow } from "../highlightArrow.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import { globals } from "./UiGlobals.ts";
import * as arrows from "./arrows.ts";
import { clickRightCheckAddNote } from "./clickNotes.ts";
import {
  LEFT_MOUSE_BUTTON,
  MIDDLE_MOUSE_BUTTON,
  RIGHT_MOUSE_BUTTON,
} from "./constants.ts";
import * as notes from "./notes.ts";
import * as replay from "./replay.ts";

export function HanabiCardClick(
  this: HanabiCard,
  event: Konva.KonvaEventObject<MouseEvent>,
): void {
  // Speedrunning overrides the normal card clicking behavior. (But only use the speedrunning
  // behavior if we are an active player.)
  if (
    (globals.options.speedrun
      || store.getState().session.settings.speedrunFeatures)
    && globals.state.playing
  ) {
    return;
  }

  // Disable all click events if the card is tweening.
  if (this.tweening) {
    return;
  }

  const mouseEvent = event.evt;

  switch (mouseEvent.button) {
    case LEFT_MOUSE_BUTTON: {
      clickLeft(this, mouseEvent);
      break;
    }

    case MIDDLE_MOUSE_BUTTON: {
      clickMiddle(this, mouseEvent);
      break;
    }

    case RIGHT_MOUSE_BUTTON: {
      clickRight(this, mouseEvent);
      break;
    }

    default: {
      break;
    }
  }
}

function clickLeft(card: HanabiCard, event: MouseEvent) {
  // The "Empathy" feature is handled elsewhere, so we do not have to worry about it here.

  // If we are in "edit cards" mode, left clicking a card morphs it.
  if (
    globals.elements.editCardsCheckbox !== undefined
    && globals.elements.editCardsCheckbox.checked
    && globals.state.replay.hypothetical !== undefined
  ) {
    clickMorph(card);
    return;
  }

  // A Ctrl + left-click also opens the node tooltip, since on some mac devices, right-click is not
  // available.
  if (
    event.ctrlKey
    && !event.shiftKey
    && !event.altKey
    && !event.metaKey
    && !globals.state.finished
  ) {
    notes.openEditTooltip(card);
    return;
  }

  if (
    event.ctrlKey // No actions in this function use modifiers other than alt.
    || event.shiftKey
    || event.metaKey
    || card.isStackBase  // Disable clicking on the stack base
    // No replay actions should happen in a hypothetical.
    || globals.state.replay.hypothetical !== undefined
  ) {
    return;
  }

  if (event.altKey) {
    // Alt + clicking a card goes to the turn it was drawn. (We want to go to the turn before it is
    // drawn, tween the card being drawn, and then indicate the card.)
    if (card.state.segmentDrawn === undefined) {
      // The card was drawn during the initial deal before the first turn.
      replay.goToSegmentAndIndicateCard(0, card.order);
    } else {
      // The card was drawn after the initial deal. Go to the segment that it was drawn and then
      // fast-forward one segment in order to show the card tweening into the hand. (We have to
      // record the segment because it will be cleared after the first "goToTurn()".)
      const { segmentDrawn } = card.state;
      replay.goToSegment(segmentDrawn, true);
      replay.goToSegmentAndIndicateCard(segmentDrawn + 1, card.order);
    }
  } else if (
    isCardPlayed(card.state)
    && card.state.segmentPlayed !== undefined
  ) {
    // Clicking on played cards goes to the turn immediately before they were played.
    replay.goToSegmentAndIndicateCard(card.state.segmentPlayed, card.order);
  } else if (
    isCardDiscarded(card.state)
    && card.state.segmentDiscarded !== undefined
  ) {
    // Clicking on discarded cards goes to the turn immediately before they were discarded.
    replay.goToSegmentAndIndicateCard(card.state.segmentDiscarded, card.order);
  }
}

function clickMiddle(card: HanabiCard, event: MouseEvent) {
  // No actions in this function use modifiers.
  if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
    return;
  }

  // Middle clicking on a card goes to the turn it was first clued. (No replay actions should happen
  // in a hypothetical.)
  if (
    card.state.segmentFirstClued !== undefined
    && globals.state.replay.hypothetical === undefined
    && !card.isStackBase // Disable this functionality for the stack base
  ) {
    // We add one to the segment so that the clue is visible. (If we go to the turn that the card
    // was clued, then the actual clue has not happened yet.)
    replay.goToSegment(card.state.segmentFirstClued + 1, true);
  }
}

function clickRight(card: HanabiCard, event: MouseEvent) {
  // Print the order of the card in the JavaScript log for debugging purposes. (This makes
  // right-click an easy way to get the order of an arbitrary card.)
  const suit =
    card.state.suitIndex === undefined
      ? undefined
      : globals.variant.suits[card.state.suitIndex];
  const { rank } = card.state;
  const suitText = suit?.name ?? "Unknown";
  const rankText = rank?.toString() ?? "Unknown";
  console.log(`The order of the ${suitText} ${rankText} is: ${card.order}`);

  // Alt + right-click is a card morph (in a hypothetical).
  if (
    movesInHypothetical(globals.state)
    && !event.ctrlKey
    && !event.shiftKey
    && event.altKey
    && !event.metaKey
  ) {
    clickMorph(card);
    return;
  }

  // In a replay, a right-click draws an arrow next to the card. A shared replay's leader shows it
  // to everyone who follows, in order to draw attention to the card. During a game, Ctrl +
  // right-click draws an arrow that only we see (see "canDrawArrow").
  if (canDrawArrow(globals.state, event)) {
    arrows.toggle(card.order);
    return;
  }

  clickRightCheckAddNote(event, card, false);
}

/** Morphing cards allows for creation of hypothetical situations. */
function clickMorph(card: HanabiCard) {
  modals.askForMorph(card.morphTarget(), globals.variant);
}
