// What a move did to the score, which both game screens celebrate or warn about.

import type {
  CardOrder,
  GameState,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";

/** The parts of a game state whose changes the score shows. */
export type ScoreState = Pick<
  GameState,
  | "cardsRemainingInTheDeck"
  | "playStacks"
  | "clueTokens"
  | "score"
  | "discardStacks"
> & {
  readonly stats: Pick<GameState["stats"], "maxScore">;
};

export interface ScoreEvents {
  /** The last card left the deck, so each player has one more turn. */
  readonly emptyDeck: boolean;

  /** The suit whose stack the move completed, if any. */
  readonly completedSuitIndex: SuitIndex | undefined;

  /** The move gave the team a perfect score. The finale then replaces the stack's celebration. */
  readonly perfectScore: boolean;

  /** The clue tokens before the move, if it gave the team a clue back. */
  readonly previousClueTokens: number | undefined;

  /** The card that was lost, if the move lowered the maximum score. */
  readonly maxScoreDrop:
    { readonly lostCard: CardOrder | undefined } | undefined;
}

export function getScoreEvents(
  before: ScoreState,
  after: ScoreState,
  variant: Variant,
): ScoreEvents {
  const { stackSize, maxScore } = variant;
  const completed = after.playStacks.findIndex(
    (stack, suitIndex) =>
      stack.length === stackSize
      && before.playStacks[suitIndex]?.length === stackSize - 1,
  );

  let maxScoreDrop: ScoreEvents["maxScoreDrop"];
  if (after.stats.maxScore < before.stats.maxScore) {
    const discarded = new Set(before.discardStacks.flat());
    maxScoreDrop = {
      lostCard: after.discardStacks
        .flat()
        .find((order) => !discarded.has(order)),
    };
  }

  return {
    emptyDeck:
      after.cardsRemainingInTheDeck === 0 && before.cardsRemainingInTheDeck > 0,
    completedSuitIndex: completed === -1 ? undefined : (completed as SuitIndex),
    perfectScore: after.score === maxScore && before.score < maxScore,
    previousClueTokens:
      after.clueTokens > before.clueTokens ? before.clueTokens : undefined,
    maxScoreDrop,
  };
}
