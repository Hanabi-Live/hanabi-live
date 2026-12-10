import { expect, test } from "bun:test";
import { MAX_SUITS } from "./generated/protocol.ts";
import { getRecipeDeck } from "./recipeDeck.ts";

test("every suit of the largest deck of automatic pips gets its own pip", () => {
  const suitIds = [
    "tangerine",
    "lime",
    "cyan",
    "indigo",
    "cardinal",
    "cobalt",
    "tomato",
    "carrot",
  ];
  expect(suitIds).toHaveLength(MAX_SUITS);

  const variant = getRecipeDeck(suitIds.join("-"));

  expect(new Set(variant.pips).size).toBe(MAX_SUITS);
});

test("the clue colors come in the order of the colors, not of the suits", () => {
  // Peach is red and yellow, and Cardinal is red and purple.
  const variant = getRecipeDeck("peach-cardinal-lime-cyan-indigo");

  expect(variant.clueColors.map((color) => color.name)).toEqual([
    "Red",
    "Yellow",
    "Green",
    "Blue",
    "Purple",
  ]);
});
