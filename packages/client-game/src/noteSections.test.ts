import { describe, expect, test } from "vitest";
import {
  changeTurnSection,
  getEditedSections,
  joinNoteSections,
  moveLastSection,
  parseNoteSections,
  readTypedSection,
} from "./noteSections.ts";

describe("parseNoteSections", () => {
  test("splits a note at each turn", () => {
    expect(parseNoteSections("old | #3 r2 | #7 chop moved")).toEqual([
      {
        turn: undefined,
        text: "old",
      },
      {
        turn: 3,
        text: "r2",
      },
      {
        turn: 7,
        text: "chop moved",
      },
    ]);
  });

  test("keeps a part with no turn in the section before it", () => {
    expect(parseNoteSections("#3 r2 | b2")).toEqual([
      {
        turn: 3,
        text: "r2 | b2",
      },
    ]);
  });
});

describe("joinNoteSections", () => {
  test("sorts the sections, joins those of a turn, and leaves out empty ones", () => {
    expect(
      joinNoteSections([
        {
          turn: 7,
          text: "chop",
        },
        {
          turn: 3,
          text: "r2",
        },
        {
          turn: 9,
          text: " ",
        },
        {
          turn: 3,
          text: "f",
        },
        {
          turn: undefined,
          text: "old",
        },
      ]),
    ).toBe("old | #3 r2 | f | #7 chop");
  });
});

test("a typed turn moves the section", () => {
  expect(
    readTypedSection({
      turn: 7,
      text: "#5 r2",
    }),
  ).toEqual({
    turn: 5,
    text: "r2",
  });
});

test("editing adds an empty section for the turn", () => {
  expect(getEditedSections("#3 r2 | #9 kt", 7)).toEqual([
    {
      turn: 3,
      text: "r2",
    },
    {
      turn: 7,
      text: "",
    },
    {
      turn: 9,
      text: "kt",
    },
  ]);
});

test("a shortcut changes only the section of the turn", () => {
  expect(changeTurnSection("#3 r2", 7, (text) => `${text} f`.trim())).toBe(
    "#3 r2 | #7 f",
  );
  expect(moveLastSection("#3 r2 | b2", 8)).toBe("#8 r2 | b2");
});
