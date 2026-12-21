// Click functions for the HanabiCard object. "../cardClicks.ts" decides what a click does.

import { store } from "@hanabi-live/client-core/store.ts";
import type Konva from "konva";
import { getCardClickCommand, usesSpeedrunClicks } from "../cardClicks.ts";
import { LEFT_MOUSE_BUTTON, RIGHT_MOUSE_BUTTON } from "../constants.ts";
import { canDrawArrow } from "../highlightArrow.ts";
import * as morph from "../morph.ts";
import * as arrows from "./arrows.ts";
import { clickRightCheckAddNote } from "./clickNotes.ts";
import { isEditingCards } from "./editCards.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import * as notes from "./notes.ts";
import { showSegment } from "./replay.ts";
import { globals } from "./UiGlobals.ts";

export function HanabiCardClick(
  this: HanabiCard,
  event: Konva.KonvaEventObject<MouseEvent>,
): void {
  if (
    // The speedrun controls override the normal card clicking behavior. (But only if we are an
    // active player.)
    usesSpeedrunClicks(
      globals.state,
      store.getState().session.settings.speedrunFeatures,
    )
    // Disable all click events if the card is tweening.
    || this.tweening
  ) {
    return;
  }

  const mouseEvent = event.evt;

  // If we are in "edit cards" mode, left clicking a card morphs it.
  if (mouseEvent.button === LEFT_MOUSE_BUTTON && isEditingCards()) {
    clickMorph(this);
    return;
  }

  if (mouseEvent.button === RIGHT_MOUSE_BUTTON) {
    logOrder(this);
  }

  const command = getCardClickCommand(
    mouseEvent,
    this.order,
    {
      state: globals.state,
      variant: globals.variant,
      identities: [],
    },
    false,
  );
  switch (command?.type) {
    case "editNote": {
      notes.openEditTooltip(this);
      break;
    }

    case "morph": {
      clickMorph(this);
      break;
    }

    case "showSegment":
    case "showCard":
    case "showDraw": {
      // No replay actions should happen in a hypothetical.
      if (globals.state.replay.hypothetical === undefined) {
        showSegment(command, this.order);
      }
      break;
    }

    case undefined: {
      if (mouseEvent.button === RIGHT_MOUSE_BUTTON) {
        clickRight(this, mouseEvent);
      }
      break;
    }

    default: {
      break;
    }
  }
}

/**
 * Print the order of the card in the JavaScript log for debugging purposes. (This makes right-click
 * an easy way to get the order of an arbitrary card.)
 */
function logOrder(card: HanabiCard) {
  const suit =
    card.state.suitIndex === undefined
      ? undefined
      : globals.variant.suits[card.state.suitIndex];
  const { rank } = card.state;
  const suitText = suit?.name ?? "Unknown";
  const rankText = rank?.toString() ?? "Unknown";
  console.log(`The order of the ${suitText} ${rankText} is: ${card.order}`);
}

function clickRight(card: HanabiCard, event: MouseEvent) {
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
  morph.askForMorph(card.morphTarget(), globals.variant);
}
