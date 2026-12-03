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
