// The tooltip with the information about a game, which the classic screen shows on its deck and the
// redesigned game screen shows on the name of the variant.

import {
  millisecondsToClockString,
  secondsToClockString,
} from "@hanabi-live/game";
import { OptionIcons } from "../../enums/OptionIcons.ts";
import { globals as lobbyGlobals } from "../../Globals.ts";
import { selectTable } from "../../lobby/tables/tablesSlice.ts";
import { selectHGroupLevel } from "../../lobby/users/usersSlice.ts";
import { store } from "../../store.ts";
import { dateTimeFormatter, escapeHtml } from "../../utils.ts";
import { globals } from "./UiGlobals.ts";

/**
 * The HTML of a tooltip about the game: its table, seed, variant, options, and how long the game
 * and the shared replay have lasted.
 */
export function getGameInfoTooltip(): string {
  let content = "<strong>Game Info:</strong>";
  content += '<ul class="game-tooltips-ul">';

  const currentTable = selectTable(
    store.getState(),
    lobbyGlobals.joinedTableId,
  );
  if (currentTable !== undefined) {
    content += tooltipField(
      "fas fa-signature",
      "Table name",
      `<strong>${escapeHtml(currentTable.settings.name)}</strong>`,
    );

    content += tooltipField(
      "fas fa-crown",
      "Owner",
      `<strong>${escapeHtml(currentTable.owner.username)}</strong>`,
    );
  }

  if (globals.state.finished && globals.state.replay.gameId !== undefined) {
    content += tooltipField(
      "fas fa-fingerprint",
      "Database ID",
      `<strong>${globals.state.replay.gameId}</strong>`,
    );
  }

  if (globals.state.finished || globals.metadata.customDeal) {
    const { seed } = globals.metadata;
    const suffix = seed === undefined ? " (JSON game)" : "";
    content += tooltipField(
      "fas fa-seedling",
      "Seed",
      `<strong>${escapeHtml(seed ?? "n/a")}</strong>${suffix}`,
    );
  }

  if (globals.state.finished && globals.state.finishedAt !== undefined) {
    const finishedDate = new Date(globals.state.finishedAt);
    const formattedFinishedAt = dateTimeFormatter.format(finishedDate);
    content += tooltipField(
      "fas fa-calendar",
      "Date Played",
      `<strong>${formattedFinishedAt}</strong>`,
    );
  }

  // An ongoing game has no "finishedAt", so its length runs until now.
  const { startedAt, finishedAt } = globals.state;
  if (startedAt !== undefined) {
    const startedDate = new Date(startedAt);
    const finishedDate =
      finishedAt === undefined ? new Date() : new Date(finishedAt);
    const elapsedMilliseconds = finishedDate.getTime() - startedDate.getTime();
    // Some games, such as JSON games, have no real start time, so they have no length.
    const gameLength =
      elapsedMilliseconds > 0
        ? millisecondsToClockString(elapsedMilliseconds)
        : "Unknown";
    content += tooltipField(
      "fas fa-hourglass-half",
      "Game Length",
      `<strong>${gameLength}</strong>`,
    );
  }

  const sharedReplay = globals.state.replay.shared;
  if (sharedReplay !== undefined) {
    const startedDate = new Date(sharedReplay.replayStartedAt);
    const elapsedMilliseconds = Date.now() - startedDate.getTime();
    const clockString = millisecondsToClockString(elapsedMilliseconds);
    content += tooltipField(
      "fas fa-hourglass-half",
      "Shared Replay Length",
      `<strong>${clockString}</strong>`,
    );
  }

  content += tooltipField(
    "fas fa-palette",
    "Variant",
    `<strong>${globals.variant.name}</strong>`,
  );

  const hGroupLevel = getLowestHGroupLevel();
  if (hGroupLevel !== undefined) {
    content += tooltipField(
      "fas fa-signal",
      "H-Group Level",
      `<strong>${hGroupLevel}</strong>`,
    );
  }

  const { timeControl } = globals.options;
  if (timeControl !== undefined) {
    const timeBase = secondsToClockString(timeControl.baseSeconds);
    const timePerTurn = secondsToClockString(timeControl.perTurnSeconds);
    content += tooltipItem(
      OptionIcons.Timed,
      `Timed: <strong>${timeBase}</strong> + <strong>${timePerTurn}</strong>`,
    );
  }

  if (globals.options.speedrun) {
    content += tooltipItem(OptionIcons.Speedrun, "Speedrun");
  }

  if (globals.options.deckPlays) {
    content += tooltipItem(OptionIcons.DeckPlays, "Bottom-Deck Blind Plays");
  }

  if (globals.options.emptyClues) {
    content += tooltipItem(OptionIcons.EmptyClues, "Empty Clues");
  }

  if (globals.options.oneExtraCard) {
    content += tooltipItem(OptionIcons.OneExtraCard, "One Extra Card");
  }

  if (globals.options.oneLessCard) {
    content += tooltipItem(OptionIcons.OneLessCard, "One Less Card");
  }

  if (globals.options.allOrNothing) {
    content += tooltipItem(OptionIcons.AllOrNothing, "All or Nothing");
  }

  if (globals.options.detrimentalCharacters) {
    content += tooltipItem(
      OptionIcons.DetrimentalCharacters,
      "Detrimental Characters",
    );
  }

  content += "</ul>";

  return content;
}

/**
 * The lowest H-Group level that the players chose, or `undefined` when a player has not chosen one
 * (or is offline).
 */
function getLowestHGroupLevel(): number | undefined {
  const state = store.getState();
  let lowestLevel: number | undefined;
  for (const playerName of globals.metadata.playerNames) {
    const level = selectHGroupLevel(state, playerName);
    if (level === undefined) {
      return undefined;
    }
    lowestLevel = Math.min(lowestLevel ?? level, level);
  }
  return lowestLevel;
}

function tooltipItem(iconClass: string, html: string) {
  return `<li><span class="game-tooltips-icon"><i class="${iconClass}"></i></span>${html}</li>`;
}

function tooltipField(iconClass: string, label: string, valueHtml: string) {
  return tooltipItem(iconClass, `${label}: &nbsp;${valueHtml}`);
}
