// @vitest-environment jsdom

import type { CardOrder } from "@hanabi-live/game";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import type { State } from "../types/State.ts";
import { useNoteCard } from "./useNoteCard.ts";

afterEach(() => {
  cleanup();
});

const ORDER = 3 as CardOrder;
/** A stack base takes a note, but it is not a card in the deck. */
const STACK_BASE_ORDER = 50 as CardOrder;

function stateWith(location: number | string, finished = false): State {
  const deck: Array<{ location: number | string }> = [];
  deck[ORDER] = { location };
  return {
    finished,
    visibleState: {
      deck,
    },
  } as unknown as State;
}

let noteCard: CardOrder | undefined;
let setNoteCard: ReturnType<typeof useNoteCard>[1];

function Probe({ state }: { readonly state: State }) {
  [noteCard, setNoteCard] = useNoteCard(state);
  return null;
}

function open(order: CardOrder) {
  act(() => {
    setNoteCard(order);
  });
}

test("the note box stays open while its card stays in its place", () => {
  const { rerender } = render(<Probe state={stateWith(0)} />);
  open(ORDER);
  rerender(<Probe state={stateWith(0)} />);
  expect(noteCard).toBe(ORDER);
});

test("the note box closes when its card is played", () => {
  const { rerender } = render(<Probe state={stateWith(0)} />);
  open(ORDER);
  rerender(<Probe state={stateWith("playStack")} />);
  expect(noteCard).toBeUndefined();

  // It does not open again when the card is back, such as in a replay.
  rerender(<Probe state={stateWith(0)} />);
  expect(noteCard).toBeUndefined();
});

test("the note box closes when the game ends", () => {
  const { rerender } = render(<Probe state={stateWith(0)} />);
  open(ORDER);
  rerender(<Probe state={stateWith(0, true)} />);
  expect(noteCard).toBeUndefined();
});

test("the note box of a stack base stays open when a card moves", () => {
  const { rerender } = render(<Probe state={stateWith(0)} />);
  open(STACK_BASE_ORDER);
  rerender(<Probe state={stateWith("discard")} />);
  expect(noteCard).toBe(STACK_BASE_ORDER);
});
