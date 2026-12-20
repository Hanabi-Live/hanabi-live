// @vitest-environment jsdom

import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { beforeEach, expect, test, vi } from "vitest";
import type * as Notes from "../notes.ts";

const set = vi.fn<(order: CardOrder, text: string) => void>();
let ourNote = "";
let lastNote = "";
let lastNoteTurn: number | undefined;
vi.mock("../gameSession.ts", () => ({
  // An in-game replay shows turn 5 while the game is on turn 10.
  currentState: () => ({
    visibleState: {
      turn: {
        turnNum: 4,
      },
    },
    ongoingGame: {
      turn: {
        turnNum: 9,
      },
    },
  }),
  currentVariant: () => getVariantByRecipe("r-y-g-b-p"),
  getLastNote: () => lastNote,
  getLastNoteTurn: () => lastNoteTurn,
}));
vi.mock("../notes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Notes>()),
  getOurNote: () => ourNote,
  set,
}));
const { rightClickNote } = await import("./rightClickNote.ts");

function rightClick(keys: Partial<React.MouseEvent> = {}) {
  return rightClickNote(
    {
      button: 2,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      ...keys,
    } as React.MouseEvent,
    0 as CardOrder,
  );
}

function shiftRightClick() {
  return rightClick({ shiftKey: true });
}

beforeEach(() => {
  set.mockClear();
});

test("a note shortcut adds its word to the note", () => {
  ourNote = "#5 r1";
  shiftRightClick();
  expect(set).toHaveBeenCalledTimes(1);
});

test("a note shortcut does not make a note longer than the server keeps", () => {
  // The server cuts a longer note, which would lose the word that the shortcut adds.
  ourNote = `#5 ${"x".repeat(MAX_NOTE_LENGTH - 4)}`;
  shiftRightClick();
  for (const [, text] of set.mock.calls) {
    expect(text.length).toBeLessThanOrEqual(MAX_NOTE_LENGTH);
  }
});

test("a right-click opens the note box on the turn that shows", () => {
  expect(rightClick()).toBe(5);
});

test("Ctrl + Alt + right-click opens the note box on the current turn", () => {
  expect(
    rightClick({
      ctrlKey: true,
      altKey: true,
    }),
  ).toBe(10);
  expect(set).not.toHaveBeenCalled();
});

test("Ctrl + Shift + right-click writes the last note in the turn that it was written on", () => {
  // The card keeps its other turns.
  ourNote = "#2 b1";
  lastNote = "[r2]";
  lastNoteTurn = 3;
  rightClick({
    ctrlKey: true,
    shiftKey: true,
  });
  expect(set).toHaveBeenCalledWith(0, "#2 b1 | #3 [r2]");
});

test("Ctrl + Shift + right-click writes a last note with no turn in the turn that shows", () => {
  ourNote = "#2 b1";
  lastNote = "[r2]";
  lastNoteTurn = undefined;
  rightClick({
    ctrlKey: true,
    shiftKey: true,
  });
  expect(set).toHaveBeenCalledWith(0, "#2 b1 | #5 [r2]");
});
