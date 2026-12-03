import { getRecipeName, getSuit } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { TEST_RECIPES, setTestVariantNames } from "../test/variantNames.ts";
import type { Choice } from "./variantBuilder.ts";
import {
  canBeCritical,
  getCatalogName,
  getChoice,
  getFlagTooltip,
  getOtherVersion,
  getParts,
  getRecipe,
  getReverseBlocker,
  getSuitDescription,
  setNumSuits,
  toggleCriticalRank,
  toggleDark,
  toggleFlag,
  toggleReversed,
  toggleScarceOnes,
  toggleSpecialRank,
  toggleSpecialRule,
  toggleSuit,
} from "./variantBuilder.ts";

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

describe("variant builder", () => {
  test("writes the recipe of almost every catalog variant", () => {
    const missed = TEST_RECIPES.filter(
      (recipe) => getRecipe(getChoice(recipe)) !== recipe,
    );
    // The other uses normal suits that the builder does not fill in. Players find it by its name.
    expect(missed).toEqual(["r-g-navy-sky-wh-whpi"]);
  });

  test("makes a variant that the catalog does not have", () => {
    const choice = build(
      setNumSuits(FIVE_SUITS, 6),
      (c) => toggleSuit(c, "bk"),
      (c) => toggleSuit(c, "ra"),
    );
    expect(getRecipe(choice)).toBe("r-y-g-b-bk-ra");
    expect(getCatalogName(getRecipe(choice))).toBe("Black & Rainbow (6 Suits)");

    const combined = build(
      choice,
      (c) => toggleSpecialRule(c, "pi"),
      (c) => toggleSpecialRank(c, 1),
      (c) => toggleSpecialRank(c, 3),
      toggleScarceOnes,
      (c) => toggleReversed(c, "bk"),
      (c) => toggleFlag(c, "funnels"),
      (c) => toggleFlag(c, "duck"),
    );
    expect(getRecipe(combined)).toBe(
      "r-y-g-b-bk.rev-ra_3pi_1scarce_duck_funnels",
    );
    expect(getCatalogName(getRecipe(combined))).toBeUndefined();
    expect(getRecipeName(getRecipe(combined))).toBe(
      "Pink-Threes & Scarce Ones & Duck & Funnels & Black Reversed & Rainbow (6 Suits)",
    );
  });

  test("gives several ranks a special rule", () => {
    const choice = build(
      FIVE_SUITS,
      (c) => toggleSpecialRule(c, "pi"),
      (c) => toggleSpecialRule(c, "br"),
      (c) => toggleSpecialRank(c, 5),
      (c) => toggleSpecialRank(c, 2),
    );
    expect(getRecipe(choice)).toBe("r-y-g-b-p_1pi_5br");
    expect(getChoice(getRecipe(choice)).specialRanks).toEqual(
      choice.specialRanks,
    );

    // A rank takes the rule that the player picks instead of its own.
    const replaced = toggleSpecialRank(choice, 1);
    expect(getRecipe(replaced)).toBe("r-y-g-b-p_1br_5br");

    // Picking a rule that a rank has shows its ranks, and picking it again removes it.
    const pink = toggleSpecialRule(choice, "pi");
    expect(pink.editedRule).toBe("pi");
    expect(getRecipe(pink)).toBe(getRecipe(choice));
    const removed = toggleSpecialRule(pink, "pi");
    expect(getRecipe(removed)).toBe("r-y-g-b-p_5br");
    expect(removed.editedRule).toBe("br");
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
      (c) => toggleFlag(c, "cm"),
    );
    expect([...muted.flags]).toEqual(["cm"]);
  });

  test("says which rules a rule turns off", () => {
    const blind = toggleFlag(FIVE_SUITS, "nb");
    expect(getFlagTooltip(blind, "nm")).toContain("Turns off Number Blind.");
    expect(getFlagTooltip(blind, "nb")).not.toContain("Turns off");
    expect(getFlagTooltip(toggleReversed(FIVE_SUITS, "p"), "sudoku")).toContain(
      "Ends every reversed suit.",
    );
  });

  test("knows when a critical rank changes the deck", () => {
    expect(canBeCritical(FIVE_SUITS, 5)).toBe(false);
    expect(canBeCritical(FIVE_SUITS, 4)).toBe(true);
    expect(canBeCritical(toggleReversed(FIVE_SUITS, "p"), 5)).toBe(true);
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

  test("ends every reversal when Up or Down or Sudoku turns on", () => {
    const reversed = toggleReversed(FIVE_SUITS, "p");
    expect(getRecipe(reversed)).toBe("r-y-g-b-p.rev");
    expect(getRecipe(toggleFlag(reversed, "updown"))).toBe("r-y-g-b-p_updown");
    expect(getRecipe(toggleFlag(reversed, "sudoku"))).toBe("r-y-g-b-p_sudoku");
    expect(getReverseBlocker(toggleFlag(FIVE_SUITS, "sudoku"))).toBe("sudoku");
  });

  test("keeps each suit once, and grows a full deck", () => {
    const dark = build(
      FIVE_SUITS,
      (c) => toggleSuit(c, "ra"),
      (c) => toggleReversed(c, "ra"),
      (c) => toggleDark(c, "ra"),
    );
    expect(dark.suits).toEqual(["ra.dark"]);
    expect(getRecipe(dark)).toBe("r-y-g-b-ra.dark.rev");
    expect(getRecipe(toggleDark(dark, "ra.dark"))).toBe("r-y-g-b-ra.rev");
    // The chip of Rainbow removes Dark Rainbow.
    expect(toggleSuit(dark, "ra").suits).toEqual([]);
    // Red has no dark version.
    expect(getOtherVersion("r")).toBeUndefined();
    expect(toggleDark(FIVE_SUITS, "r")).toBe(FIVE_SUITS);

    const full = build(
      getChoice("r"),
      (c) => toggleSuit(c, "bk"),
      (c) => toggleSuit(c, "ra"),
    );
    expect(full.numSuits).toBe(2);
    expect(getRecipe(full)).toBe("bk-ra");
    expect(setNumSuits(full, 1).numSuits).toBe(2);
  });

  test("offers every suit and rule", () => {
    const parts = getParts();
    expect(parts.suits.map(({ id }) => id)).toContain("gold");
    expect(parts.specialRanks.map(({ code }) => code)).toContain("de");
    expect(
      [...parts.clueFlags, ...parts.playFlags].map(({ name }) => name),
    ).toContain("Cow and Pig");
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
