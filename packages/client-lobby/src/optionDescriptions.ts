// The icons that summarize a table's options in the lobby, with the tooltips that explain them.

import {
  SECONDS_PER_HOUR,
  secondsToClockString,
} from "@hanabi-live/client-core/clockString.ts";
import { OptionIcons } from "@hanabi-live/client-core/enums/OptionIcons.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { ServerEventData } from "@hanabi-live/data";
import { SECONDS_PER_MINUTE } from "@hanabi-live/data";

export interface OptionDescription {
  /** Identifies the option in element IDs. */
  readonly name: string;
  readonly icon: OptionIcons;
  /** Text shown after the icon. */
  readonly label?: string;
  /** HTML that explains the option. */
  readonly tooltip: string;
}

/**
 * The base time of a timed game with its unit: a count of seconds under one minute, "m:ss" in
 * minutes, or "h:mm:ss" in hours.
 */
function getBaseTimeText(baseSeconds: number): string {
  if (baseSeconds < SECONDS_PER_MINUTE) {
    return `${baseSeconds} second${baseSeconds === 1 ? "" : "s"}`;
  }

  const [unit, unitSeconds] =
    baseSeconds >= SECONDS_PER_HOUR
      ? ["hour", SECONDS_PER_HOUR]
      : ["minute", SECONDS_PER_MINUTE];
  return `${secondsToClockString(baseSeconds)} ${unit}${
    baseSeconds === unitSeconds ? "" : "s"
  }`;
}

export function getOptionDescriptions(
  settings: ServerEventData["table"]["settings"],
): readonly OptionDescription[] {
  const { options } = settings;
  const descriptions: OptionDescription[] = [];

  const { timeControl } = options;
  if (timeControl !== undefined) {
    const timeBase = secondsToClockString(timeControl.baseSeconds);
    descriptions.push({
      name: "timer",
      icon: OptionIcons.Timed,
      label: `${timeBase} + ${secondsToClockString(timeControl.perTurnSeconds)}`,
      tooltip: `This is a <strong>Timed Game</strong>. The base time is <strong>${getBaseTimeText(
        timeControl.baseSeconds,
      )}</strong> plus <strong>${timeControl.perTurnSeconds} second${
        timeControl.perTurnSeconds === 1 ? "" : "s"
      }</strong> per turn.`,
    });
  }

  if (options.deckPlays) {
    descriptions.push({
      name: "deck-plays",
      icon: OptionIcons.DeckPlays,
      tooltip:
        "The <strong>Bottom-Deck Blind Plays</strong> option is enabled.",
    });
  }

  if (options.emptyClues) {
    descriptions.push({
      name: "empty-clues",
      icon: OptionIcons.EmptyClues,
      tooltip: "The <strong>Empty Clues</strong> option is enabled.",
    });
  }

  if (options.oneExtraCard) {
    descriptions.push({
      name: "one-extra-card",
      icon: OptionIcons.OneExtraCard,
      tooltip: "The <strong>One Extra Card</strong> option is enabled.",
    });
  }

  if (options.oneLessCard) {
    descriptions.push({
      name: "one-less-card",
      icon: OptionIcons.OneLessCard,
      tooltip: "The <strong>One Less Card</strong> option is enabled.",
    });
  }

  if (options.allOrNothing) {
    descriptions.push({
      name: "all-or-nothing",
      icon: OptionIcons.AllOrNothing,
      tooltip: "The <strong>All or Nothing</strong> option is enabled.",
    });
  }

  const { seedSuffix } = settings;
  if (seedSuffix !== undefined) {
    descriptions.push({
      name: "seed",
      icon: OptionIcons.Seed,
      tooltip: `This table deals the custom seed of: <strong>${escapeHtml(seedSuffix)}</strong>`,
    });
  }

  return descriptions;
}
