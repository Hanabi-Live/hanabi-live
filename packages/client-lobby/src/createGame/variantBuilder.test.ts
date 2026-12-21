import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { getRecipeName, getSuit, suitFlagSchema } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
// eslint-disable-next-line import-x/no-relative-packages -- The game library has no catalog.
import { TEST_VARIANT_RECIPES } from "../../../game/test/testVariants.ts";
import { setTestVariantNames } from "../test/variantNames.ts";
import {
  canBeCritical,
  dropUselessCopyRules,
  dropUselessReversals,
  dropUselessRules,
  getAbundantBlockReason,
  getChangeBlockReason,
  getCriticalRankBlockReason,
  getFlagBlockReason,
  getNumSuitsBlockReason,
  getReverseBlockReason,
  getScarceBlockReason,
  getSmallDeckBlockReason,
  getSpecialRankBlockReason,
  getSuitBlockReason,
  getSuitToggleBlockReason,
  getUselessInvertReason,
  getUselessReverseReason,
} from "./variantBlockReasons.ts";
import type { Choice } from "./variantBuilder.ts";
import {
  getChoice,
  getChosenSuitIds,
  getFlagTooltip,
  getFlaggedSuitIds,
  getIncompleteReason,
  getMaxSuits,
  getMissingSuits,
  getNoRoomReason,
  getNumSuits,
  getOtherVersion,
  getParts,
  getRecipe,
  setNumSuits,
  setRankRule,
  toggleAbundantRank,
  toggleCriticalRank,
  toggleDark,
  toggleFlag,
  toggleScarceOnes,
  toggleSuit,
  toggleSuitFlag,
} from "./variantBuilder.ts";
import { getSuitDescription } from "./variantDescriptions.ts";

// The server sends the names of the variants.
setTestVariantNames();

const FIVE_SUITS = getChoice("r-y-g-b-p");

function build(
  choice: Choice,
  ...steps: ReadonlyArray<(c: Choice) => Choice>
): Choice {
  let current = choice;
  for (const step of steps) {
    current = step(current);
  }
  return current;
}

function rule(code: string) {
  const found = getParts().specialRanks.find((p) => p.code === code);
  if (found === undefined) {
    throw new Error(`No special rank "${code}".`);
  }
  return found;
}

function suitPart(id: string) {
  const found = getParts().suits.find((p) => p.id === id);
  if (found === undefined) {
    throw new Error(`No suit "${id}".`);
  }
  return found;
}

