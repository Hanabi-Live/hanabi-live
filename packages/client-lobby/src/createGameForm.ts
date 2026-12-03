// The values of the "Create Game" form, how to check them, and the table that they describe. It
// does not touch the page, so the rules can be tested alone.

import { findVariant } from "@hanabi-live/client-core/variantNames.ts";
import type { ClientRequestData, Settings } from "@hanabi-live/data";
import {
  DEFAULT_BASE_SECONDS,
  DEFAULT_PER_TURN_SECONDS,
  MAX_BASE_SECONDS,
  MAX_PER_TURN_SECONDS,
  SECONDS_PER_MINUTE,
} from "@hanabi-live/data";
import type { GameOptions, NumPlayers } from "@hanabi-live/game";
import { DEFAULT_VARIANT_ID } from "@hanabi-live/game";
import { parseFloatSafe, parseIntSafe } from "complete-common";

/** The table that the form starts from: the last one that we created, which our settings keep. */
export type CreateTable = Settings["createTable"];

/** A table's settings as `tableCreate` and `tableUpdate` send them: with the variant's recipe. */
export type RequestedSettings = ClientRequestData["tableCreate"]["settings"];

/** The settings to request for a table with these settings, whose variant has this recipe. */
export function requestSettings(
  settings: {
    readonly name: string;
    readonly maxPlayers: NumPlayers;
    readonly options: GameOptions;
    readonly seedSuffix?: string;
  },
  recipe: string,
): RequestedSettings {
  const { variantId: _variantId, ...options } = settings.options;
  return {
    ...settings,
    variant: recipe,
    options,
  };
}

/** The options that a checkbox under "Extra Options" sets. */
export type ExtraOption = Exclude<
  keyof GameOptions,
  "variantId" | "timeControl"
>;

type TimeControl = NonNullable<GameOptions["timeControl"]>;

/** The checkboxes under "Extra Options", in the order that the form shows them. */
const EXTRA_OPTION_NAMES = [
  "deckPlays",
  "emptyClues",
  "oneExtraCard",
  "oneLessCard",
  "allOrNothing",
] as const satisfies readonly ExtraOption[];

/** The clock that a timed table has unless its creator chooses another. */
export const DEFAULT_TIME_CONTROL = {
  baseSeconds: DEFAULT_BASE_SECONDS,
  perTurnSeconds: DEFAULT_PER_TURN_SECONDS,
} as const satisfies TimeControl;

/** A character that the server accepts in a seed. */
const SEED_CHARACTER_REGEX = /^[\d\-A-Za-z]$/u;

/** The largest database ID, and the latest turn, that the server accepts. */
const MAX_INTEGER_FIELD = 2_147_483_647;

/** The name of the variant that the text spells, ignoring case and spaces around it, if any. */
export function findVariantName(text: string): string | undefined {
  return findVariant(text)?.name;
}

/** What the form shows. Text boxes keep their text, so that it can be invalid while it is typed. */
export interface CreateGameForm {
  readonly name: string;
  readonly variantName: string;
  readonly maxPlayers: NumPlayers;
  readonly password: string;
  readonly timed: boolean;
  readonly timeBaseMinutes: string;
  readonly timePerTurnSeconds: string;
  readonly extraOptions: Readonly<Record<ExtraOption, boolean>>;
  readonly seed: string;
}

/** The text boxes that turn red and explain why while their value is invalid. */
type CheckedField =
  "variantName" | "timeBaseMinutes" | "timePerTurnSeconds" | "seed";

/** Why each invalid text box is invalid. */
export type FormErrors = Partial<Record<CheckedField, string>>;

/**
 * Fills in the form from a table. The name, password, and seed come from elsewhere. An untimed
 * table offers the default clock.
 */
export function formFromTable(
  { maxPlayers, options }: CreateTable,
  variantName: string,
): Omit<CreateGameForm, "name" | "password" | "seed"> {
  const timeControl = options.timeControl ?? DEFAULT_TIME_CONTROL;
  return {
    variantName,
    maxPlayers,
    timed: options.timeControl !== undefined,
    timeBaseMinutes: (timeControl.baseSeconds / SECONDS_PER_MINUTE).toString(),
    timePerTurnSeconds: timeControl.perTurnSeconds.toString(),
    extraOptions: Object.fromEntries(
      EXTRA_OPTION_NAMES.map((option) => [option, options[option]]),
    ) as Record<ExtraOption, boolean>,
  };
}

