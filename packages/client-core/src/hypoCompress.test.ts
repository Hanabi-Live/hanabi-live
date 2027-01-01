import { replayGameSchema } from "@hanabi-live/data";
import { endConditionSchema, MAX_DECK_SIZE } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { expand, shrink } from "./hypoCompress.ts";

const CHECK_MARK = "\u{2713}";

/** Expands a replay URL's game, with the defaults that the replay format fills in. */
function expandGame(compressed: string) {
  return replayGameSchema.parse(JSON.parse(expand(compressed)!));
}

describe("replay URL seed metadata", () => {
  // Two players, one card of each rank, one play, No Variant, and no seed.
  const payload = "215abcde,00aab,r-y-g-b-p,";

  test.each(["p4v0s3", undefined, "A-very-long-seed-with-hyphens-1234567890"])(
    "round-trips seed %s without changing the game",
    (seed) => {
      const game = {
        ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
        seed,
      };
      const compressed = shrink(JSON.stringify(game));
      expect(compressed).toBeDefined();
      expect(compressed!.endsWith(`,${seed ?? ""}`)).toBe(true);
      expect(expandGame(compressed!)).toEqual(game);
    },
  );

  test("round-trips a deck whose lowest rank is not 1", () => {
    const game = {
      ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
      deck: [
        {
          suitIndex: 0,
          rank: 2,
        },
        {
          suitIndex: 1,
          rank: 3,
        },
        {
          suitIndex: 4,
          rank: 4,
        },
      ],
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toBeDefined();
    expect(expandGame(compressed!)).toEqual(game);
  });

  test.each(["bad seed", "bad/seed", "bad,seed", "bad?seed"])(
    "rejects invalid seed %s",
    (seed) => {
      const game = replayGameSchema.parse(JSON.parse(expand(payload)!));
      expect(
        shrink(
          JSON.stringify({
            ...game,
            seed,
          }),
        ),
      ).toBeUndefined();
      expect(expand(`${payload}${seed}`)).toBeUndefined();
    },
  );
});

describe("replay URL actions", () => {
  // Two players, one card of each rank, one play, No Variant, and no seed.
  const payload = "215abcde,00aab,r-y-g-b-p,";

  test("reads a compressed action", () => {
    const game: unknown = JSON.parse(expand(payload)!);
    expect(replayGameSchema.parse(game).actions).toEqual([
      {
        type: "play",
        order: 0,
      },
    ]);
  });

  test("round-trips every kind of action", () => {
    const game = {
      ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
      actions: [
        {
          type: "clue",
          receiverIndex: 1,
          clue: {
            type: "rank",
            rank: 1,
          },
        },
        {
          type: "clue",
          receiverIndex: 0,
          clue: {
            type: "color",
            color: 2,
          },
        },
        {
          type: "play",
          order: 0,
        },
        {
          type: "discard",
          order: 1,
        },
        {
          type: "gameOver",
          endCondition: "terminatedByPlayer",
          playerIndex: 1,
        },
      ],
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toBeDefined();
    expect(expandGame(compressed!)).toEqual(game);
  });

  test("round-trips the last card of the largest deck", () => {
    const game = {
      ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
      deck: Array.from({ length: MAX_DECK_SIZE }, (_, i) => ({
        suitIndex: i % 6,
        rank: (i % 5) + 1,
      })),
      actions: [
        {
          type: "discard",
          order: MAX_DECK_SIZE - 1,
        },
      ],
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toBeDefined();
    expect(expandGame(compressed!)).toEqual(game);
  });

  test.each(endConditionSchema.options)(
    "round-trips a %s game over without a player",
    (endCondition) => {
      const game = {
        ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
        actions: [
          {
            type: "gameOver",
            endCondition,
          },
        ],
      };
      const compressed = shrink(JSON.stringify(game));
      expect(compressed).toBeDefined();
      expect(expandGame(compressed!)).toEqual(game);
    },
  );
});

describe("replay URL options", () => {
  // Two players, one card of each rank, one play, No Variant, and no seed.
  const payload = "215abcde,00aab,r-y-g-b-p,";

  test("keeps the rules of the variant in its recipe", () => {
    const game = replayGameSchema.parse(JSON.parse(expand(payload)!));
    const withRules = {
      ...game,
      options: {
        ...game.options,
        variantRecipe: "r-y-g-b-p_allornothing_extracard",
      },
    };
    const compressed = "215abcde,00aab,r-y-g-b-p_allornothing_extracard,";
    expect(shrink(JSON.stringify(withRules))).toBe(compressed);
    expect(expandGame(compressed)).toEqual(withRules);
  });

  test("does not compress a game with an option that the URL cannot hold", () => {
    const game = replayGameSchema.parse(JSON.parse(expand(payload)!));
    expect(
      shrink(
        JSON.stringify({
          ...game,
          options: {
            ...game.options,
            timeControl: {
              baseSeconds: 120,
              perTurnSeconds: 20,
            },
          },
        }),
      ),
    ).toBeUndefined();
  });

  test.each(["20", ""])("refuses a part after the seed: %j", (part) => {
    expect(expand(`${payload},${part}`)).toBeUndefined();
  });
});

describe("replay URL variant", () => {
  test("round-trips the recipe, with its hyphens", () => {
    const parsed = replayGameSchema.parse(
      JSON.parse(expand("215abcde,00aab,r-y-g-b-p,")!),
    );
    const game = {
      ...parsed,
      options: {
        ...parsed.options,
        variantRecipe: "r-y-g-b-p-t_2crit",
      },
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toContain(",r-y-g-b-p-t_2crit,");
    expect(expandGame(compressed!)).toEqual(game);
  });

  test("rejects a part that is not a recipe", () => {
    expect(expand("215abcde,00aab,R/Y,")).toBeUndefined();
  });
});

describe("replay URL notes", () => {
  // Two players, one card of each rank, one play, No Variant, and no seed.
  const payload = "215abcde,00aab,r-y-g-b-p,";

  test("round-trips the players' notes", () => {
    const game = {
      ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
      seed: "p4v0s3",
      notes: [["#2 [f]", "", `#3 y2 if b1 f | #5 y2 ${CHECK_MARK}`], []],
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toBeDefined();
    expect(compressed!).toMatch(/^[\w,\-.]+$/u);
    expect(expandGame(compressed!)).toEqual(game);
  });

  test("leaves the notes part out of a game without notes", () => {
    expect(shrink(expand(payload)!)).toBe(payload);
  });

  test.each([
    "",
    "not+base64",
    // Valid base64url of text that is not JSON, and of JSON that is not notes.
    btoa("not json").replaceAll("=", ""),
    btoa("[[1]]").replaceAll("=", ""),
  ])("rejects invalid notes %s", (notes) => {
    expect(expand(`${payload}p4v0s3,${notes}`)).toBeUndefined();
  });
});

describe("replay URL hypothetical", () => {
  // Two players, one card of each rank, one play, No Variant, and no seed.
  const payload = "215abcde,00aab,r-y-g-b-p,";

  test("round-trips the start of a hypothetical after an empty notes part", () => {
    const game = {
      ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
      seed: "p4v0s3",
      hypotheticalStart: 0,
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toBe("215abcde,00aab,r-y-g-b-p,p4v0s3,,0");
    expect(expandGame(compressed!)).toEqual(game);
  });

  test("round-trips the start of a hypothetical after the notes", () => {
    const game = {
      ...replayGameSchema.parse(JSON.parse(expand(payload)!)),
      notes: [["a"], []],
      hypotheticalStart: 1,
    };
    const compressed = shrink(JSON.stringify(game));
    expect(compressed).toMatch(/^[\w,\-.]+,1$/u);
    expect(expandGame(compressed!)).toEqual(game);
  });

  test("reads a game without a hypothetical as before", () => {
    expect(expandGame(`${payload}p4v0s3`).hypotheticalStart).toBeUndefined();
  });

  test.each(["", "-1", "1.5", "x", "2", "0,0"])(
    "rejects an invalid start %j",
    (start) => {
      expect(expand(`${payload}p4v0s3,,${start}`)).toBeUndefined();
    },
  );
});
