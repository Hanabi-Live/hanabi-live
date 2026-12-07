// @vitest-environment jsdom

import { MAX_NOTE_LENGTH } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { beforeEach, expect, test, vi } from "vitest";
import type * as Notes from "../notes.ts";

const set = vi.fn<(order: CardOrder, text: string) => void>();
let ourNote = "";
vi.mock("../gameSession.ts", () => ({
  currentState: () => ({
    visibleState: {
      turn: {
        turnNum: 4,
      },
    },
  }),
  currentVariant: () => getVariantByRecipe("r-y-g-b-p"),
  getLastNote: () => "",
}));
vi.mock("../notes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Notes>()),
  getOurNote: () => ourNote,
  set,
}));
const { rightClickNote } = await import("./CardNote.tsx");

function shiftRightClick() {
  return rightClickNote(
    {
      button: 2,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      metaKey: false,
    } as React.MouseEvent,
    0 as CardOrder,
  );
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
