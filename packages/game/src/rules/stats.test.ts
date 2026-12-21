import { describe, expect, test } from "bun:test";
import { sumArray } from "complete-common";
import { PaceRisk } from "../enums/PaceRisk.ts";
import { getVariantByRecipe } from "../gameData.ts";
import { MAX_NORMAL_HAND_SIZE } from "../generated/protocol.ts";
import { getDefaultVariant } from "../recipeDeck.ts";
import { getStartingDeckSize } from "./deck.ts";
import {
  getCluesStillUsable,
  getMinEfficiency,
  getPace,
  getPaceRisk,
  getStartingCluesUsable,
  getStartingPace,
} from "./stats.ts";

const DEFAULT_VARIANT = getDefaultVariant();
const BLACK_VARIANT = getVariantByRecipe("r-y-g-b-p-bk");
const CLUE_STARVED_VARIANT = getVariantByRecipe("r-y-g-b-p-t_starved");
const CARDS_PER_HAND_2_PLAYER = MAX_NORMAL_HAND_SIZE;
const CARDS_PER_HAND_4_PLAYER = MAX_NORMAL_HAND_SIZE - 1;
const CARDS_PER_HAND_2_PLAYER_ONE_EXTRA = CARDS_PER_HAND_2_PLAYER + 1;
const CARDS_PER_HAND_2_PLAYER_ONE_LESS = CARDS_PER_HAND_2_PLAYER - 1;

describe("getStartingPace", () => {
  test.each([
    ["2-player No Variant", 2, CARDS_PER_HAND_2_PLAYER, DEFAULT_VARIANT, 17],
    ["4-player No Variant", 4, CARDS_PER_HAND_4_PLAYER, DEFAULT_VARIANT, 13],
    ["2-player Black (6 Suits)", 2, CARDS_PER_HAND_2_PLAYER, BLACK_VARIANT, 17],
    ["4-player Black (6 Suits)", 4, CARDS_PER_HAND_4_PLAYER, BLACK_VARIANT, 13],
    [
      "2-player No Variant with one extra card",
      2,
      CARDS_PER_HAND_2_PLAYER_ONE_EXTRA,
      DEFAULT_VARIANT,
      15,
    ],
    [
      "2-player No Variant with one less card",
      2,
      CARDS_PER_HAND_2_PLAYER_ONE_LESS,
      DEFAULT_VARIANT,
      19,
    ],
  ] as const)("%s", (_name, numPlayers, cardsPerHand, variant, expected) => {
    expect(
      getStartingPace(
        getStartingDeckSize(numPlayers, cardsPerHand, variant),
        variant.maxScore,
        numPlayers,
      ),
    ).toBe(expected);
  });
});

describe("getMinEfficiency", () => {
  test("returns about 0.86 for 2-player No Variant", () => {
    expect(
      getMinEfficiency(2, 2, DEFAULT_VARIANT, CARDS_PER_HAND_2_PLAYER),
    ).toBeCloseTo(0.86);
  });

  test("returns about 1 for 4-player No Variant", () => {
    expect(
      getMinEfficiency(4, 4, DEFAULT_VARIANT, CARDS_PER_HAND_4_PLAYER),
    ).toBeCloseTo(1);
  });

  test("returns about 1 for 2-player Black (6 Suits)", () => {
    expect(
      getMinEfficiency(2, 2, BLACK_VARIANT, CARDS_PER_HAND_2_PLAYER),
    ).toBeCloseTo(1);
  });

  test("returns about 1.15 for 4-player Black (6 Suits)", () => {
    expect(
      getMinEfficiency(4, 4, BLACK_VARIANT, CARDS_PER_HAND_4_PLAYER),
    ).toBeCloseTo(1.15);
  });

  test("returns about 1.43 for 2-player Clue Starved (6 Suits)", () => {
    expect(
      getMinEfficiency(2, 2, CLUE_STARVED_VARIANT, CARDS_PER_HAND_2_PLAYER),
    ).toBeCloseTo(1.43);
  });

  test("returns about 1.58 for 4-player Clue Starved (6 Suits)", () => {
    expect(
      getMinEfficiency(4, 4, CLUE_STARVED_VARIANT, CARDS_PER_HAND_4_PLAYER),
    ).toBeCloseTo(1.58);
  });
});

describe("getPace", () => {
  test("is undefined when deckSize is 0", () => {
    expect(getPace(25, 0, 25, 4, false)).toBeUndefined();
  });

  test("returns +13 at the beginning of a 4-player No Variant game", () => {
    expect(getPace(0, 34, 25, 4, false)).toBe(13);
  });
});

describe("getPaceRisk", () => {
  test("is Zero when pace is 0", () => {
    expect(getPaceRisk(0, 4)).toBe(PaceRisk.Zero);
  });

  test("is Low when pace is undefined", () => {
    expect(getPaceRisk(undefined, 4)).toBe(PaceRisk.Low);
  });
});

