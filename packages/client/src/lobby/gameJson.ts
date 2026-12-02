import {
  errorDetails,
  replayGameSchema,
  validationErrorDetails,
} from "@hanabi-live/data";
import { isObject } from "complete-common";
import type { z } from "zod";

export type GameJson = z.output<typeof replayGameSchema>;

type ParsedGameJson =
  { readonly gameJson: GameJson } | { readonly error: string };

/** Parses game JSON that someone pasted or linked, in the format the server imports. */
export function parseGameJson(text: string): ParsedGameJson {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { error: errorDetails(error, "Parsing game JSON") };
  }
  const result = replayGameSchema.safeParse(withoutSpeedrunOption(value));
  return result.success
    ? { gameJson: result.data }
    : { error: `Invalid game JSON: ${validationErrorDetails(result.error)}` };
}

/**
 * Games that were exported before speedruns were removed have the Speedrun option. Remove it from a
 * game that was not a speedrun, so that the game still loads.
 */
function withoutSpeedrunOption(value: unknown): unknown {
  if (!isObject(value) || !isObject(value["options"])) {
    return value;
  }
  const { speedrun, ...options } = value["options"];
  return speedrun === false
    ? {
        ...value,
        options,
      }
    : value;
}
