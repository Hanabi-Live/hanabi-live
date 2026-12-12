import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import { getDefaultVariant, getVariantByRecipe } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { normalizeNote } from "./noteNormalize.ts";
import { parseNote } from "./reducers/notesReducer.ts";

const DEFAULT_VARIANT = getDefaultVariant();
const UP_OR_DOWN_VARIANT = getVariantByRecipe("r-y-g-b-p_updown");
// The suits are T, M, P, K, and R, so "kt" is also two suit letters.
const BLACK_TOMATO_VARIANT = getVariantByRecipe("tomato-mahogany-peach-bk-ra");

describe("normalizeNote", () => {
  test.each([
    ["r1,y1", "r1, y1"],
    ["ry1", "r1, y1"],
    ["RY1", "r1, y1"],
    ["r12", "r1, r2"],
    ["ry", "r, y"],
    ["ry12", "r1, r2, y1, y2"],
    ["r1 ,  !ry", "r1, !r, !y"],
    ["red 1,blue 2", "r1, b2"],
    ["[ry1] [f]", "[r1, y1] [f]"],
    ["[ r1,y1 ] some text", "[r1, y1] some text"],
    ["#2 ry1 | #5 r1,b1", "#2 r1, y1 | #5 r1, b1"],
    ["ry1 maybe", "ry1 maybe"],
    ["[ry1?]", "[ry1?]"],
    ["r1, cm", "r1, cm"],
    ["f", "f"],
    ["r1, y1", "r1, y1"],
    ["21", "1, 2"],
    ["yr", "r, y"],
    ["yr1", "r1, y1"],
    ["y1, r1", "r1, y1"],
    ["!b, 2, b2, r", "r, b2, 2, !b"],
    ["r1, r1", "r1"],
    ["red 3", "r3"],
    ["Red 3, r3", "r3"],
    ["3 red", "r3"],
    ["blue", "b"],
    ["[!red 2] [cm]", "[!r2] [cm]"],
    ["[y2r1]", "[r1, r2, y1, y2]"],
  ])("%s", (note, expected) => {
    const normalized = normalizeNote(DEFAULT_VARIANT, note);
    expect(normalized).toBe(expected);
    expect({
      ...parseNote(DEFAULT_VARIANT, normalized),
      text: note,
    }).toEqual(parseNote(DEFAULT_VARIANT, note));
  });

  test("puts the START card before the 1", () => {
    expect(normalizeNote(UP_OR_DOWN_VARIANT, "r1s")).toBe("rs, r1");
  });

  test("keeps a reserved word that suit letters spell", () => {
    expect(normalizeNote(BLACK_TOMATO_VARIANT, "[kt]")).toBe("[kt]");
  });

  test("keeps a note that would become too long", () => {
    const parts = Math.floor(MAX_NOTE_LENGTH / "ry12 | ".length);
    const note = Array.from({ length: parts }, () => "ry12").join(" | ");
    expect(note.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
    expect(normalizeNote(DEFAULT_VARIANT, note)).toBe(note);
  });
});
