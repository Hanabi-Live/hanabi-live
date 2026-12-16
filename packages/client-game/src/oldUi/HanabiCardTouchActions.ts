// Touch actions for the HanabiCard object. These are a subset of the actions in HanabiCardClick.ts.

import { store } from "@hanabi-live/client-core/store.ts";
import { isCardDiscarded, isCardPlayed } from "@hanabi-live/game";
import { DOUBLE_TAP_DELAY_MILLISECONDS } from "../constants.ts";
import type { HanabiCard } from "./HanabiCard.ts";
import * as notes from "./notes.ts";
import * as replay from "./replay.ts";
import { globals } from "./UiGlobals.ts";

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

  if (isCardPlayed(this.state) && this.state.segmentPlayed !== undefined) {
    // Tapping on played cards goes to the turn immediately before they were played.
    replay.goToSegmentAndIndicateCard(this.state.segmentPlayed, this.order);
  } else if (
    isCardDiscarded(this.state)
    && this.state.segmentDiscarded !== undefined
  ) {
    // Tapping on discarded cards goes to the turn immediately before they were discarded.
    replay.goToSegmentAndIndicateCard(this.state.segmentDiscarded, this.order);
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
