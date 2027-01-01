import type { z } from "zod";
import type { Pip } from "../enums/Pip.ts";
import type { catalogSpecialRankSchema } from "../generated/protocol.ts";
import type { BasicRank, Rank } from "../types/Rank.ts";
import type { CatalogFlags } from "./CatalogFlags.ts";
import type { Color } from "./Color.ts";
import type { Suit } from "./Suit.ts";
import type { VariantJson } from "./VariantJson.ts";

/**
 * - `suits` and `clueColors` are object arrays instead of string arrays.
 * - `specialRanks` is always present, and its flags are always set.
 * - `criticalRanks` and `abundantRanks` are always present.
 * - `stackSize` can be the default of 5, which the catalog omits.
 */
type VariantJsonModified = CatalogFlags<
  Omit<
    VariantJson,
    | "suits"
    | "clueColors"
    | "specialRanks"
    | "criticalRanks"
    | "abundantRanks"
    | "stackSize"
  >
>;

/** A rank that clues touch in a special way, such as the ones in "Rainbow-Ones". */
export type SpecialRank = CatalogFlags<
  z.infer<typeof catalogSpecialRankSchema>
>;

export interface Variant extends VariantJsonModified {
  readonly suits: readonly Suit[];
  readonly clueColors: readonly Color[];
  readonly specialRanks: readonly SpecialRank[];
  readonly criticalRanks: readonly Rank[];
  readonly abundantRanks: readonly Rank[];
  readonly stackSize: BasicRank;

  // Computed values
  readonly ranks: readonly Rank[];

  /** Some suits have "auto" pips, meaning that they must be computed per-variant. */
  readonly pips: readonly Pip[];
  readonly maxScore: number;
  readonly hasInverted: boolean;
}
