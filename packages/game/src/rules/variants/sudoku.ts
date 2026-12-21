import type { Tuple } from "complete-common";
import {
  assertDefined,
  eRange,
  iRange,
  newArray,
  sumArray,
} from "complete-common";
import type { CardState } from "../../interfaces/CardState.ts";
import type { GameState } from "../../interfaces/GameState.ts";
import type { Variant } from "../../interfaces/Variant.ts";
import type { NumSuits } from "../../types/NumSuits.ts";
import type { Rank } from "../../types/Rank.ts";
import type { SuitIndex } from "../../types/SuitIndex.ts";
import type { CardCounts } from "../deck.ts";
import { getAllDiscardedSetForSuit, getDiscardHelpers } from "../deck.ts";

/**
 * Check if the card can still be played in a Sudoku variant. A stack without a start can start at
 * any unused rank, but only a start that still lets the game reach its max score counts.
 */
export function sudokuIsCardNeededForMaxScore(
  suitIndex: SuitIndex,
  rank: Rank,
  deck: readonly CardState[],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  const maxScores = getMaxScoresOfSuit(deck, variant, cardCounts, suitIndex);

  // Here, we check if we can play the specified card if we start the stack at `stackStart`. For
  // this, note that we can compare the difference of our card and the start with the longest play
  // sequence starting at the start, thereby checking if the specified rank is included.
  function isReached(stackStart: Rank) {
    const longestSequence =
      (rank - stackStart + variant.stackSize) % variant.stackSize;
    const score = maxScores[stackStart - 1];
    assertDefined(
      score,
      `Failed to find the max score for starting suit index ${suitIndex} at start rank: ${stackStart}`,
    );
    return score > longestSequence;
  }

  // Undefined until the suit's first card decides where the stack starts.
  const playStackStart = playStackStarts[suitIndex];
  if (playStackStart !== undefined) {
    return isReached(playStackStart);
  }

  // The other stacks without a start share the unused starts with this one.
  const otherMaxScores: Array<readonly number[]> = [];
  for (const [i, stackStart] of playStackStarts.entries()) {
    if (i !== suitIndex && stackStart === undefined) {
      otherMaxScores.push(
        getMaxScoresOfSuit(deck, variant, cardCounts, i as SuitIndex),
      );
    }
  }
  const unusedStarts = sudokuGetUnusedStackStartRanks(playStackStarts, variant);
  const scores = unusedStarts.map(
    (stackStart) =>
      (maxScores[stackStart - 1] ?? 0)
      + bestAssignmentScore(
        otherMaxScores,
        unusedStarts.filter((start) => start !== stackStart),
      ),
  );
  const maxScore = Math.max(...scores);

  return unusedStarts.some(
    (stackStart, i) => isReached(stackStart) && scores[i] === maxScore,
  );
}

/**
 * Whether a card is critical in a Sudoku variant: it is the last copy, and losing it lowers the max
 * score. A stack without a start can start at any unused rank. When two starts give the same max
 * score, losing a card that only one of them needs does not lower it.
 */
export function sudokuIsCardCritical(
  suitIndex: SuitIndex,
  rank: Rank,
  deck: readonly CardState[],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): boolean {
  const { isLastCopy } = getDiscardHelpers(cardCounts, deck);
  if (!isLastCopy(suitIndex, rank)) {
    return false;
  }

  if (playStackStarts[suitIndex] !== undefined) {
    return true;
  }

  // The stacks without a start share the unused starts.
  const unusedStarts = sudokuGetUnusedStackStartRanks(playStackStarts, variant);
  function bestScore(discardedSetOfSuit: ReadonlySet<Rank>) {
    const maxScoresPerStack: Array<readonly number[]> = [];
    for (const [i, stackStart] of playStackStarts.entries()) {
      if (stackStart !== undefined) {
        continue;
      }
      maxScoresPerStack.push(
        i === suitIndex
          ? sudokuWalkUpAll(discardedSetOfSuit, variant)
              .maxScoresForEachStartingValueOfSuit
          : getMaxScoresOfSuit(deck, variant, cardCounts, i as SuitIndex),
      );
    }
    return bestAssignmentScore(maxScoresPerStack, unusedStarts);
  }

  const allDiscardedSet = getAllDiscardedSetForSuit(
    variant,
    cardCounts,
    deck,
    suitIndex,
  );
  const withCard = new Set([...allDiscardedSet, rank]);
  return bestScore(withCard) < bestScore(allDiscardedSet);
}

