import { describe, expect, test } from "bun:test";
import { TEST_VARIANTS } from "../test/testVariants.ts";
import { getNameRecipe, getRecipeName } from "./recipeName.ts";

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

  test("names a dark suit of a suit set by itself", () => {
    expect(getRecipeName("peach-cardinal-lime-cyan-indigo-pi.dark")).toBe(
      "Dual-Color & Dark Pink (6 Suits)",
    );
    expect(
      getRecipeName(
        "peach-pi.dark-cardinal.dark-lime.dark-cyan.dark-indigo.dark",
      ),
    ).toBe(
      "Peach & Dark Pink & Dark Cardinal & Dark Lime & Dark Cyan & Dark Indigo (6 Suits)",
    );
  });

  test("names a dark normal suit", () => {
    expect(getRecipeName("r-y-bk-g.dark-b.dark")).toBe(
      "Black & Dark Green & Dark Blue",
    );
    expect(getRecipeName("bk-r.dark-y.dark")).toBe(
      "Black & Dark Red & Dark Yellow (3 Suits)",
    );
  });

  test("names an inverted suit", () => {
    expect(getRecipeName("r-y-g-b-p.inv")).toBe("Purple Inverted");
    expect(getRecipeName("r-y-g-b-ra.dark.rev.inv")).toBe(
      "Dark Rainbow Reversed Inverted",
    );
    expect(getRecipeName("ruby-yam-geas.inv")).toBe(
      "Ruby & Yam & Geas Inverted (3 Suits)",
    );
  });
});

describe("getNameRecipe", () => {
  test("gives a recipe that has the name of each test variant", () => {
    const wrong = TEST_VARIANTS.filter(({ name }) => {
      const recipe = getNameRecipe(name);
      return recipe === undefined || getRecipeName(recipe) !== name;
    }).map(({ name }) => [name, getNameRecipe(name)]);
    expect(wrong).toEqual([]);
  });

  test("reads a custom name in any case and order", () => {
    expect(getNameRecipe("rainbow & black (6 suits)")).toBe("r-y-g-b-ra-bk");
    expect(
      getNameRecipe("Up or Down & Clue Starved & Pink-Ones & Critical Fours"),
    ).toBe("r-y-g-b-p_1pi_4crit_starved_updown");
    expect(getNameRecipe("Totally Blind & Purple Reversed")).toBe(
      "r-y-g-b-p.rev_cb_nb",
    );
    expect(getNameRecipe("Purple Inverted")).toBe("r-y-g-b-p.inv");
    expect(getNameRecipe("Dark Rainbow Reversed Inverted")).toBe(
      "r-y-g-b-ra.dark.rev.inv",
    );
    expect(getNameRecipe("Black & Dark Green & Dark Blue")).toBe(
      "r-y-bk-g.dark-b.dark",
    );
    expect(getNameRecipe("Matryoshka (4 Suits)")).toBe("ruby-yam-geas-beatnik");
    expect(getNameRecipe("No Variant")).toBe("r-y-g-b-p");
  });

  test("reads the normal suits that a name names", () => {
    expect(
      getNameRecipe("Red & Yellow & Green & Purple & Jade & Prism (6 Suits)"),
    ).toBe("r-y-g-p-jade-pr");
    expect(getNameRecipe("Jade & Prism (6 Suits)")).toBe("r-y-g-b-jade-pr");
  });

  test("fills the deck with normal suits of colors that no named suit shares", () => {
    expect(getNameRecipe("Tomato & Mahogany & Emerald & Olive")).toBe(
      "y-tomato-mahogany-emerald-olive",
    );
  });

  test("keeps a normal suit whose color only one named suit has", () => {
    // Without Red, Tomato would share its color with no other suit.
    expect(getNameRecipe("Synesthesia & Tomato")).toBe("r-y-g-b-tomato_syn");
    expect(getNameRecipe("Tomato & Prism")).toBe("r-y-g-tomato-pr");
  });

  test("refuses text that is not a name", () => {
    expect(getNameRecipe("Nothing")).toBeUndefined();
    expect(getNameRecipe("Red")).toBeUndefined();
    expect(getNameRecipe("Rainbow (9 Suits)")).toBeUndefined();
  });
});