describe("variant builder", () => {
  test("writes back each recipe that it reads", () => {
    const recipes = [
      ...TEST_VARIANT_RECIPES,
      ...CURATED_VARIANT_GROUPS.flatMap(({ recipes: group }) => group),
      // The server gives a table the most canonical recipe of its game, which can leave out Red.
      "y-g-tomato-mahogany-carrot",
      // A deck in an order that the builder does not make.
      "tomato-p-r-mahogany.rev",
    ];
    const missed = recipes.filter(
      (recipe) => getRecipe(getChoice(recipe)) !== recipe,
    );
    expect(missed).toEqual([]);
  });

  test("adds the first normal suit that a deck does not have", () => {
    const choice = getChoice("y-g-tomato-mahogany-carrot");
    expect(getRecipe(setNumSuits(choice, 6))).toBe(
      "r-y-g-tomato-mahogany-carrot",
    );
  });

  test("makes a variant that the catalog does not have", () => {
    const choice = build(
      setNumSuits(FIVE_SUITS, 6),
      (c) => toggleSuit(c, "bk"),
      (c) => toggleSuit(c, "ra"),
    );
    expect(getRecipe(choice)).toBe("r-y-g-b-bk-ra");
    expect(getRecipeName(getRecipe(choice))).toBe("Black & Rainbow (6 Suits)");

    const combined = build(
      choice,
      (c) => setRankRule(c, 3, "pi"),
      toggleScarceOnes,
      (c) => toggleSuitFlag(c, "bk", suitFlagSchema.enum.rev),
      (c) => toggleFlag(c, "funnels"),
      (c) => toggleFlag(c, "duck"),
    );
    expect(getRecipe(combined)).toBe(
      "r-y-g-b-bk.rev-ra_3pi_1scarce_duck_funnels",
    );
    expect(getRecipeName(getRecipe(combined))).toBe(
      "Duck & Funnels & Pink-Threes & Scarce Ones & Black Reversed & Rainbow (6 Suits)",
    );
  });

  test("gives several ranks a special rule", () => {
    const choice = build(
      FIVE_SUITS,
      (c) => setRankRule(c, 5, "br"),
      (c) => setRankRule(c, 1, "pi"),
    );
    expect(getRecipe(choice)).toBe("r-y-g-b-p_1pi_5br");

    // A rank has one rule, but a rule can be on several ranks.
    expect(getRecipe(setRankRule(choice, 5, "ra"))).toBe("r-y-g-b-p_1pi_5ra");
    expect(getRecipe(setRankRule(choice, 2, "pi"))).toBe(
      "r-y-g-b-p_1pi_2pi_5br",
    );

    expect(getRecipe(setRankRule(choice, 5, undefined))).toBe("r-y-g-b-p_1pi");
  });

  test("turns off a rule that cannot be on with the one that turns on", () => {
    const duck = toggleFlag(toggleFlag(FIVE_SUITS, "cowpig"), "duck");
    expect([...duck.flags]).toEqual(["duck"]);
    expect([...toggleFlag(duck, "cowpig").flags]).toEqual(["cowpig"]);
    const chimneys = toggleFlag(toggleFlag(FIVE_SUITS, "funnels"), "chimneys");
    expect([...chimneys.flags]).toEqual(["chimneys"]);
    const muted = build(
      FIVE_SUITS,
      (c) => toggleFlag(c, "cb"),
      (c) => toggleFlag(c, "alt"),
      (c) => toggleFlag(c, "cowpig"),
      (c) => toggleFlag(c, "cm"),
    );
    expect([...muted.flags]).toEqual(["cm"]);
    expect([...toggleFlag(muted, "cowpig").flags]).toEqual(["cowpig"]);
    const numberMuted = toggleFlag(toggleFlag(FIVE_SUITS, "cowpig"), "nm");
    expect([...numberMuted.flags]).toEqual(["nm"]);
    const synesthesia = toggleFlag(toggleFlag(FIVE_SUITS, "cowpig"), "syn");
    expect([...synesthesia.flags]).toEqual(["syn"]);
  });

  test("turns off a rule that leaves the new rule without the clues that it needs", () => {
    for (const [first, second] of [
      // No clue could be given.
      ["cm", "nm"],
      ["nm", "cm"],
      ["cm", "syn"],
      ["syn", "cm"],
      // Synesthesia leaves only one type of clue.
      ["alt", "syn"],
      ["syn", "alt"],
    ] as const) {
      const both = toggleFlag(toggleFlag(FIVE_SUITS, first), second);
      expect([...both.flags], `${first} then ${second}`).toEqual([second]);
    }
  });

  test("turns off a copy rule that a dropped reversal leaves with nothing to change", () => {
    // Critical Fives changes only the three 5s of a reversed suit. Number Mute ends the reversal.
    const muted = toggleFlag(getChoice("r-y-g-b-p.rev_1crit_5crit"), "nm");
    expect(getRecipe(dropUselessRules(muted))).toBe("r-y-g-b-p_1crit_nm");
  });

  test("turns off a rule that the rank clues leave nothing to change", () => {
    for (const [first, second] of [
      ["syn", "nm"],
      ["nm", "syn"],
      ["nb", "syn"],
      ["syn", "oe"],
      ["nm", "oe"],
      ["syn", "funnels"],
      ["nm", "chimneys"],
      ["oe", "funnels"],
      ["chimneys", "oe"],
    ] as const) {
      const both = toggleFlag(toggleFlag(FIVE_SUITS, first), second);
      expect([...both.flags], `${first} then ${second}`).toEqual([second]);
    }
  });

  test("pairs a blind rule with a rule for which cards its clues touch only without Empty Clues", () => {
    // Without Empty Clues, a blind clue must match a card, so the rule changes which hands may get
    // the clue.
    const emptyClues = toggleFlag(FIVE_SUITS, "emptyclues");
    for (const [first, second] of [
      ["cb", "syn"],
      ["syn", "cb"],
      ["nb", "oe"],
      ["funnels", "nb"],
    ] as const) {
      const both = toggleFlag(toggleFlag(FIVE_SUITS, first), second);
      expect([...both.flags], `${first} then ${second}`).toEqual([
        first,
        second,
      ]);
      const withEmptyClues = toggleFlag(toggleFlag(emptyClues, first), second);
      expect(
        [...withEmptyClues.flags],
        `Empty Clues, ${first} then ${second}`,
      ).toEqual(["emptyclues", second]);
    }
    // Empty Clues turns off the blind rule.
    const blindOddsAndEvens = getChoice("r-y-g-b-p_nb_oe");
    expect(getFlagTooltip(blindOddsAndEvens, "emptyclues")).toContain(
      "Turns off Number Blind.",
    );
    expect(getRecipe(toggleFlag(blindOddsAndEvens, "emptyclues"))).toBe(
      "r-y-g-b-p_emptyclues_oe",
    );
  });

  test("blocks a special rank whose rank rule changes nothing", () => {
    for (const [recipe, code] of [
      ["r-y-g-b-p_nm", "pi"],
      ["r-y-g-b-p_syn", "br"],
      ["r-y-g-b-p_oe", "de"],
      ["r-y-g-b-p_emptyclues_nb", "de"],
      ["r-y-g-b-p_funnels", "om"],
    ] as const) {
      expect(
        getSpecialRankBlockReason(getChoice(recipe), 1, rule(code)),
        `${recipe} ${code}`,
      ).toBeDefined();
    }
    // Omni-Ones also changes the color clues.
    expect(
      getSpecialRankBlockReason(getChoice("r-y-g-b-p_nm"), 1, rule("om")),
    ).toBeUndefined();
    expect(
      getSpecialRankBlockReason(getChoice("r-y-g-b-p"), 1, rule("de")),
    ).toBeUndefined();
    // Without Empty Clues, a Number Blind clue must match a card, so Deceptive-Ones changes which
    // hands may get a 1 clue.
    expect(
      getSpecialRankBlockReason(getChoice("r-y-g-b-p_nb"), 1, rule("de")),
    ).toBeUndefined();
    for (const flag of ["nm", "syn", "oe", "funnels"] as const) {
      expect(
        getFlagBlockReason(getChoice("r-y-g-b-p_1de"), flag),
        flag,
      ).toBeDefined();
    }
    expect(
      getFlagBlockReason(getChoice("r-y-g-b-p_1de"), "nb"),
    ).toBeUndefined();
    expect(
      getFlagBlockReason(getChoice("r-y-g-b-p_1de_nb"), "emptyclues"),
    ).toBe(
      "With Number Blind and Empty Clues, the Deceptive rule would change nothing.",
    );
    expect(
      getFlagBlockReason(getChoice("r-y-g-b-p_1om"), "nm"),
    ).toBeUndefined();
  });

  test("blocks a clue rule of a type of clue that touches nothing", () => {
    function suit(id: string) {
      const part = getParts().suits.find((p) => p.id === id);
      expect(part).toBeDefined();
      return part!.suit;
    }
    const colorMute = toggleFlag(FIVE_SUITS, "cm");
    expect(getSuitBlockReason(colorMute, suit("ra"))).toBe(
      "Color Mute leaves no color clue that touches a card, so the color rule of Rainbow would change nothing.",
    );
    expect(getSuitBlockReason(colorMute, suit("tomato"))).toContain(
      "color rule of Tomato",
    );
    // Pink's rule is for rank clues, which still touch cards.
    expect(getSuitBlockReason(colorMute, suit("pi"))).toBeUndefined();
    // Without Empty Clues, a Number Blind clue must match a card, so Pink changes which hands may
    // get a rank clue.
    const numberBlind = toggleFlag(FIVE_SUITS, "nb");
    expect(getSuitBlockReason(numberBlind, suit("pi"))).toBeUndefined();
    expect(
      getSuitBlockReason(toggleFlag(numberBlind, "emptyclues"), suit("pi")),
    ).toContain("rank rule of Pink");

    const omni = getParts().specialRanks.find(({ code }) => code === "om");
    const pink = getParts().specialRanks.find(({ code }) => code === "pi");
    expect(omni).toBeDefined();
    expect(pink).toBeDefined();
    expect(getSpecialRankBlockReason(colorMute, 1, omni!)).toContain(
      "color rule of Omni",
    );
    expect(getSpecialRankBlockReason(colorMute, 1, pink!)).toBeUndefined();

    const rainbow = toggleSuit(FIVE_SUITS, "ra");
    expect(getFlagBlockReason(rainbow, "cm")).toBe(
      "Rainbow has a color rule, which needs color clues that touch cards.",
    );
    expect(getFlagBlockReason(rainbow, "nm")).toBeUndefined();
    const nullOnes = setRankRule(FIVE_SUITS, 1, "nu");
    expect(getFlagBlockReason(nullOnes, "cb")).toBeUndefined();
    expect(
      getFlagBlockReason(toggleFlag(nullOnes, "emptyclues"), "cb"),
    ).toContain("Null has a color rule");
    expect(getFlagBlockReason(toggleFlag(nullOnes, "cb"), "emptyclues")).toBe(
      "With Color Blind and Empty Clues, the color rule of Null would change nothing.",
    );
  });

  test("blocks a change that leaves a deck too small for any game", () => {
    const oneSuit = getChoice("r");
    // One suit has 10 cards. Critical Ones leaves 8, which two players hold with One Less Card.
    expect(getCriticalRankBlockReason(oneSuit, 1)).toBe(
      "This deck would have 8 cards, too few to deal to 2 players.",
    );
    expect(getCriticalRankBlockReason(getChoice("r-y"), 1)).toBeUndefined();
    // Up or Down has one 1 and one START card for each suit, so the suit has 9 cards.
    expect(getFlagBlockReason(oneSuit, "updown")).toBeUndefined();
    // Scarce Ones leaves 9.
    expect(getScarceBlockReason(oneSuit)).toBeUndefined();
    expect(
      getSmallDeckBlockReason(oneSuit, toggleSuit(oneSuit, "bk")),
    ).toContain("5 cards");
    // A Sudoku stack has one rank for each suit, so a dark suit in a deck of two suits has 2 cards.
    const sudoku = getChoice("r-y-bk_sudoku");
    expect(getSmallDeckBlockReason(sudoku, setNumSuits(sudoku, 2))).toContain(
      "6 cards",
    );
    const twoSuits = getChoice("r-y_1crit_2crit");
    expect(
      getSmallDeckBlockReason(twoSuits, setNumSuits(twoSuits, 1)),
    ).toContain("7 cards");
    // A Sudoku deck of one dark suit has one card.
    const oneSudoku = getChoice("r_sudoku");
    expect(
      getSmallDeckBlockReason(oneSudoku, toggleSuit(oneSudoku, "bk")),
    ).toBe("This deck would have 1 card, too few to deal to 2 players.");
  });

  test("blocks a special rank above the ranks of a Sudoku deck", () => {
    // A Sudoku stack has one rank for each suit, so four suits have no 5.
    const sudoku = getChoice("r-y-g-b_4ra_sudoku");
    const rainbowFives = setRankRule(
      setRankRule(sudoku, 4, undefined),
      5,
      "ra",
    );
    expect(getChangeBlockReason(sudoku, rainbowFives)).toBe(
      "A Sudoku deck with 4 suits has the ranks 1 to 4, so the Rainbow rule on the 5s would change nothing.",
    );
    const rainbowThrees = setRankRule(
      setRankRule(sudoku, 4, undefined),
      3,
      "ra",
    );
    expect(getChangeBlockReason(sudoku, rainbowThrees)).toBeUndefined();
    // Sudoku cannot turn on while a rule is on a rank that it takes away.
    expect(getFlagBlockReason(getChoice("r-y-g-b_5ra"), "sudoku")).toContain(
      "the Rainbow rule on the 5s would change nothing",
    );
    expect(
      getFlagBlockReason(getChoice("r-y-g-b-p_5ra"), "sudoku"),
    ).toBeUndefined();
    // The deck cannot lose the suit that gives it the rank.
    expect(getChangeBlockReason(sudoku, setNumSuits(sudoku, 3))).toContain(
      "the Rainbow rule on the 4s would change nothing",
    );
    // A special rank cannot go on a rank that the deck does not have.
    const twoSuits = getChoice("r-y_1ra_sudoku");
    expect(getSpecialRankBlockReason(twoSuits, 3, rule("br"))).toContain(
      "has the ranks 1 to 2",
    );
  });

  test("blocks the special rank that removes the last rank clue", () => {
    const fourPink = getChoice("r-y-g-b-p_1pi_2pi_3pi_4pi");
    expect(getSpecialRankBlockReason(fourPink, 5, rule("pi"))).toBe(
      "Each rank would have a rule that removes its rank clue, so the deck would have no rank clue. Turn on Number Mute to play without rank clues.",
    );
    // Rainbow-Fives keeps the 5 clue.
    expect(getSpecialRankBlockReason(fourPink, 5, rule("ra"))).toBeUndefined();
    // A Sudoku deck of three suits has three rank clues.
    const sudoku = getChoice("r-y-g_1pi_2pi_sudoku");
    expect(getSpecialRankBlockReason(sudoku, 3, rule("br"))).toContain(
      "no rank clue",
    );
    const threePink = getChoice("r-y-g_1pi_2pi_3pi");
    expect(getFlagBlockReason(threePink, "sudoku")).toContain("no rank clue");
  });

  test("blocks a change that leaves Duck or Cow and Pig with too few clues", () => {
    // With one suit and no rank clues, the only clue is red.
    expect(getFlagBlockReason(getChoice("r_nm"), "duck")).toBe(
      "This deck would have 1 clue, so Duck would hide nothing.",
    );
    expect(getFlagBlockReason(getChoice("r_duck"), "nm")).toBe(
      "This deck would have 1 clue, so Duck would hide nothing.",
    );
    expect(getFlagBlockReason(getChoice("r-y_nm"), "duck")).toBeUndefined();
    const twoSuits = getChoice("r-y_duck_nm");
    expect(getChangeBlockReason(twoSuits, setNumSuits(twoSuits, 1))).toBe(
      "This deck would have 1 clue, so Duck would hide nothing.",
    );
    // Cow and Pig hides which color or which rank, so a type needs two clues.
    const oddsAndEvens = getChoice("r-y_1pi_2pi_3pi_4pi_cowpig");
    expect(
      getChangeBlockReason(oddsAndEvens, setNumSuits(oddsAndEvens, 1)),
    ).toBe(
      "This deck would have 1 color clue and 1 rank clue, so Cow and Pig would hide nothing.",
    );
    expect(
      getFlagBlockReason(getChoice("r_1pi_2pi_3pi_4pi"), "cowpig"),
    ).toContain("Cow and Pig would hide nothing");
    expect(getFlagBlockReason(getChoice("r-y"), "cowpig")).toBeUndefined();
    // A problem that the deck already has does not block another change.
    expect(
      getFlagBlockReason(getChoice("r_duck_nm"), "updown"),
    ).toBeUndefined();
  });

  test("says which rules a rule turns off", () => {
    const blind = toggleFlag(FIVE_SUITS, "nb");
    expect(getFlagTooltip(blind, "nm")).toContain("Turns off Number Blind.");
    expect(getFlagTooltip(blind, "nb")).not.toContain("Turns off");
    expect(
      getFlagTooltip(
        toggleSuitFlag(FIVE_SUITS, "p", suitFlagSchema.enum.rev),
        "sudoku",
      ),
    ).toContain("Ends every reversed suit.");
  });

  test("knows when a critical rank changes the deck", () => {
    expect(canBeCritical(FIVE_SUITS, 5)).toBe(false);
    expect(canBeCritical(FIVE_SUITS, 4)).toBe(true);
    expect(
      canBeCritical(
        toggleSuitFlag(FIVE_SUITS, "p", suitFlagSchema.enum.rev),
        5,
      ),
    ).toBe(true);
    expect(canBeCritical(toggleFlag(FIVE_SUITS, "sudoku"), 5)).toBe(true);
    expect(canBeCritical(toggleFlag(FIVE_SUITS, "updown"), 1)).toBe(false);
  });

  test("makes several ranks critical, from the lowest up", () => {
    const choice = build(
      FIVE_SUITS,
      (c) => toggleCriticalRank(c, 4),
      (c) => toggleCriticalRank(c, 2),
    );
    expect(getRecipe(choice)).toBe("r-y-g-b-p_2crit_4crit");
    expect(getChoice(getRecipe(choice))).toEqual(choice);
    expect(getRecipe(toggleCriticalRank(choice, 4))).toBe("r-y-g-b-p_2crit");
  });

  test("turns off Scarce Ones when it changes nothing", () => {
    const scarce = toggleScarceOnes(FIVE_SUITS);
    const critical = dropUselessCopyRules(toggleCriticalRank(scarce, 1));
    expect(getRecipe(critical)).toBe("r-y-g-b-p_1crit");
    expect(getScarceBlockReason(critical)).toBe("Every 1 is already critical.");
    const upOrDown = dropUselessCopyRules(toggleFlag(scarce, "updown"));
    expect(getRecipe(upOrDown)).toBe("r-y-g-b-p_updown");
    expect(getScarceBlockReason(upOrDown)).toBeDefined();
    expect(getScarceBlockReason(FIVE_SUITS)).toBeUndefined();
  });

  test("blocks a reversal that changes nothing", () => {
    for (const [recipe, id] of [
      ["r-y-g-b-br", "br"],
      ["r-y-g-b-p-nu.dark", "nu.dark"],
      ["r-y-g-b-pi_1de", "pi"],
      ["r-y-g-b-p_oe", "p"],
      ["r-y-g-b-p_nm", "p"],
    ] as const) {
      expect(getUselessReverseReason(getChoice(recipe), id)).toBeDefined();
    }
    for (const [recipe, id] of [
      ["r-y-g-b-p", "p"],
      ["r-y-g-b-br_1scarce", "br"],
      ["r-y-g-b-br_4crit", "br"],
      ["r-y-g-b-br_1ra", "br"],
      ["r-y-g-b-pi_syn", "pi"],
      // The inverted rank is the last card of the reversed suit, not the first.
      ["r-y-g-b-br_1or", "br"],
    ] as const) {
      expect(getUselessReverseReason(getChoice(recipe), id)).toBeUndefined();
    }
    const orangeOnes = dropUselessRules(getChoice("r-y-g-b-br.rev_1or"));
    expect(getRecipe(orangeOnes)).toBe("r-y-g-b-br.rev_1or");
    const scarce = getChoice("r-y-g-b-br.rev_1scarce");
    expect(getRecipe(dropUselessReversals(scarce))).toBe(
      "r-y-g-b-br.rev_1scarce",
    );
    const plain = dropUselessReversals(toggleScarceOnes(scarce));
    expect(getRecipe(plain)).toBe("r-y-g-b-br");
    const useless = TEST_VARIANT_RECIPES.flatMap((recipe) => {
      const choice = getChoice(recipe);
      return [...getFlaggedSuitIds(choice, suitFlagSchema.enum.rev)]
        .filter((id) => getUselessReverseReason(choice, id) !== undefined)
        .map((id) => `${recipe} ${id}`);
    });
    expect(useless).toEqual([]);
  });

  test("blocks turning off a rule that the rest of the recipe needs", () => {
    // Without Number Mute, the Omni ranks would remove every rank clue, which the server refuses.
    const muted = getChoice("r-y-g-b-p_1om_2om_3om_4om_5om_nm");
    expect(getFlagBlockReason(muted, "nm")).toContain("no rank clue");
    expect(
      getFlagBlockReason(getChoice("r-y-g-b-p_1om_nm"), "nm"),
    ).toBeUndefined();
  });

  test("blocks a change of suits that leaves a rule nothing to change", () => {
    // Tangerine has two clue colors. Red alone would leave Duck one clue to hide.
    const tangerine = getChoice("tangerine_duck_nm");
    expect(
      getSuitToggleBlockReason(tangerine, suitPart("tangerine")),
    ).toContain("would hide nothing");
    expect(
      getSuitToggleBlockReason(getChoice("r-y-g-b-ra"), suitPart("ra")),
    ).toBeUndefined();
    expect(
      getSuitToggleBlockReason(FIVE_SUITS, suitPart("ra")),
    ).toBeUndefined();
  });

  test("blocks an inverted rank in a deck of inverted suits", () => {
    expect(getSpecialRankBlockReason(getChoice("or"), 1, rule("or"))).toContain(
      "inverted already",
    );
    expect(
      getSpecialRankBlockReason(getChoice("r-or"), 1, rule("or")),
    ).toBeUndefined();
  });

  test("blocks an abundant rank that conflicts with another copy rule", () => {
    const abundant = toggleAbundantRank(FIVE_SUITS, 2);
    expect(getRecipe(abundant)).toBe("r-y-g-b-p_2abundant");
    expect(getChoice(getRecipe(abundant))).toEqual(abundant);
    expect(getAbundantBlockReason(FIVE_SUITS, 2)).toBeUndefined();

    // A critical rank has one copy, so it cannot also be abundant, and the other way around.
    const critical = toggleCriticalRank(FIVE_SUITS, 2);
    expect(getAbundantBlockReason(critical, 2)).toBe("Every 2 is critical.");
    expect(getCriticalRankBlockReason(abundant, 2)).toBe(
      "Every 2 is abundant.",
    );

    // Scarce Ones and Abundant Ones cancel each other out.
    const scarce = toggleScarceOnes(FIVE_SUITS);
    expect(getAbundantBlockReason(scarce, 1)).toBeDefined();
    // Scarce Ones blocks Critical Ones, as Critical Ones blocks Scarce Ones.
    expect(getCriticalRankBlockReason(scarce, 1)).toBe("Every 1 is scarce.");
    expect(getCriticalRankBlockReason(scarce, 2)).toBeUndefined();
    const abundantOnes = toggleAbundantRank(FIVE_SUITS, 1);
    expect(getScarceBlockReason(abundantOnes)).toBeDefined();

    // A dark suit has one copy of each card.
    const dark = getChoice("r-y-g-b-ra.dark");
    expect(getAbundantBlockReason(dark, 3)).toBeUndefined();
    expect(getAbundantBlockReason(getChoice("ra.dark"), 3)).toBe(
      "No suit of this deck can have another 3.",
    );

    // Every rank can be abundant at once, in a deck of the most suits.
    let everyRank = setNumSuits(FIVE_SUITS, 6);
    for (const rank of [1, 2, 3, 4, 5]) {
      expect(getAbundantBlockReason(everyRank, rank)).toBeUndefined();
      everyRank = toggleAbundantRank(everyRank, rank);
    }
    expect(getRecipe(everyRank)).toBe(
      "r-y-g-b-p-t_1abundant_2abundant_3abundant_4abundant_5abundant",
    );
  });

  test("makes a suit inverted", () => {
    const inverted = toggleSuitFlag(
      toggleSuit(FIVE_SUITS, "ra"),
      "ra",
      suitFlagSchema.enum.inv,
    );
    expect(getRecipe(inverted)).toBe("r-y-g-b-ra.inv");
    expect(getChoice(getRecipe(inverted))).toEqual(inverted);
    const both = toggleSuitFlag(inverted, "ra", suitFlagSchema.enum.rev);
    expect(getRecipe(both)).toBe("r-y-g-b-ra.rev.inv");
    expect(getChoice(getRecipe(both))).toEqual(both);

    // A dark swap keeps the suit inverted, and a removed suit is not inverted anymore.
    expect(getRecipe(toggleDark(inverted, "ra"))).toBe("r-y-g-b-ra.dark.inv");
    expect(getRecipe(toggleSuit(inverted, "ra"))).toBe("r-y-g-b-p");

    // Orange is inverted already, and so is a suit whose every rank is an inverted special rank.
    const orange = toggleSuit(FIVE_SUITS, "or");
    expect(getUselessInvertReason(orange, "or")).toBe(
      "Orange is inverted already.",
    );
    expect(getUselessInvertReason(orange, "r")).toBeUndefined();
    const everyRank = getChoice("r-y-g-b-p.inv_1or_2or_3or_4or_5or");
    expect(getUselessInvertReason(everyRank, "p")).toBeDefined();
    expect(getRecipe(dropUselessRules(everyRank))).toBe(
      "r-y-g-b-p_1or_2or_3or_4or_5or",
    );
  });

  test("ends every reversal when Up or Down or Sudoku turns on", () => {
    const reversed = toggleSuitFlag(FIVE_SUITS, "p", suitFlagSchema.enum.rev);
    expect(getRecipe(reversed)).toBe("r-y-g-b-p.rev");
    expect(getRecipe(toggleFlag(reversed, "updown"))).toBe("r-y-g-b-p_updown");
    expect(getRecipe(toggleFlag(reversed, "sudoku"))).toBe("r-y-g-b-p_sudoku");
    expect(getReverseBlockReason(toggleFlag(FIVE_SUITS, "sudoku"))).toBe(
      "In Sudoku, every stack goes up.",
    );
  });

  test("keeps a Sudoku deck to one suit for each rank", () => {
    expect(getFlagBlockReason(setNumSuits(FIVE_SUITS, 6), "sudoku")).toBe(
      "Sudoku has at most 5 suits, since a Sudoku stack has one rank for each suit.",
    );
    expect(getFlagBlockReason(FIVE_SUITS, "sudoku")).toBeUndefined();

    const sudoku = toggleFlag(FIVE_SUITS, "sudoku");
    expect(getMaxSuits(sudoku)).toBe(5);
    expect(getMaxSuits(FIVE_SUITS)).toBe(8);
    const special = build(
      sudoku,
      (c) => toggleSuit(c, "ra"),
      (c) => toggleSuit(c, "pi"),
      (c) => toggleSuit(c, "wh"),
      (c) => toggleSuit(c, "br"),
      (c) => toggleSuit(c, "om"),
    );
    expect(getNumSuits(special)).toBe(5);
    // A sixth special suit has no room, and more suits would break Sudoku.
    expect(getNoRoomReason(special, "nu")).toBe(
      "All 5 suits of this deck are special. Remove one, or pick more suits.",
    );
    expect(getNoRoomReason(special, "ra.dark")).toBeUndefined();
    expect(getNumSuitsBlockReason(special, 6)).toBe(
      "Sudoku has at most 5 suits, since a Sudoku stack has one rank for each suit.",
    );
  });

  test("keeps each suit once, and keeps the number of suits", () => {
    const dark = build(
      FIVE_SUITS,
      (c) => toggleSuit(c, "ra"),
      (c) => toggleSuitFlag(c, "ra", suitFlagSchema.enum.rev),
      (c) => toggleDark(c, "ra"),
    );
    expect(getChosenSuitIds(dark)).toEqual(["ra.dark"]);
    expect(getRecipe(dark)).toBe("r-y-g-b-ra.dark.rev");
    expect(getRecipe(toggleDark(dark, "ra.dark"))).toBe("r-y-g-b-ra.rev");
    // The chip of Rainbow removes Dark Rainbow.
    expect(getChosenSuitIds(toggleSuit(dark, "ra"))).toEqual([]);
    // Black has no dark version.
    expect(getOtherVersion("bk")).toBeUndefined();
    const black = toggleSuit(FIVE_SUITS, "bk");
    expect(toggleDark(black, "bk")).toBe(black);

    const full = build(
      getChoice("r"),
      (c) => toggleSuit(c, "bk"),
      (c) => toggleSuit(c, "ra"),
    );
    // A deck whose suits are all special has no room for another.
    expect(getNumSuits(full)).toBe(1);
    expect(getRecipe(full)).toBe("bk");
    expect(getNumSuitsBlockReason(full, 2)).toBeUndefined();
    // With room, Rainbow takes the place of Red.
    const twoSpecial = toggleSuit(setNumSuits(full, 2), "ra");
    expect(getRecipe(twoSpecial)).toBe("bk-ra");
    // The number of suits cannot drop below the special suits.
    expect(getNumSuitsBlockReason(twoSpecial, 1)).toBe(
      "This deck has 2 special suits. Remove one of them first.",
    );
    expect(getNumSuits(setNumSuits(twoSpecial, 1))).toBe(2);
    // A deck of one special suit has no room for another.
    const oneSpecial = toggleSuit(setNumSuits(FIVE_SUITS, 1), "ra");
    expect(getRecipe(oneSpecial)).toBe("ra");
    expect(getNoRoomReason(oneSpecial, "pi")).toBe(
      "The only suit of this deck is special. Remove it, or pick more suits.",
    );
  });

  test("makes a normal suit dark in place of its light version", () => {
    const dark = build(
      FIVE_SUITS,
      (c) => toggleSuitFlag(c, "b", suitFlagSchema.enum.rev),
      (c) => toggleDark(c, "b"),
    );
    expect(getNumSuits(dark)).toBe(5);
    expect(getChosenSuitIds(dark)).toEqual(["b.dark"]);
    expect(getRecipe(dark)).toBe("r-y-g-p-b.dark.rev");
    expect(getRecipe(getChoice("r-y-g-p-b.dark.rev"))).toBe(
      "r-y-g-p-b.dark.rev",
    );

    // Blue is a normal suit again, so it fills the deck.
    const light = toggleDark(dark, "b.dark");
    expect(getChosenSuitIds(light)).toEqual([]);
    expect(getRecipe(light)).toBe("r-y-g-b.rev-p");

    // With Dark Red, only five normal suits are left to fill the deck.
    const sixSuits = toggleDark(setNumSuits(FIVE_SUITS, 6), "r");
    expect(getRecipe(sixSuits)).toBe("y-g-b-p-t-r.dark");
    expect(getMissingSuits(sixSuits)).toBe(0);
    expect(getIncompleteReason(setNumSuits(sixSuits, 7))).toBeDefined();
  });

  test("needs a suit that is not normal for each suit after the sixth", () => {
    const eightSuits = setNumSuits(FIVE_SUITS, 8);
    expect(getRecipe(eightSuits)).toBe("r-y-g-b-p-t");
    expect(getMissingSuits(eightSuits)).toBe(2);
    expect(getIncompleteReason(eightSuits)).toBe(
      "A deck has at most 6 normal suits. Pick 2 more special suits to fill this deck.",
    );

    // A special suit fills an empty place, and keeps the normal suits.
    const withRainbow = toggleSuit(eightSuits, "ra");
    expect(getRecipe(withRainbow)).toBe("r-y-g-b-p-t-ra");
    expect(getIncompleteReason(withRainbow)).toBe(
      "A deck has at most 6 normal suits. Pick one more special suit to fill this deck.",
    );
    const full = toggleSuit(withRainbow, "pi");
    expect(getRecipe(full)).toBe("r-y-g-b-p-t-ra-pi");
    expect(getIncompleteReason(full)).toBeUndefined();

    // A third special suit takes the place of the last normal suit.
    expect(getRecipe(toggleSuit(full, "wh"))).toBe("r-y-g-b-p-ra-pi-wh");

    // Without Rainbow, no normal suit can take its place, so the place stays empty.
    const removed = toggleSuit(full, "ra");
    expect(getRecipe(removed)).toBe("r-y-g-b-p-t-pi");
    expect(getMissingSuits(removed)).toBe(1);
  });

  test("puts back the normal suit that a special suit took the place of", () => {
    // Taupe takes the place of Purple, which comes back when Taupe goes.
    const taupe = toggleSuit(FIVE_SUITS, "taupe");
    expect(getNumSuits(taupe)).toBe(5);
    expect(getRecipe(toggleSuit(taupe, "taupe"))).toBe("r-y-g-b-p");
  });

  test("offers every suit and rule", () => {
    const parts = getParts();
    expect(parts.suits.map(({ id }) => id)).toContain("gold");
    expect(parts.specialRanks.map(({ code }) => code)).toContain("de");
    expect(
      [
        ...parts.allClueFlags,
        ...parts.colorClueFlags,
        ...parts.rankClueFlags,
        ...parts.playFlags,
        ...parts.handFlags,
      ].map(({ name }) => name),
    ).toContain("Cow and Pig");
  });

  test("shows the second suit of each dual-color pair apart", () => {
    const names = getParts()
      .suits.filter(({ group }) => group === "ambiguousDualColor")
      .map(({ suit }) => suit.name);
    expect(names).toEqual(["Tangerine", "Violet", "Jungle"]);
  });

  test("groups the rules about clues by clue type", () => {
    const {
      allClueFlags,
      colorClueFlags,
      rankClueFlags,
      playFlags,
      handFlags,
    } = getParts();
    expect(allClueFlags.map(({ flag }) => flag)).toEqual([
      "emptyclues",
      "starved",
      "alt",
      "cowpig",
      "duck",
    ]);
    expect(colorClueFlags.map(({ flag }) => flag)).toEqual(["cb", "cm"]);
    expect(rankClueFlags.map(({ flag }) => flag)).toEqual([
      "nb",
      "nm",
      "oe",
      "syn",
      "funnels",
      "chimneys",
    ]);
    expect(playFlags.map(({ flag }) => flag)).toEqual([
      "allornothing",
      "deckplays",
      "updown",
      "hole",
      "sudoku",
    ]);
    expect(handFlags.map(({ flag }) => flag)).toEqual([
      "extracard",
      "lesscard",
    ]);
  });

  test("describes each suit from its rules", () => {
    expect(getSuitDescription(getSuit("Rainbow"))).toBe(
      "Every color clue touches its cards.",
    );
    expect(getSuitDescription(getSuit("Black"))).toBe(
      "Black clues touch its cards. It has one card of each rank, so every card is critical.",
    );
    expect(getSuitDescription(getSuit("Tangerine"))).toBe(
      "Red and Yellow clues all touch its cards, and each of them touches other suits too. One color clue does not tell which suit a card is, but two can. Peach and Yam take the same clues. With two of these suits in a game, no color clue tells their cards apart.",
    );
    expect(getSuitDescription(getSuit("Tomato"))).toBe(
      "Red clues touch its cards, and the cards of other red suits, such as Red, Mahogany, and Carrot. With two red suits in a game, a Red clue cannot tell them apart, so the players must find the suit another way.",
    );
  });
});
