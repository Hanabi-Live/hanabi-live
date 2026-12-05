import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { formatRecipe, parseRecipe } from "./recipe.ts";

// The server reads and writes these recipes in the same way.
const fixturesPath = path.resolve(
  import.meta.dirname,
  "../../../server/protocol/fixtures/recipes.json",
);
const fixtures = z
  .strictObject({
    valid: z.string().array(),
    invalid: z.string().array(),
  })
  .parse(JSON.parse(readFileSync(fixturesPath, "utf8")));

describe("parseRecipe", () => {
  test.each(fixtures.valid)("writes %p back unchanged", (recipe) => {
    expect(formatRecipe(parseRecipe(recipe))).toBe(recipe);
  });

  test.each(fixtures.invalid)("refuses %p", (recipe) => {
    expect(() => parseRecipe(recipe)).toThrow();
  });

  test("keeps the order of the suits", () => {
    expect(parseRecipe("y-g-tomato.rev").suits).toEqual([
      {
        id: "y",
        flags: [],
      },
      {
        id: "g",
        flags: [],
      },
      {
        id: "tomato",
        flags: ["rev"],
      },
    ]);
  });
});

describe("formatRecipe", () => {
  test("writes the modifiers in the order of a recipe", () => {
    expect(
      formatRecipe({
        suits: [
          {
            id: "ra",
            flags: ["rev", "dark"],
          },
        ],
        ranks: [
          {
            rank: 1,
            code: "scarce",
          },
          {
            rank: 4,
            code: "crit",
          },
          {
            rank: 5,
            code: "pi",
          },
          {
            rank: 2,
            code: "crit",
          },
          {
            rank: 1,
            code: "de",
          },
        ],
        flags: ["sudoku", "cb"],
      }),
    ).toBe("ra.dark.rev_1de_5pi_2crit_4crit_1scarce_cb_sudoku");
  });
});
