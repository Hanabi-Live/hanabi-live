import type { MAX_SUITS } from "../generated/protocol.ts";
import type { SuitIndex } from "./SuitIndex.ts";

/** The valid number of suits that can be in a game, from 1 to `MAX_SUITS`. */
export type NumSuits = Exclude<SuitIndex, 0> | typeof MAX_SUITS;
