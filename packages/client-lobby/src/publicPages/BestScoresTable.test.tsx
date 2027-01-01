// @vitest-environment jsdom

import { NONE_TEXT } from "@hanabi-live/client-core/constants.ts";
import { gameIdSchema } from "@hanabi-live/data";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { BestScoresTable } from "./BestScoresTable.tsx";

afterEach(cleanup);

test("a max score stands out, and a score with an option does not count", () => {
  render(
    <BestScoresTable
      table={{
        type: "bestScores",
        rows: [
          {
            recipe: "r-y-g-b-p",
            variantName: "No Variant",
            maxScore: 25,
            scores: [
              {
                numPlayers: 3,
                score: 25,
                gameId: gameIdSchema.parse(123),
                numGames: 4,
              },
              {
                numPlayers: 4,
                score: 21,
                gameId: gameIdSchema.parse(124),
                numGames: 1,
              },
            ],
          },
          {
            recipe: "r-y-g-b-p-bk",
            variantName: "Black (6 Suits)",
            maxScore: 30,
            scores: [
              {
                numPlayers: 3,
                score: 29,
                gameId: gameIdSchema.parse(125),
                numGames: 4,
              },
            ],
          },
        ],
      }}
    />,
  );

  const noVariant = screen.getByRole("row", { name: /^No Variant/u });
  const cells = noVariant.querySelectorAll("td");
  expect([...cells].map((cell) => cell.textContent)).toEqual([
    NONE_TEXT,
    "254 games",
    "211 game",
    NONE_TEXT,
  ]);
  expect(cells[1]?.querySelector(".tw\\:bg-green")).not.toBe(null);
  // A score links to the game that set it.
  expect(cells[1]?.querySelector("a")?.getAttribute("href")).toBe(
    "/replay/123",
  );
  expect(cells[2]?.querySelector(".tw\\:bg-green")).toBe(null);

  const black = screen.getByRole("row", { name: /^Black/u });
  expect(black.querySelector(".tw\\:bg-green")).toBe(null);

  // Only No Variant counts as a max score with 3 players.
  const header = screen.getByRole("columnheader", { name: /^3p/u });
  expect(header.textContent).toMatch(/^3p1\//u);
});
