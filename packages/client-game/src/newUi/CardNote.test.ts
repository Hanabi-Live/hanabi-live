// @vitest-environment jsdom

import { expect, test } from "vitest";
import { joinNoteSections } from "../noteSections.ts";
import {
  getNoteRows,
  getRowSections,
  getRowTurn,
  getRowTurnText,
  getTypedRowChange,
  leaveEmptyRows,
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

// The row of a new turn starts with a copy of the row before it. When the player moved to the row
// before it, to edit that turn instead, the copy stayed. It saved nothing, but it looked like an
// empty turn.
test("a new turn's row goes away when the player moves to another row before changing it", () => {
  const rows = getNoteRows("#2 r2", 3);
  expect(leaveEmptyRows(rows, 0)).toEqual({
    rows: [rows[0]],
    index: 0,
  });
});

test("a new turn's row stays when the player changed it or moves to it", () => {
  const rows = getNoteRows("#2 r2", 3);
  expect(leaveEmptyRows(rows, 1)).toEqual({
    rows,
    index: 1,
  });

  const changed = [
    rows[0]!,
    {
      ...rows[1]!,
      text: "r2 f",
    },
  ];
  expect(leaveEmptyRows(changed, 0)).toEqual({
    rows: changed,
    index: 0,
  });
});

test("a row after a new turn's row moves up when the copy goes away", () => {
  const rows = getNoteRows("#2 r2 | #7 b4", 3);
  expect(leaveEmptyRows(rows, 2)).toEqual({
    rows: [rows[0], rows[2]],
    index: 1,
  });
});

// A row that the player added with "Add turn" stayed when the player moved to another row without
// typing in it. It saved nothing, but it looked like an empty turn.
test("an added row goes away when the player moves to another row before typing in it", () => {
  const [row] = getNoteRows("#2 r2", 2);
  const added = {
    id: 1,
    turnText: "5",
    text: "",
    turn: 2,
  };
  expect(leaveEmptyRows([row!, added], 0)).toEqual({
    rows: [row],
    index: 0,
  });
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
