import type { CardOrder } from "../types/CardOrder.ts";
import type { ClueRank } from "../types/ClueRank.ts";
import type { PlayerIndex } from "../types/PlayerIndex.ts";
import type { Rank } from "../types/Rank.ts";
import type { SuitIndex } from "../types/SuitIndex.ts";
import type { SuitRankTuple } from "../types/SuitRankTuple.ts";
import type { Color } from "./Color.ts";

export interface CardState {
  readonly order: CardOrder;
  readonly location: "deck" | "discard" | "playStack" | PlayerIndex;
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;

  /**
   * A one-dimensional array of tuples. It contains a tuple for each specific card that is still
   * possible based on the clues touching the card so far. Do not access this by the index; filter
   * the array to find the remaining cards that you need.
   */
  readonly possibleCardsFromClues: readonly SuitRankTuple[];

  /**
   * A one-dimensional array of tuples. It contains a tuple for each specific card that is still
   * possible based on everything we know so far. Do not access this by the index; filter the array
   * to find the remaining cards that you need.
   */
  readonly possibleCards: readonly SuitRankTuple[];

  /**
   * A one-dimensional array of tuples. It contains a tuple for each specific card that is still
   * possible based on everything the player holding it should know so far. Do not access this by
   * the index; filter the array to find the remaining cards that you need.
   */
  readonly possibleCardsForEmpathy: readonly SuitRankTuple[];

  /** An array that specifies whether the card is revealed to a particular player index. */
  readonly revealedToPlayer: readonly boolean[];

  /**
   * We need this to highlight pips (such as in pink variants).
   *
   * The elements of this array will always be unique.
   */
  readonly positiveColorClues: readonly Color[];

  /**
   * We need this to highlight pips (such as in pink variants).
   *
   * The elements of this array will always be unique.
   */
  readonly positiveRankClues: readonly ClueRank[];

  readonly suitDetermined: boolean;
  readonly rankDetermined: boolean;
  readonly hasClueApplied: boolean;
  readonly numPositiveClues: number;
  readonly segmentFirstClued: number | undefined;
  readonly segmentDrawn: number | undefined;
  readonly segmentDiscarded: number | undefined;
  readonly segmentPlayed: number | undefined;

  /**
   * Whether the card is potentially in DDA. Since DDA status depends on the card's location and
   * empathy rather than just the identity of the card, it is tracked as a sub-property of
   * `CardState`, not `CardStatus`.
   */
  readonly inDoubleDiscard: boolean;

  /** Track whether the card is known-trash from empathy alone. */
  readonly isKnownTrashFromEmpathy: boolean;

  /** Needed so that we can animate a misplayed card differently from a discarded card. */
  readonly isMisplayed: boolean;

  /** Needed for special sound effects. */
  readonly dealtToStartingHand: boolean;

  /** Needed for special sound effects. */
  readonly firstCluedWhileOnChop: boolean | undefined;
}