/** The max score of a suit for each rank that its stack can start at. */
function getMaxScoresOfSuit(
  deck: readonly CardState[],
  variant: Variant,
  cardCounts: CardCounts,
  suitIndex: SuitIndex,
): readonly number[] {
  return sudokuWalkUpAll(
    getAllDiscardedSetForSuit(variant, cardCounts, deck, suitIndex),
    variant,
  ).maxScoresForEachStartingValueOfSuit;
}

/** The highest total score of the stacks, with each stack at a different one of the starts. */
function bestAssignmentScore(
  maxScoresPerStack: ReadonlyArray<readonly number[]>,
  starts: readonly Rank[],
): number {
  return bestAssignment(maxScoresPerStack, starts)?.score ?? 0;
}

/**
 * The assignment of the stacks to different starts with the highest total score. Of the assignments
 * with that score, it returns the first whose scores, sorted in ascending order, are
 * lexicographically smallest. It returns the score of each stack, or `undefined` when no assignment
 * exists.
 */
function bestAssignment(
  maxScoresPerStack: ReadonlyArray<readonly number[]>,
  starts: readonly Rank[],
): { score: number; scores: readonly number[] } | undefined {
  let best:
    | { score: number; scores: readonly number[]; sorted: readonly number[] }
    | undefined;
  for (const scores of getAssignments(maxScoresPerStack, starts)) {
    const score = sumArray(scores);
    const sorted = [...scores];
    sorted.sort((a, b) => a - b);
    if (
      best === undefined
      || score > best.score
      || (score === best.score
        && isLexicographicallySmaller(sorted, best.sorted))
    ) {
      best = {
        score,
        scores,
        sorted,
      };
    }
  }

  return best;
}

/**
 * Every way to put each stack at a different one of the starts, as the max score of each stack. The
 * stacks take the starts in lexicographic order: the first stack takes the first start first.
 */
function* getAssignments(
  maxScoresPerStack: ReadonlyArray<readonly number[]>,
  starts: readonly Rank[],
): Generator<readonly number[]> {
  const [first, ...rest] = maxScoresPerStack;
  if (first === undefined) {
    yield [];
    return;
  }

  for (const start of starts) {
    const otherStarts = starts.filter((other) => other !== start);
    for (const scores of getAssignments(rest, otherStarts)) {
      yield [first[start - 1] ?? 0, ...scores];
    }
  }
}

function isLexicographicallySmaller(
  array: readonly number[],
  other: readonly number[],
): boolean {
  for (const [i, value] of array.entries()) {
    const otherValue = other[i];
    if (otherValue !== undefined && value !== otherValue) {
      return value < otherValue;
    }
  }

  return false;
}

/**
 * For Sudoku variants, given the set of the ranks [1, 2, 3, 4, 5] that are all discarded, returns
 * an array for these ranks of the longest play sequences starting at these ranks (indexed 0 through
 * 4), and a boolean stating whether all ranks are still available, that is, whether the returned
 * array is [5, 5, 5, 5, 5].
 */
