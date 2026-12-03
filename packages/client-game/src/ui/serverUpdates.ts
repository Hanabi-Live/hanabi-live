// Draws on the classic screen what the server's game messages change outside of the game's state.
// The game's message handlers ("../gameCommands.ts") call these for both screens, so each one does
// nothing while the classic screen is not shown.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder } from "@hanabi-live/game";
import { iRange } from "complete-common";
import { connectionsChanged } from "../gameSlice.ts";
import type { ArrowTarget } from "../highlightArrow.ts";
import { globals } from "./UiGlobals.ts";
import * as arrows from "./arrows.ts";
import { updateTerminationVotes } from "./drawUi.ts";
import { getCardOrStackBase } from "./getCardOrStackBase.ts";
import * as notes from "./notes.ts";

function isClassicScreenShown(): boolean {
  return lobbyGlobals.ui !== undefined;
}

/** Records which players are connected, and shows it on the classic screen. */
export function setConnections(connections: readonly boolean[]): void {
  store.dispatch(connectionsChanged(connections));
  drawConnections();
}

/** Shows on the classic screen's player names which players are connected. */
export function drawConnections(): void {
  if (!isClassicScreenShown()) {
    return;
  }

  for (const [i, connected] of store.getState().game.connections.entries()) {
    const nameFrame = globals.elements.nameFrames[i];
    if (nameFrame !== undefined) {
      nameFrame.setConnected(connected);
    }
  }

  globals.layers.UI.batchDraw();
}

/** Shows the arrow that the shared replay's leader points with, or hides it. */
export function drawLeaderArrow(target: ArrowTarget | undefined): void {
  if (!isClassicScreenShown()) {
    return;
  }

  arrows.hideAll();
  if (target !== undefined) {
    arrows.toggle(target);
  }
}

/** Shows that a card has a note, after someone else changed it. */
export function drawNoteIndicator(order: CardOrder): void {
  if (!isClassicScreenShown()) {
    return;
  }

  getCardOrStackBase(order)?.setNoteIndicator();
}

/** Shows the note indicators and the special notes of every card, after the notes arrive. */
export function drawAllNotes(): void {
  if (!isClassicScreenShown()) {
    return;
  }

  notes.setAllCardIndicators();

  const indexOfLastDrawnCard = globals.state.visibleState!.deck.length - 1;
  for (const order of iRange(indexOfLastDrawnCard)) {
    const card = getCardOrStackBase(order as CardOrder);
    if (!card) {
      continue;
    }

    card.drawNote();
    card.setRaiseAndShadowOffset();
  }

  for (const stackBase of globals.stackBases) {
    stackBase.drawNote();
  }
}

/** Shows whether we voted to end the game. */
export function drawTerminationVotes(): void {
  if (!isClassicScreenShown()) {
    return;
  }

  updateTerminationVotes();
}
