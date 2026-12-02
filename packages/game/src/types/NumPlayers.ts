import type { z } from "zod";
import { VALID_NUM_PLAYERS } from "../constants.ts";
import type { numPlayersSchema } from "../generated/protocol.ts";

export type NumPlayers = z.infer<typeof numPlayersSchema>;

export function isValidNumPlayers(value: unknown): value is NumPlayers {
  return VALID_NUM_PLAYERS.includes(value as NumPlayers);
}