export function getErrors(form: CreateGameForm): FormErrors {
  const errors: Record<CheckedField, string | undefined> = {
    variantName: getVariantNameError(form.variantName),
    timeBaseMinutes: form.timed
      ? getTimeBaseError(form.timeBaseMinutes)
      : undefined,
    timePerTurnSeconds: form.timed
      ? getTimePerTurnError(form.timePerTurnSeconds)
      : undefined,
    seed: getSeedError(form.seed.trim()),
  };
  return Object.fromEntries(
    Object.entries(errors).filter(([, error]) => error !== undefined),
  );
}

function getVariantNameError(text: string): string | undefined {
  if (text.trim() === "") {
    return 'The variant name cannot be empty. Use "No Variant" if you do not want to play a variant.';
  }
  if (findVariantName(text) === undefined) {
    return "There is no variant with this name.";
  }
  return undefined;
}

function getTimeBaseError(text: string): string | undefined {
  const minutes = parseFloatSafe(text.trim());
  if (minutes === undefined || toSeconds(minutes) <= 0) {
    return "The base time must be a positive number of minutes.";
  }
  if (toSeconds(minutes) > MAX_BASE_SECONDS) {
    return `The base time cannot be more than ${MAX_BASE_SECONDS / SECONDS_PER_MINUTE} minutes.`;
  }
  return undefined;
}

function getTimePerTurnError(text: string): string | undefined {
  const seconds = parseIntSafe(text.trim());
  if (seconds === undefined || seconds <= 0) {
    return "The time per turn must be a positive whole number of seconds.";
  }
  if (seconds > MAX_PER_TURN_SECONDS) {
    return `The time per turn cannot be more than ${MAX_PER_TURN_SECONDS} seconds.`;
  }
  return undefined;
}

function getSeedError(seed: string): string | undefined {
  const invalidCharacters = new Set(
    [...new Intl.Segmenter().segment(seed)]
      .map(({ segment }) => segment)
      .filter((character) => !SEED_CHARACTER_REGEX.test(character)),
  );
  if (invalidCharacters.size === 0) {
    return undefined;
  }
  const shown = [...invalidCharacters]
    .map((character) => (character === " " ? "(space)" : character))
    .join(" ");
  return `You cannot have these characters in a seed: ${shown}`;
}

/**
 * Why a game ID is invalid, if it is. The "Watch a Specific Replay" page checks its ID with this.
 */
export function getGameIdError(text: string): string | undefined {
  return isPositiveInteger(text)
    ? undefined
    : "The game ID must be a positive number.";
}

function isPositiveInteger(text: string): boolean {
  const value = /^\d+$/u.test(text) ? parseIntSafe(text) : undefined;
  return value !== undefined && value > 0 && value <= MAX_INTEGER_FIELD;
}

function toSeconds(minutes: number): number {
  return Math.round(minutes * SECONDS_PER_MINUTE);
}

/**
 * Reads the table that the form shows, with a clock only when it is timed. An invalid time keeps
 * the one in `remembered`, and an unknown variant becomes the default.
 */
export function readTable(
  form: CreateGameForm,
  remembered: TimeControl,
): CreateTable {
  const minutes = parseFloatSafe(form.timeBaseMinutes.trim());
  const seconds = parseIntSafe(form.timePerTurnSeconds.trim());
  return {
    maxPlayers: form.maxPlayers,
    options: {
      variantId: findVariant(form.variantName)?.id ?? DEFAULT_VARIANT_ID,
      ...(form.timed && {
        timeControl: {
          baseSeconds:
            minutes === undefined
            || getTimeBaseError(form.timeBaseMinutes) !== undefined
              ? remembered.baseSeconds
              : toSeconds(minutes),
          perTurnSeconds:
            seconds === undefined
            || getTimePerTurnError(form.timePerTurnSeconds) !== undefined
              ? remembered.perTurnSeconds
              : seconds,
        },
      }),
      ...form.extraOptions,
    },
  };
}

/** The seed that the form asks for, if any. Seeds are not remembered. */
export function readFormSeedSuffix(form: CreateGameForm): string | undefined {
  const seed = form.seed.trim();
  return seed === "" ? undefined : seed;
}
