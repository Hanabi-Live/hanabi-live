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

  test("names a reversed suit of a suit set by itself", () => {
    expect(getRecipeName("ruby-yam-geas")).toBe("Matryoshka (3 Suits)");
    expect(getRecipeName("ruby-yam-geas.rev")).toBe(
      "Ruby & Yam & Geas Reversed (3 Suits)",
    );
  });
});
