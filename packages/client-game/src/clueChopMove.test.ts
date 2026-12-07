import type { CardOrder } from "@hanabi-live/game";
import { getDefaultVariant } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import { isClueChopMoved } from "./clueChopMove.ts";
import { parseNote } from "./reducers/notesReducer.ts";
import type { State } from "./types/State.ts";

const VARIANT = getDefaultVariant();
const ORDER = 0 as CardOrder;

function getState(finished: boolean): Pick<State, "finished" | "notes"> {
  return {
    finished,
    notes: {
      ourNotes: [parseNote(VARIANT, "#3 cm")],
      allNotes: [],
      efficiencyModifier: 0,
    },
  };
}

describe("isClueChopMoved", () => {
  test("marks a chop moved card in a game in progress", () => {
    expect(isClueChopMoved(getState(false), true, VARIANT, ORDER, 3)).toBe(
      true,
    );
  });

  test("does not mark a card before the turn of the note", () => {
    expect(isClueChopMoved(getState(false), true, VARIANT, ORDER, 2)).toBe(
      false,
    );
  });

  test("does not mark a card without the H-Group conventions setting", () => {
    expect(isClueChopMoved(getState(false), false, VARIANT, ORDER, 3)).toBe(
      false,
    );
  });

  test("does not mark a card in a game that ended", () => {
    expect(isClueChopMoved(getState(true), true, VARIANT, ORDER, 3)).toBe(
      false,
    );
  });
});
