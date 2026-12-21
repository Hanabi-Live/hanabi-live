// Converts server payloads, which the connection has already validated against their generated
// schemas, where the client represents a value differently from the server. The remaining checks
// cover what the schemas cannot express: seat-indexed tuples.

import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import type { ClientRequestData, ServerEventData } from "@hanabi-live/data";
import type { NumPlayers } from "@hanabi-live/game";
import { isValidNumPlayers } from "@hanabi-live/game";
import type { Tuple } from "complete-common";
import { getObjectKeys } from "complete-common";
import type { ActionIncludingHypothetical } from "./hypotheticalState.ts";

/** The game state indexes some lists by seat, so each needs one entry per player. */
export function toPlayerTuple<T>(
  values: readonly T[],
  description: string,
): Tuple<T, NumPlayers> {
  if (!isValidNumPlayers(values.length)) {
    throw new TypeError(
      `The number of ${description} that the server sent is not a valid number of players: ${values.length}`,
    );
  }
  return [...values] as unknown as Tuple<T, NumPlayers>;
}

type WireReplayAction = ServerEventData["replayAction"]["action"];

/** A change of the shared hypothetical that the leader sends. */
export type HypotheticalControl = Extract<
  ClientRequestData["replayAction"]["action"],
  { type: "hypothetical" }
>["control"];

type OutgoingHypotheticalEvent = Extract<
  HypotheticalControl,
  { type: "events" }
>["events"][number];

/** Converts a hypothetical action for the server, which omits a hidden clue. */
export function toWireHypotheticalAction(
  action: ActionIncludingHypothetical,
): OutgoingHypotheticalEvent {
  if (action.type !== "clue") {
    return action;
  }
  const { clue, ...rest } = action;
  if (clue.type !== undefined) {
    return {
      ...rest,
      clue,
    };
  }
  return clue.visibleType === undefined
    ? rest
    : {
        ...rest,
        clue: {
          type: clue.visibleType,
        },
      };
}

/** A sound that the leader of a shared replay plays for everyone. */
export type WireSound = Extract<WireReplayAction, { type: "sound" }>["sound"];

/** The sound file for each sound the server names. Type checking requires one for every name. */
const WIRE_SOUNDS = {
  buzz: SoundType.Buzz,
  clap: SoundType.Clap,
  holy: SoundType.Holy,
  nooo: SoundType.Nooo,
} as const satisfies Record<WireSound, SoundType>;

/** The names of the sounds that the server knows. */
export const WIRE_SOUND_NAMES: readonly WireSound[] =
  getObjectKeys(WIRE_SOUNDS);

export function toSoundType(value: WireSound): SoundType {
  return WIRE_SOUNDS[value];
}