describe("getCluesStillUsable", () => {
  const startingDeckSize = getStartingDeckSize(
    2,
    CARDS_PER_HAND_2_PLAYER,
    DEFAULT_VARIANT,
  );
  const startingCluesUsable = getStartingCluesUsable(
    2,
    startingDeckSize,
    DEFAULT_VARIANT,
  );

  // The score of each stack, the max score of each stack, the deck size, the length of the final
  // round, the clue tokens, and the clues still usable.
  test.each([
    [
      "discarding the first 5 gains a clue",
      [0, 0, 0, 0, 0],
      [5, 5, 5, 5, 4],
      startingDeckSize - 1,
      2,
      8,
      startingCluesUsable,
    ],
    [
      "discarding the second 5 does not gain a clue",
      [0, 0, 0, 0, 0],
      [5, 5, 5, 4, 4],
      startingDeckSize - 2,
      2,
      8,
      startingCluesUsable - 1,
    ],
    [
      "playing a 5 does not gain a possible clue (before)",
      [0, 0, 0, 0, 4],
      [5, 5, 5, 5, 5],
      26,
      5,
      4,
      17,
    ],
    [
      "playing a 5 does not gain a possible clue (after)",
      [0, 0, 0, 0, 5],
      [5, 5, 5, 5, 5],
      25,
      5,
      5,
      17,
    ],
    [
      "discarding a non-critical card does not gain a possible clue (before)",
      [0, 0, 0, 0, 0],
      [5, 5, 5, 5, 5],
      33,
      2,
      4,
      18,
    ],
    [
      "discarding a non-critical card does not gain a possible clue (after)",
      [0, 0, 0, 0, 0],
      [5, 5, 5, 5, 5],
      32,
      2,
      5,
      18,
    ],
    [
      "playing the last 1 in a 4-player game loses a clue (before)",
      [1, 1, 1, 1, 0],
      [5, 5, 5, 5, 5],
      27,
      4,
      4,
      18,
    ],
    [
      "playing the last 1 in a 4-player game loses a clue (after)",
      [1, 1, 1, 1, 1],
      [5, 5, 5, 5, 5],
      26,
      4,
      4,
      17,
    ],
    [
      "finishing an imperfect suit can lose a clue (before)",
      [3, 3, 3, 3, 3],
      [5, 5, 5, 5, 4],
      17,
      2,
      4,
      17,
    ],
    [
      "finishing an imperfect suit can lose a clue (after)",
      [3, 3, 3, 3, 4],
      [5, 5, 5, 5, 4],
      16,
      2,
      4,
      16,
    ],
    [
      "finishing an imperfect suit may not lose a clue (before)",
      [3, 3, 3, 3, 3],
      [5, 5, 5, 5, 4],
      16,
      3,
      4,
      16,
    ],
    [
      "finishing an imperfect suit may not lose a clue (after)",
      [3, 3, 3, 3, 4],
      [5, 5, 5, 5, 4],
      15,
      3,
      4,
      16,
    ],
    // 2 players: discard (5 clues), clue, play.
    [
      "the discard that draws the last card counts when the final round has a spare turn (2 players)",
      [5, 5, 5, 5, 4],
      [5, 5, 5, 5, 5],
      1,
      2,
      4,
      5,
    ],
    // 3 players: discard, discard (2 clues), clue, clue, play.
    [
      "the discard that draws the last card counts when the final round has a spare turn (3 players)",
      [5, 5, 5, 5, 4],
      [5, 5, 5, 5, 5],
      2,
      3,
      0,
      2,
    ],
    // 2 players, 2 cards left to play: both turns of the final round are plays.
    [
      "the discard that draws the last card does not count when the final round has no spare turn",
      [5, 5, 5, 4, 4],
      [5, 5, 5, 5, 5],
      2,
      2,
      0,
      1,
    ],
    // 4 players, 1 card left to play: discard, clue, discard, clue, play.
    [
      "spare turns of the final round allow a discard and then a clue",
      [5, 5, 5, 5, 4],
      [5, 5, 5, 5, 5],
      1,
      4,
      0,
      2,
    ],
  ] as const)(
    "%s",
    (
      _name,
      scorePerStack,
      maxScorePerStack,
      deckSize,
      endGameLength,
      currentClues,
      expected,
    ) => {
      expect(
        getCluesStillUsable({
          score: sumArray(scorePerStack),
          scorePerStack,
          maxScorePerStack,
          stackSize: DEFAULT_VARIANT.stackSize,
          deckSize,
          endGameLength,
          discardClueTokenValue: 1,
          suitCompleteClueTokenValue: 1,
          currentClues,
        }),
      ).toBe(expected);
    },
  );
});
