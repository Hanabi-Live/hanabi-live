import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import { getDefaultVariant, getVariantByRecipe } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { normalizeNote } from "./noteNormalize.ts";

const DEFAULT_VARIANT = getDefaultVariant();
const UP_OR_DOWN_VARIANT = getVariantByRecipe("r-y-g-b-p_updown");
// The suits are T, M, P, K, and R, so "kt" is also two suit letters.
const BLACK_TOMATO_VARIANT = getVariantByRecipe("tomato-mahogany-peach-bk-ra");

describe("normalizeNote", () => {
  test.each([
    ["b1,r1", "b1, r1"],
    ["r1, y1", "r1, y1"],
    ["r1 ,  !ry", "r1, !ry"],
    ["ry1", "ry1"],
    ["yr1", "yr1"],
    ["1r", "r1"],
    ["1R,2b", "R1, b2"],
    ["!1r", "!r1"],
    ["1 red", "r1"],
    ["red 1", "r1"],
    ["Red 1", "r1"],
    ["r 1", "r1"],
    ["blue", "b"],
    ["!red 2", "!r2"],
    ["12r", "r12"],
    ["1ry", "ry1"],
    ["r1y", "ry1"],
    ["[1r] [f]", "[r1] [f]"],
    ["RY1,B2", "RY1, B2"],
    ["red 1,blue 2", "r1, b2"],
    ["[ry1,b1] [f]", "[ry1, b1] [f]"],
    ["#2 r1,y1 | #5 r1,b1", "#2 r1, y1 | #5 r1, b1"],
    ["r1,y1 maybe", "r1,y1 maybe"],
    ["hmm,ok", "hmm,ok"],
    ["r1,cm", "r1,cm"],
    ["f", "f"],
  ])("%s", (note, expected) => {
    expect(normalizeNote(DEFAULT_VARIANT, note)).toBe(expected);
  });

  test("puts the suit before the START card", () => {
    expect(normalizeNote(UP_OR_DOWN_VARIANT, "sr")).toBe("rs");
  });

  test("keeps a reserved word that suit letters spell", () => {
    expect(normalizeNote(BLACK_TOMATO_VARIANT, "[r1,kt]")).toBe("[r1,kt]");
  });

  test("keeps a note that would become too long", () => {
    const parts = Math.floor(MAX_NOTE_LENGTH / "r1,y1|".length);
    const note = Array.from({ length: parts }, () => "r1,y1").join("|");
    expect(note.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
    expect(normalizeNote(DEFAULT_VARIANT, note)).toBe(note);
  });
});
