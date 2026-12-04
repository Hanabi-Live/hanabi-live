// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SeedSummary } from "./SeedSummary.tsx";

afterEach(() => {
  cleanup();
});

test("compares the seed with one other seed in the singular", () => {
  render(
    <SeedSummary
      frequencies={[]}
      onSelectScore={vi.fn<(score: number | undefined) => void>()}
      seed="p5v0s1"
      selectedScore={undefined}
      statistics={{
        averageScore: 20,
        difficulty: {
          numPlayers: 5,
          numSeeds: 1,
          percentile: 50,
          variantName: "No Variant",
        },
        maxScore: 25,
        maxScoreRate: 0,
        numGames: 2,
        numMaxScores: 0,
        numPlayers: 5,
        variantName: "No Variant",
        variantRecipe: "r-y-g-b-p",
      }}
    />,
  );

  expect(screen.getByText(/Harder than/u).textContent).toBe(
    "Harder than 50% of the 1 other 5-player seed of this variant.",
  );
});
