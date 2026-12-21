import type { CardOrder } from "@hanabi-live/game";
import {
  getDefaultMetadata,
  getDefaultVariant,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { isChopMovedByTurn, parseNote } from "../noteParse.ts";
import { notesReducer } from "./notesReducer.ts";

function noteWithoutText(note: ReturnType<typeof parseNote>) {
  return {
    ...note,
    text: "",
  };
}

const VARIANT = getDefaultVariant();

describe("isChopMovedByTurn", () => {
  test.each([
    ["#5 cm", 4, false],
    ["#5 cm", 5, true],
    ["#5 cm", 9, true],
    ["#2 r2 | #5 cm", 3, false],
    ["#5 cm | #8 r2", 6, true],
    ["#5 cm | #8 r2", 8, false],
    ["cm", 1, true],
    ["", 9, false],
  ])("reads %j by turn %i", (text, turn, expected) => {
    expect(isChopMovedByTurn(VARIANT, text, turn)).toBe(expected);
  });
});

describe("parseNote", () => {
  test.each([
    ["cm", true],
    ["prose [cm] more prose", true],
    ["[cm] [f]", true],
    ["[[cm]", false],
    ["[unfinished\n[cm]", true],
    ["[c\nm]", false],
    ["[unfinished | cm", true],
    ["[cm] | prose", false],
    ["[cm", false],
    ["[]", false],
    ["", false],
  ])("parses chop-moved keywords in %j", (text, expected) => {
    expect(parseNote(VARIANT, text).chopMoved).toBe(expected);
  });

  test.each(["[xf]", "[ctp]", "[XF]", "[CTP]"])(
    "%s combines unclued and finesse effects",
    (text) => {
      const shorthand = parseNote(VARIANT, text);
      const expanded = parseNote(VARIANT, "[x][f]");
      expect(shorthand.finessed).toBe(true);
      expect(shorthand.unclued).toBe(true);
      expect(shorthand.possibilities).toEqual(expanded.possibilities);
      expect(shorthand.clued).toBe(expanded.clued);
    },
  );

  test.each([
    ["spook", true],
    ["[Spook]", true],
    ["boo [spook]", true],
    ["spk", true],
    ["spooky", false],
  ])("parses the spook keyword in %j", (text, expected) => {
    expect(parseNote(VARIANT, text).spook).toBe(expected);
  });

  test.each([
    ["kt?", "[kt][?]"],
    ["f?", "[f][?]"],
    ["r3!", "[r3][!]"],
    ["R3!", "[r3][!]"],
    ["g2?", "[?]"],
    ["rb23?", "[?]"],
    ["r,!2?", "[?]"],
    ["[g2] [g2?]", "[g2][?]"],
    ["[kt?]", "[kt][?]"],
    ["prose | f?", "[f][?]"],
    ["b3, b4, cm", "[b3, b4] [cm]"],
    ["cm, b3, f, b4", "[b3, b4] [cm] [f]"],
    ["[b3, cm] prose", "[b3] [cm]"],
    ["r, !2, kt", "[r, !2] [kt]"],
    ["kt?, f", "[kt] [?] [f]"],
    ["b3?, cm", "[?] [cm]"],
    ["b3?, b4, cm", "[?] [cm]"],
  ])("%j is read like %j", (text, expanded) => {
    expect(noteWithoutText(parseNote(VARIANT, text))).toEqual(
      noteWithoutText(parseNote(VARIANT, expanded)),
    );
  });

  test("a comma list keeps a reserved word that the suit letters of the variant spell", () => {
    // The suits are T, M, P, K, and R, so "kt" is also two suit letters.
    const variant = getVariantByRecipe("tomato-mahogany-peach-bk-ra");
    expect(noteWithoutText(parseNote(variant, "m3, kt"))).toEqual(
      noteWithoutText(parseNote(variant, "[m3] [kt]")),
    );
  });

  test.each(["what?", "maybe r3?", "kt??"])(
    "%j does not split a trailing mark",
    (text) => {
      const note = parseNote(VARIANT, text);
      expect(note.knownTrash).toBe(false);
      expect(note.possibilities).toEqual(parseNote(VARIANT, "").possibilities);
    },
  );

  test.each(["b3, maybe cm", "cm, f,", "red, then blue"])(
    "%j with a part that is not a keyword is prose",
    (text) => {
      const note = parseNote(VARIANT, text);
      expect(note.chopMoved).toBe(false);
      expect(note.finessed).toBe(false);
      expect(note.possibilities).toEqual(parseNote(VARIANT, "").possibilities);
    },
  );

  test.each(["#1 r2", "#2 b1 | #5 r2", "#12 [r2] prose"])(
    "reads the identity of the last turn's section in %j",
    (text) => {
      expect(parseNote(VARIANT, text).possibilities).toEqual(
        parseNote(VARIANT, "r2").possibilities,
      );
    },
  );

  test("handles a long unterminated bracket sequence", () => {
    const text = "[".repeat(100_000);
    expect(parseNote(VARIANT, text).chopMoved).toBe(false);
  });
});

describe("editNote", () => {
  test("adds a spectator's first note to the notes of everyone", () => {
    const metadata = {
      ...getDefaultMetadata(2),
      ourUsername: "Spectator",
    };
    const state = notesReducer(
      {
        ourNotes: [],
        allNotes: [[]],
        efficiencyModifier: 0,
      },
      {
        type: "editNote",
        order: 0 as CardOrder,
        text: "r1",
      },
      metadata,
      false,
      false,
    );
    expect(state.allNotes[0]).toEqual([
      {
        username: "Spectator",
        text: "r1",
        spectator: true,
      },
    ]);
  });
});
