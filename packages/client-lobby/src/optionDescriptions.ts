// The icons that summarize a table's options in the lobby, with the tooltips that explain them.

import {
  SECONDS_PER_HOUR,
  secondsToClockString,
} from "@hanabi-live/client-core/clockString.ts";
import { OptionIcons } from "@hanabi-live/client-core/enums/OptionIcons.ts";
import { escapeHtml, pluralize } from "@hanabi-live/client-core/utils.ts";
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
    return `${baseSeconds} ${pluralize(baseSeconds, "second")}`;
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
      )}</strong> plus <strong>${timeControl.perTurnSeconds} ${pluralize(
        timeControl.perTurnSeconds,
        "second",
      )}</strong> per turn.`,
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
