// The tooltips of the classic screen. "konvaTooltips.ts" positions and opens them.

import { Tooltip } from "@hanabi-live/client-core/Tooltip.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import { MAX_PLAYERS } from "@hanabi-live/game";
import { eRange } from "complete-common";

/** The in-game tooltips that are not for a player or a card. */
type FixedTooltipName =
  | "chat"
  | "deck"
  | "efficiency-number"
  | "efficiency-text"
  | "hypo-back"
  | "hypo-edit-cards"
  | "hypo-show-drawn"
  | "kill"
  | "leader"
  | "lobby"
  | "pace"
  | "post-clue-empathy"
  | "replay"
  | "restart"
  | "restart-ready"
  | "spectators"
  | "strikes"
  | "time-taken"
  | "turn-number";

/** The name of an in-game tooltip. A card's tooltip holds its note. */
export type GameTooltipName =
  FixedTooltipName | `card-${number}` | `player-${number}`;

/**
 * The in-game tooltips that the classic screen has used. Each one is made at its first use and then
 * lasts for the whole session.
 */
const gameTooltips = new Map<GameTooltipName, GameTooltip>();

/**
 * The tooltip of the card whose note the player edits on the classic screen, if one is open.
 * Players edit one note at a time, to prevent bugs. Closing the tooltip ends the edit.
 */
let editingNote: GameTooltipName | undefined;

export function getEditingNote(): GameTooltipName | undefined {
  return editingNote;
}

export function setEditingNote(name: GameTooltipName | undefined): void {
  editingNote = name;
}

interface GameTooltip {
  readonly anchor: HTMLElement;
  readonly tooltip: Tooltip;
}

export function open(name: GameTooltipName): void {
  getGameTooltip(name).tooltip.open();
}

export function close(name: GameTooltipName): void {
  if (editingNote === name) {
    editingNote = undefined;
  }

  gameTooltips.get(name)?.tooltip.close();
}

export function closeAllTooltips(): void {
  editingNote = undefined;

  for (const { tooltip } of gameTooltips.values()) {
    tooltip.close();
  }
}

/** Clear player clock tooltips retained from a previously viewed game. */
export function clearPlayerTimeTooltips(): void {
  for (const i of eRange(MAX_PLAYERS)) {
    gameTooltips.get(`player-${i}`)?.tooltip.setContent("");
  }
}

export function setContent(name: GameTooltipName, content: string): void {
  getGameTooltip(name).tooltip.setContent(content);
}

/**
 * Puts an in-game tooltip's anchor over an element of the game canvas, so that the tooltip opens
 * above or below the element. A tooltip over the element would take the pointer from it and close.
 */
export function setPosition(
  name: GameTooltipName,
  rect: Readonly<Pick<DOMRect, "x" | "y" | "width" | "height">>,
): void {
  const { anchor } = getGameTooltip(name);
  anchor.style.left = `${rect.x}px`;
  anchor.style.top = `${rect.y}px`;
  anchor.style.width = `${rect.width}px`;
  anchor.style.height = `${rect.height}px`;
}

/** Whether the tooltip is still fading out after it was closed. */
export function isClosing(name: GameTooltipName): boolean {
  return gameTooltips.get(name)?.tooltip.isClosing ?? false;
}

/**
 * Gets an in-game tooltip, and makes it first if the classic screen has not used it yet. Only the
 * tooltips of cards take the pointer, to edit notes. Stack bases have notes in some variants, so
 * they have note tooltips too.
 */
function getGameTooltip(name: GameTooltipName): GameTooltip {
  let gameTooltip = gameTooltips.get(name);
  if (gameTooltip === undefined) {
    const anchor = document.createElement("div");
    getHtmlElement("#game-tooltips").append(anchor);
    const tooltip = new Tooltip(anchor, {
      content: "",
      interactive: name.startsWith("card-"),
      centered: name === "time-taken" || name.startsWith("player-"),
    });
    gameTooltip = {
      anchor,
      tooltip,
    };
    gameTooltips.set(name, gameTooltip);
  }

  return gameTooltip;
}
