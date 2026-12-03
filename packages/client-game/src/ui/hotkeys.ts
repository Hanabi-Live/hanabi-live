// The hotkeys that act on the classic screen. "../keyboard.ts" calls them once the classic screen
// has loaded.

import type Konva from "konva";
import { getColorKeyIndex, getRankKeyRank } from "../clueKeys.ts";
import { HanabiCard } from "./HanabiCard.ts";
import { globals } from "./UiGlobals.ts";
import * as notes from "./notes.ts";

export { give as giveClue } from "./clues.ts";
export { setGlobalEmpathy } from "./setGlobalEmpathy.ts";

type Callback = () => void;

/** Closes the menu to end the game. Returns false if it was not open. */
export function closeTerminateMenu(): boolean {
  if (globals.elements.terminateMenu?.isVisible() !== true) {
    return false;
  }

  globals.elements.terminateMenu.close();
  return true;
}

/**
 * Deletes the note of the card that the mouse is over. Returns false if the mouse is not over a
 * card.
 */
export function deleteHoveredNote(): boolean {
  const card = globals.activeHover;
  if (!(card instanceof HanabiCard)) {
    return false;
  }

  if (notes.canEditNote(card)) {
    card.setNote("");
  }
  return true;
}

function selectNextPlayerTarget() {
  if (globals.state.replay.hypothetical === undefined) {
    globals.elements.clueTargetButtonGroup!.selectNextTarget();
  } else {
    globals.elements.clueTargetButtonGroup2!.selectNextTarget();
  }
}

/**
 * Tab and ";" select the next player. "1" to "5" select a rank (see `getRankKeyRank`). "q" to "y"
 * select a color (see `getColorKeyIndex`). We use "qwerty" because these keys are next to the
 * number keys, and because the clue colors change between variants.
 */
export function getClueHotkeyFunction(
  event: KeyboardEvent,
): Callback | undefined {
  if (event.key === "Tab" || event.key === ";") {
    return selectNextPlayerTarget;
  }

  const rank = getRankKeyRank(event);
  if (rank !== undefined) {
    const button = globals.elements.rankClueButtons.find(
      (rankButton) => rankButton.clue.value === rank,
    );
    return button === undefined ? undefined : click(button);
  }

  const colorIndex = getColorKeyIndex(event);
  const button =
    colorIndex === undefined
      ? undefined
      : globals.elements.colorClueButtons[colorIndex];
  return button === undefined ? undefined : click(button);
}

function click(element: Konva.Node) {
  return () => {
    element.dispatchEvent(new MouseEvent("click"));
  };
}
