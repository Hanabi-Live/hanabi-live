// @vitest-environment jsdom

import { expect, test } from "vitest";
import { joinNoteSections } from "../noteSections.ts";
import {
  getNoteRows,
  getRowSections,
  getRowTurn,
  getRowTurnText,
  getTypedRowChange,
} from "./CardNote.tsx";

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

test("a new turn's row starts with a copy of the section before it", () => {
  const rows = getNoteRows("#2 r2,r3", 5);
  expect(rows.map((row) => row.text)).toEqual(["r2,r3", "r2,r3"]);
  expect(joinNoteSections(getRowSections(rows, 1, "r2,r3"))).toBe("#2 r2,r3");
  expect(joinNoteSections(getRowSections(rows, 1, "r3"))).toBe(
    "#2 r2,r3 | #5 r3",
  );
});

test("a turn that has a section keeps its text", () => {
  const rows = getNoteRows("#2 r2 | #5 cm", 5);
  expect(rows.map((row) => row.text)).toEqual(["r2", "cm"]);
  expect(rows.every((row) => row.copiedText === undefined)).toBe(true);
});

test("a turn typed at the start of a row moves to its turn field", () => {
  expect(getTypedRowChange("#5 ")).toEqual({
    turnText: "5",
    text: "",
  });
  expect(getTypedRowChange("#12 r2")).toEqual({
    turnText: "12",
    text: "r2",
  });
  for (const text of ["#5", "#0 r2", "#1234 r2", "r2 #5 cm"]) {
    expect(getTypedRowChange(text)).toEqual({ text });
  }
});
