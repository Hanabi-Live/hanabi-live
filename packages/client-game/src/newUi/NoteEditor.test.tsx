// @vitest-environment jsdom

import { stubResizeObserver } from "@hanabi-live/client-core/test/stubResizeObserver.ts";
import type { CardOrder } from "@hanabi-live/game";
import { getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type * as Notes from "../notes.ts";
import { StoreProvider } from "../test/StoreProvider.tsx";
import { stubAnimate } from "../test/stubAnimate.ts";

const setLastNote = vi.fn<(text: string, turn?: number) => void>();
vi.mock("../gameSession.ts", () => ({
  currentState: () => ({
    ongoingGame: {
      turn: {
        turnNum: 9,
      },
    },
    visibleState: {
      turn: {
        turnNum: 4,
      },
    },
  }),
  currentVariant: () => getVariantByRecipe("r-y-g-b-p"),
  getLastNote: () => "",
  setLastNote,
}));

/** The note of the card when its box opens. */
let ourNote = "";
vi.mock("../notes.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Notes>()),
  getOurNote: () => ourNote,
  set: vi.fn<(order: CardOrder, text: string) => void>(),
}));
const { CardNote } = await import("./CardNote.tsx");
const { onEscapeKey } = await import("./escapeKey.ts");

beforeAll(() => {
  stubResizeObserver();
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  stubAnimate();
  // The box has a size, so that it has a scale.
  Element.prototype.getBoundingClientRect = () =>
    new DOMRect(100, 100, 100, 100);
});

afterEach(() => {
  cleanup();
  ourNote = "";
});

/** Shows the note box of a card with no note, and returns the mock that closes it. */
function renderNoteBox(noteTurn = 5) {
  const onCloseNote = vi.fn<() => void>();
  const order = 0 as CardOrder;
  render(
    <CardNote
      notes={{
        notesHtml: new Map(),
        unreadNotes: new Set(),
        noteCard: order,
        noteTurn,
        onRightClickCard: undefined,
        onCloseNote,
      }}
      order={order}
    >
      <div data-card-face />
    </CardNote>,
    { wrapper: StoreProvider },
  );
  return onCloseNote;
}

test("each new turn of a note takes the focus", () => {
  renderNoteBox();
  const button = screen.getByRole("button", { name: "Add turn" });

  // The focus on a new turn removes the empty turn before it. So the second new turn is at the
  // place of the first one.
  for (let i = 0; i < 2; i++) {
    fireEvent.click(button);
    expect(document.activeElement).toBe(
      screen.getAllByLabelText("Turn").at(-1),
    );
    expect(screen.getAllByLabelText("Turn").at(-1)).toHaveProperty("value", "");
  }
});

test("Escape on the button of the note box closes the box, not the menu under it", () => {
  const onCloseMenu = vi.fn<() => void>();
  const stopListening = onEscapeKey(onCloseMenu);
  const onCloseNote = renderNoteBox();
  const button = screen.getByRole("button", { name: "Add turn" });
  button.focus();
  fireEvent.keyDown(button, { key: "Escape" });
  stopListening();
  expect(onCloseMenu).not.toHaveBeenCalled();
  expect(onCloseNote).toHaveBeenCalledTimes(1);
});

test("the note of the turn that shows is selected when its box opens", () => {
  ourNote = "#5 chop moved";
  renderNoteBox();
  const input = screen.getByLabelText<HTMLInputElement>("Note on turn 5");
  expect(document.activeElement).toBe(input);
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe("chop moved".length);
});

