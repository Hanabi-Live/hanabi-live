// Touch actions for the HanabiCard object. These are a subset of the actions in HanabiCardClick.ts.

import { store } from "@hanabi-live/client-core/store.ts";
import { getCardClickCommand } from "../cardClicks.ts";
import {
  DOUBLE_TAP_DELAY_MILLISECONDS,
  LEFT_MOUSE_BUTTON,
} from "../constants.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import * as notes from "./notes.ts";
import { showSegment } from "./replay.ts";
import { globals } from "./UiGlobals.ts";

/** A tap does what a left-click with no key held down does. */
const TAP = {
  button: LEFT_MOUSE_BUTTON,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
} as const;

export function HanabiCardTap(this: HanabiCard): void {
  // We executed a tap, so prevent the code from considering a long press is happening. (Otherwise,
  // the second tap of a double tap would close the note that the double tap opens.)
  if (this.touchstartTimeout !== undefined) {
    clearTimeout(this.touchstartTimeout);
    this.touchstartTimeout = undefined;
  }

  // We must delay the action by a bit to make sure it isn't a double tap.
  if (this.wasRecentlyTapped) {
    // We now know it was a double tap, so ignore the tap action.
    this.wasRecentlyTapped = false;
    return;
  }
  this.wasRecentlyTapped = true;

  setTimeout(() => {
    // The player may have left the game before the delay ended.
    if (this.wasRecentlyTapped && store.getState().game.current !== undefined) {
      HanabiCardTapAction.call(this);
    }
    this.wasRecentlyTapped = false;
  }, DOUBLE_TAP_DELAY_MILLISECONDS);
}

function HanabiCardTapAction(this: HanabiCard) {
  // Disable all click events if the card is tweening. Also, no replay actions should happen in a
  // hypothetical.
  if (this.tweening || globals.state.replay.hypothetical !== undefined) {
    return;
  }

  // Tapping on a played or discarded card goes to the turn immediately before it left its hand.
  const command = getCardClickCommand(
    TAP,
    this.order,
    {
      state: globals.state,
      variant: globals.variant,
      identities: [],
    },
    false,
  );
  if (command?.type === "showCard") {
    showSegment(command, this.order);
  }
}

export function HanabiCardDblTap(this: HanabiCard): void {
  // Disable all click events if the card is tweening.
  if (this.tweening) {
    return;
  }

  // Open notes from mobile.
  const isDesktop = false;
  notes.openEditTooltip(this, isDesktop);
}
