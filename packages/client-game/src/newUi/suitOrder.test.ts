import { getRecipeDeck } from "@hanabi-live/game";
import { expect, test } from "vitest";
import { getSuitDisplayOrder } from "./suitOrder.ts";

test("each suit of Dual-Color sits between the clue colors that touch it", () => {
  const variant = getRecipeDeck("peach-cardinal-lime-cyan-indigo");
  const suits = getSuitDisplayOrder(variant).map(
    (suitIndex) => variant.suits[suitIndex]!,
  );

  expect(suits.map((suit) => suit.name)).toEqual([
    "Peach",
    "Lime",
    "Cyan",
    "Indigo",
    "Cardinal",
  ]);
  const colors = variant.clueColors.map((color) => color.name);
  for (const [i, suit] of suits.entries()) {
    const touches = new Set(suit.clueColors.map((color) => color.name));

    expect(touches).toEqual(
      new Set([colors[(i + 1) % colors.length], colors[i]]),
    );
  }
});

test("other variants keep the order of their suits", () => {
  const variant = getRecipeDeck("peach-cardinal-lime-cyan-indigo-ra");

  expect(getSuitDisplayOrder(variant)).toEqual([0, 1, 2, 3, 4, 5]);
});
