import { describe, expect, test } from "bun:test";
import { PaceRisk } from "../enums/PaceRisk.ts";
import { getVariantByRecipe } from "../gameData.ts";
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
const CARDS_PER_HAND_2_PLAYER = 5;
const CARDS_PER_HAND_4_PLAYER = 4;
const CARDS_PER_HAND_2_PLAYER_ONE_EXTRA = CARDS_PER_HAND_2_PLAYER + 1;
const CARDS_PER_HAND_2_PLAYER_ONE_LESS = CARDS_PER_HAND_2_PLAYER - 1;

describe("getStartingPace", () => {
  test("returns 17 for 2-player No Variant", () => {
    expect(
      getStartingPace(
        getStartingDeckSize(2, CARDS_PER_HAND_2_PLAYER, DEFAULT_VARIANT),
        DEFAULT_VARIANT.suits.length * 5,
        2,
      ),
    ).toBe(17);
  });

  test("returns 13 for 4-player No Variant", () => {
    expect(
      getStartingPace(
        getStartingDeckSize(4, CARDS_PER_HAND_4_PLAYER, DEFAULT_VARIANT),
        DEFAULT_VARIANT.suits.length * 5,
        4,
      ),
    ).toBe(13);
  });

  test("returns 17 for 2-player Black (6 Suits)", () => {
    expect(
      getStartingPace(
        getStartingDeckSize(2, CARDS_PER_HAND_2_PLAYER, BLACK_VARIANT),
        BLACK_VARIANT.suits.length * 5,
        2,
      ),
    ).toBe(17);
  });

  test("returns 13 for 4-player Black (6 Suits)", () => {
    expect(
      getStartingPace(
        getStartingDeckSize(4, CARDS_PER_HAND_4_PLAYER, BLACK_VARIANT),
        BLACK_VARIANT.suits.length * 5,
        4,
      ),
    ).toBe(13);
  });

  test("returns 15 for 2-player No Variant with one extra card", () => {
    expect(
      getStartingPace(
        getStartingDeckSize(
          2,
          CARDS_PER_HAND_2_PLAYER_ONE_EXTRA,
          DEFAULT_VARIANT,
        ),
        DEFAULT_VARIANT.suits.length * 5,
        2,
      ),
    ).toBe(15);
  });

  test("returns 19 for 2-player No Variant with one less card", () => {
    expect(
      getStartingPace(
        getStartingDeckSize(
          2,
          CARDS_PER_HAND_2_PLAYER_ONE_LESS,
          DEFAULT_VARIANT,
        ),
        DEFAULT_VARIANT.suits.length * 5,
        2,
      ),
    ).toBe(19);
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
  test("discarding the first 5 gains a clue", () => {
    expect(
      getCluesStillUsable({
        score: 0,
        scorePerStack: [0, 0, 0, 0, 0],
        maxScorePerStack: [5, 5, 5, 5, 4],
        stackSize: 5,
        deckSize:
          getStartingDeckSize(2, CARDS_PER_HAND_2_PLAYER, DEFAULT_VARIANT) - 1,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 8,
      }),
    ).toBe(
      getStartingCluesUsable(
        2,
        getStartingDeckSize(2, CARDS_PER_HAND_2_PLAYER, DEFAULT_VARIANT),
        DEFAULT_VARIANT,
      ),
    );
  });
  test("discarding the second 5 does not gain a clue", () => {
    expect(
      getCluesStillUsable({
        score: 0,
        scorePerStack: [0, 0, 0, 0, 0],
        maxScorePerStack: [5, 5, 5, 4, 4],
        stackSize: 5,
        deckSize:
          getStartingDeckSize(2, CARDS_PER_HAND_2_PLAYER, DEFAULT_VARIANT) - 2,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 8,
      }),
    ).toBe(
      getStartingCluesUsable(
        2,
        getStartingDeckSize(2, CARDS_PER_HAND_2_PLAYER, DEFAULT_VARIANT),
        DEFAULT_VARIANT,
      ) - 1,
    );
  });
  test("playing a 5 does not gain a possible clue", () => {
    expect(
      getCluesStillUsable({
        score: 4,
        scorePerStack: [0, 0, 0, 0, 4],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 26,
        endGameLength: 5,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(17);
    expect(
      getCluesStillUsable({
        score: 5,
        scorePerStack: [0, 0, 0, 0, 5],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 25,
        endGameLength: 5,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 5,
      }),
    ).toBe(17);
  });
  test("discarding a non-critical card does not gain a possible clue", () => {
    expect(
      getCluesStillUsable({
        score: 0,
        scorePerStack: [0, 0, 0, 0, 0],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 33,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(18);
    expect(
      getCluesStillUsable({
        score: 0,
        scorePerStack: [0, 0, 0, 0, 0],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 32,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 5,
      }),
    ).toBe(18);
  });
  test("playing the last 1 in a 4-player game loses a clue", () => {
    expect(
      getCluesStillUsable({
        score: 4,
        scorePerStack: [1, 1, 1, 1, 0],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 27,
        endGameLength: 4,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(18);
    expect(
      getCluesStillUsable({
        score: 5,
        scorePerStack: [1, 1, 1, 1, 1],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 26,
        endGameLength: 4,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(17);
  });
  test("finishing an imperfect suit can lose a clue", () => {
    expect(
      getCluesStillUsable({
        score: 15,
        scorePerStack: [3, 3, 3, 3, 3],
        maxScorePerStack: [5, 5, 5, 5, 4],
        stackSize: 5,
        deckSize: 17,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(17);
    expect(
      getCluesStillUsable({
        score: 16,
        scorePerStack: [3, 3, 3, 3, 4],
        maxScorePerStack: [5, 5, 5, 5, 4],
        stackSize: 5,
        deckSize: 16,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(16);
  });
  test("finishing an imperfect suit may not lose a clue", () => {
    expect(
      getCluesStillUsable({
        score: 15,
        scorePerStack: [3, 3, 3, 3, 3],
        maxScorePerStack: [5, 5, 5, 5, 4],
        stackSize: 5,
        deckSize: 16,
        endGameLength: 3,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(16);
    expect(
      getCluesStillUsable({
        score: 16,
        scorePerStack: [3, 3, 3, 3, 4],
        maxScorePerStack: [5, 5, 5, 5, 4],
        stackSize: 5,
        deckSize: 15,
        endGameLength: 3,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(16);
  });
  test("the discard that draws the last card counts when the final round has a spare turn", () => {
    // 2 players: discard (5 clues), clue, play.
    expect(
      getCluesStillUsable({
        score: 24,
        scorePerStack: [5, 5, 5, 5, 4],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 1,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 4,
      }),
    ).toBe(5);
    // 3 players: discard, discard (2 clues), clue, clue, play.
    expect(
      getCluesStillUsable({
        score: 24,
        scorePerStack: [5, 5, 5, 5, 4],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 2,
        endGameLength: 3,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 0,
      }),
    ).toBe(2);
  });
  test("the discard that draws the last card does not count when the final round has no spare turn", () => {
    // 2 players, 2 cards left to play: both turns of the final round are plays.
    expect(
      getCluesStillUsable({
        score: 23,
        scorePerStack: [5, 5, 5, 4, 4],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 2,
        endGameLength: 2,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 0,
      }),
    ).toBe(1);
  });
  test("spare turns of the final round allow a discard and then a clue", () => {
    // 4 players, 1 card left to play: discard, clue, discard, clue, play.
    expect(
      getCluesStillUsable({
        score: 24,
        scorePerStack: [5, 5, 5, 5, 4],
        maxScorePerStack: [5, 5, 5, 5, 5],
        stackSize: 5,
        deckSize: 1,
        endGameLength: 4,
        discardClueTokenValue: 1,
        suitCompleteClueTokenValue: 1,
        currentClues: 0,
      }),
    ).toBe(2);
  });
});
