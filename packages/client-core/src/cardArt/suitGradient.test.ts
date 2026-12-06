import type { Suit } from "@hanabi-live/game";
import { expect, test } from "vitest";
import { getCardBackgroundCss } from "./suitGradient.ts";

function getSuit(name: string): Suit {
  return {
    name,
    fillColors: ["red", "green", "blue"],
  } as unknown as Suit;
}

test("a Rainbow card's CSS gradient runs from corner to corner, as on the canvas", () => {
  expect(getCardBackgroundCss(getSuit("Rainbow"))).toBe(
    "linear-gradient(144.84deg, red 0%, green 50%, blue 100%)",
  );
});

test("an Omni card's CSS gradient runs down past both ends, as on the canvas", () => {
  expect(getCardBackgroundCss(getSuit("Omni"))).toBe(
    "linear-gradient(180deg, red -7.39%, green 50%, blue 107.39%)",
  );
});