test("a button sets a turn to the turn that shows", () => {
  renderNoteBox();
  const turn = screen.getByLabelText("Turn");
  // The box opens on the turn that shows, so the button is not needed yet.
  fireEvent.focus(turn);
  expect(screen.queryByRole("button", { name: "Set to #5" })).toBe(null);

  fireEvent.change(turn, {
    target: {
      value: "18",
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Set to #5" }));
  expect(turn).toHaveProperty("value", "5");
  expect(screen.queryByRole("button", { name: "Set to #5" })).toBe(null);
});

test("the button shows beside a later turn after the empty row of the turn that shows goes", () => {
  ourNote = "#22 r4, r5";
  renderNoteBox();
  // The box has an empty row for turn 5 above the row of turn 22. The focus on turn 22 removes it.
  const later = screen.getAllByLabelText("Turn").at(-1)!;
  fireEvent.focus(later);
  expect(screen.getAllByLabelText("Turn")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Set to #5" }));
  expect(later).toHaveProperty("value", "5");
});

test("the button settles on a place when the tab fits on the left only without its border", () => {
  // The box is at the left of a narrow window. The button alone fits on its left, but not in a tab
  // with a border and padding, and the window has no room on the right. The box is 100 pixels wide
  // on the screen, so the screen's scale is 100 / 260.
  const buttonWidth = 230;
  const tabChromeWidth = 13;
  const offsetWidth = vi
    .spyOn(HTMLElement.prototype, "offsetWidth", "get")
    .mockImplementation(function getOffsetWidth(this: HTMLElement) {
      return this.classList.contains("tw:border")
        ? buttonWidth + tabChromeWidth
        : buttonWidth;
    });
  vi.stubGlobal("innerWidth", 250);
  try {
    renderNoteBox();
    const turn = screen.getByLabelText("Turn");
    fireEvent.focus(turn);
    fireEvent.change(turn, {
      target: {
        value: "18",
      },
    });
    expect(screen.getByRole("button", { name: "Set to #5" })).toBeDefined();
  } finally {
    offsetWidth.mockRestore();
    vi.unstubAllGlobals();
  }
});

/** Presses and lets go of Ctrl and Alt on an element, with other keys between them. */
function tapCtrlAlt(element: Element, otherKeys: readonly string[] = []) {
  fireEvent.keyDown(element, {
    key: "Control",
    ctrlKey: true,
  });
  fireEvent.keyDown(element, {
    key: "Alt",
    ctrlKey: true,
    altKey: true,
  });
  for (const key of otherKeys) {
    fireEvent.keyDown(element, {
      key,
      ctrlKey: true,
      altKey: true,
    });
    fireEvent.keyUp(element, {
      key,
      ctrlKey: true,
      altKey: true,
    });
  }
  fireEvent.keyUp(element, {
    key: "Alt",
    ctrlKey: true,
  });
  fireEvent.keyUp(element, { key: "Control" });
}

test("Ctrl + Alt moves the note box between the turn that shows and the current turn", () => {
  ourNote = "#5 chop moved";
  renderNoteBox();
  tapCtrlAlt(screen.getByLabelText("Note on turn 5"));
  // The current turn has no section yet, so its row starts with a copy of turn 5.
  const current = screen.getByLabelText<HTMLInputElement>("Note on turn 10");
  expect(document.activeElement).toBe(current);
  expect(current.value).toBe("chop moved");
  expect(current.selectionEnd).toBe("chop moved".length);

  tapCtrlAlt(current);
  expect(screen.queryByLabelText("Note on turn 10")).toBe(null);
  expect(document.activeElement).toBe(screen.getByLabelText("Note on turn 5"));
});

test("letting go of the Ctrl + Alt that opened the note box does not move it", () => {
  // Ctrl + Alt + right-click opens the box on the current turn. The keys are still down, and the
  // keyboard repeats them until the player lets go.
  renderNoteBox(10);
  const input = screen.getByLabelText("Note on turn 10");
  fireEvent.keyDown(input, {
    key: "Alt",
    ctrlKey: true,
    altKey: true,
    repeat: true,
  });
  fireEvent.keyUp(input, {
    key: "Alt",
    ctrlKey: true,
  });
  fireEvent.keyUp(input, { key: "Control" });
  expect(screen.queryByLabelText("Note on turn 10")).not.toBe(null);
});

test("Ctrl + Alt keeps what the player typed", () => {
  renderNoteBox();
  fireEvent.change(screen.getByLabelText("Note on turn 5"), {
    target: {
      value: "r2",
    },
  });
  tapCtrlAlt(screen.getByLabelText("Note on turn 5"));
  expect(screen.getByLabelText("Note on turn 5")).toHaveProperty("value", "r2");
});

test("a character typed with Ctrl + Alt (AltGr) does not move the note box", () => {
  renderNoteBox();
  tapCtrlAlt(screen.getByLabelText("Note on turn 5"), ["#"]);
  expect(screen.queryByLabelText("Note on turn 10")).toBe(null);
});

test("the note box saves the text and turn of one turn as the note to repeat", () => {
  ourNote = "#2 b1 | #5 chop moved";
  renderNoteBox();
  const input = screen.getByLabelText("Note on turn 5");
  fireEvent.change(input, {
    target: {
      value: "r2",
    },
  });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(setLastNote).toHaveBeenCalledWith("r2", 5);
});
