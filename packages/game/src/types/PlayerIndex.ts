import type { z } from "zod";
import { VALID_PLAYER_INDEXES } from "../constants.ts";
import type { playerIndexSchema } from "../generated/protocol.ts";

/** A player's seat, from 0 to one less than the most players a game can have. */
export type PlayerIndex = z.infer<typeof playerIndexSchema>;

export function isValidPlayerIndex(value: unknown): value is PlayerIndex {
  return VALID_PLAYER_INDEXES.includes(value as PlayerIndex);
}
