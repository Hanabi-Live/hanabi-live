import { describe, expect, test } from "bun:test";
import { TEST_VARIANTS } from "../test/testVariants.ts";
import { getRecipeName } from "./recipeName.ts";

describe("getRecipeName", () => {
  test("names each test variant as the server does", () => {
    const wrong = TEST_VARIANTS.filter(
      ({ name, recipe }) => getRecipeName(recipe) !== name,
    ).map(({ name, recipe }) => [recipe, name, getRecipeName(recipe)]);
    expect(wrong).toEqual([]);
  });
});
