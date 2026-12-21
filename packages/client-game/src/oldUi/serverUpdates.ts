// Draws on the classic screen what the server's game messages change outside of the game's state.
// The classic screen observes the connections, the votes, and the game's chat in the store. The
// game's message handlers ("../gameCommands.ts") call the other functions for both screens, so each
// of those does nothing while the classic screen is not shown.

import { globals as lobbyGlobals } from "@hanabi-live/client-core/Globals.ts";
import { observeStoreValue, store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder } from "@hanabi-live/game";
import { iRange } from "complete-common";
import type { ArrowTarget } from "../highlightArrow.ts";
import { getChatButtonText } from "../zen.ts";
import { globals } from "./UiGlobals.ts";
import * as arrows from "./arrows.ts";
import { updateTerminationVotes } from "./drawUi.ts";
import { getCardOrStackBase } from "./getCardOrStackBase.ts";
import * as notes from "./notes.ts";

function isClassicScreenShown(): boolean {
  return lobbyGlobals.ui !== undefined;
}

/** Shows on the classic screen's player names which players are connected. */
export function drawConnections(): void {
  for (const [i, connected] of store.getState().game.connections.entries()) {
    const nameFrame = globals.elements.nameFrames[i];
    if (nameFrame !== undefined) {
      nameFrame.setConnected(connected);
    }
  }

  globals.layers.UI.batchDraw();
}

/**
 * Shows each change of the connections on the classic screen. Returns the function that stops. (A
 * newly drawn screen shows them with `drawConnections`.)
 */
export function observeConnections(): () => void {
  return observeStoreValue((state) => state.game.connections, drawConnections);
}

/**
 * Shows on the classic screen each change of the votes to end the game. Returns the function that
 * stops. (A newly drawn screen shows them when it draws the button.)
 */
export function observeVotes(): () => void {
  return observeStoreValue((state) => state.game.votes, updateTerminationVotes);
}

/**
 * Shows on the classic screen's chat button the number of unread messages, or the icon of zen mode.
 */
export function drawChatLabel(): void {
  if (globals.elements.chatButton === undefined) {
    return;
  }

  globals.elements.chatButton.text(getChatButtonText(globals.state.finished));
  globals.layers.UI.batchDraw();
}

/**
 * Shows on the classic screen each change of the unread messages and of zen mode. Returns the
 * function that stops. (A newly drawn screen shows them with `drawChatLabel`.)
 */
export function observeChatLabel(): () => void {
  return observeStoreValue((state) => state.gameChat, drawChatLabel);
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
