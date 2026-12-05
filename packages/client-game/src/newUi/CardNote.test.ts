// @vitest-environment jsdom

import { expect, test } from "vitest";
import { getNoteRows, getRowTurn, getRowTurnText } from "./CardNote.tsx";

test("a row keeps its turn when the player types 0 or clears it", () => {
  const [row] = getNoteRows("#2 5 save", 7);
  for (const turnText of ["0", ""]) {
    expect(
      getRowTurn({
        ...row!,
        turnText,
      }),
    ).toBe(2);
  }
});

test("a turn field shows the row's turn after the player leaves it", () => {
  const [row] = getNoteRows("#2 5 save", 7);
  for (const [turnText, shown] of [
    ["0", "2"],
    ["", "2"],
    ["05", "5"],
  ] as const) {
    expect(
      getRowTurnText({
        ...row!,
        turnText,
      }),
    ).toBe(shown);
  }
});