export function sudokuWalkUpAll(
  allDiscardedSet: ReadonlySet<Rank>,
  variant: Variant,
): {
  allMax: boolean;
  maxScoresForEachStartingValueOfSuit: Tuple<number, Rank>;
} {
  const maxScoresForEachStartingValueOfSuit = newArray(
    variant.stackSize,
    variant.stackSize,
  ) as Tuple<number, Rank>;
  let lastDead = 0;

  for (const currentRank of variant.ranks) {
    if (!allDiscardedSet.has(currentRank)) {
      continue;
    }

    // We hit a new dead rank.
    for (const writeRank of eRange(lastDead + 1, currentRank)) {
      const maxScore = currentRank - writeRank;
      maxScoresForEachStartingValueOfSuit[writeRank - 1] = maxScore;
    }

    maxScoresForEachStartingValueOfSuit[currentRank - 1] = 0;
    lastDead = currentRank;
  }

  // If no value was dead, we did not write anything so far, so we can just return.
  if (lastDead === 0) {
    return {
      allMax: true,
      maxScoresForEachStartingValueOfSuit,
    };
  }

  if (lastDead !== variant.stackSize) {
    // Here, we still need to write all "higher" values, adding the longest sequence starting at 1
    // to them.
    for (const writeRank of iRange(lastDead + 1, variant.stackSize)) {
      const scoreForStartingAt1 = maxScoresForEachStartingValueOfSuit[0];
      const scoreForPlayingUpToLargestRank = variant.stackSize + 1 - writeRank;
      const scoreWithWraparound =
        scoreForStartingAt1 + scoreForPlayingUpToLargestRank;
      const maxScore = Math.min(scoreWithWraparound, variant.stackSize);
      maxScoresForEachStartingValueOfSuit[writeRank - 1] = maxScore;
    }
  }

  return {
    allMax: false,
    maxScoresForEachStartingValueOfSuit,
  };
}

export function sudokuGetUnusedStackStartRanks(
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
): readonly Rank[] {
  return variant.ranks.filter((rank) => !playStackStarts.includes(rank));
}

/**
 * Returns the maximum score per stack (this is needed for endgame calculations, since the
 * distribution of playable cards to the stacks matters for how many clues we can get back before
 * the extra round starts). We find an optimum solution (in terms of score) such that the
 * distribution of the played cards to the stacks is lexicographically minimal (after sorting the
 * values) as well, since this allows for the most clues to be gotten back before the extra round.
 */
export function sudokuGetMaxScorePerStack(
  deck: readonly CardState[],
  playStackStarts: GameState["playStackStarts"],
  variant: Variant,
  cardCounts: CardCounts,
): Tuple<number, NumSuits> {
  const maxScorePerStack: number[] = [];
  const maxPartialScores: Array<readonly number[]> = [];
  const unassignedSuits: SuitIndex[] = [];

  // Find the suits for which we need to solve the assignment problem.
  for (const [i, stackStart] of playStackStarts.entries()) {
    const suitIndex = i as SuitIndex;

    const allDiscardedSet = getAllDiscardedSetForSuit(
      variant,
      cardCounts,
      deck,
      suitIndex,
    );
    const { allMax, maxScoresForEachStartingValueOfSuit } = sudokuWalkUpAll(
      allDiscardedSet,
      variant,
    );

    if (allMax) {
      maxScorePerStack[suitIndex] = variant.stackSize;
      continue;
    }

    if (stackStart !== undefined) {
      const score = maxScoresForEachStartingValueOfSuit[stackStart - 1];
      assertDefined(
        score,
        `Failed to find the max score for the starting suit index ${suitIndex} at start: ${stackStart}`,
      );
      maxScorePerStack[suitIndex] = score;
      continue;
    }

    maxPartialScores.push(maxScoresForEachStartingValueOfSuit);
    unassignedSuits.push(suitIndex);
  }

  // Solve the assignment problem. When no assignment exists, the stacks get 0.
  const best = bestAssignment(
    maxPartialScores,
    sudokuGetUnusedStackStartRanks(playStackStarts, variant),
  );
  for (const [localSuitIndex, suitIndex] of unassignedSuits.entries()) {
    maxScorePerStack[suitIndex] = best?.scores[localSuitIndex] ?? 0;
  }

  return maxScorePerStack as Tuple<number, NumSuits>;
}
