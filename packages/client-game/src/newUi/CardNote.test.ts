// @vitest-environment jsdom

import { expect, test } from "vitest";
import { getNoteRows, getRowTurn } from "./CardNote.tsx";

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
