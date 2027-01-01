// @vitest-environment jsdom

import type { CardOrder } from "@hanabi-live/game";
import { act, cleanup, renderHook } from "@testing-library/react";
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

/** Shows the hook with a state, and returns the result and a way to show it with another state. */
function renderNoteCard(state: State) {
  return renderHook(
    ({ shownState }: { readonly shownState: State }) => useNoteCard(shownState),
    {
      initialProps: {
        shownState: state,
      },
    },
  );
}

function open(
  result: ReturnType<typeof renderNoteCard>["result"],
  order: CardOrder,
) {
  act(() => {
    result.current[1](order);
  });
}

test("the note box stays open while its card stays in its place", () => {
  const { rerender, result } = renderNoteCard(stateWith(0));
  open(result, ORDER);
  rerender({ shownState: stateWith(0) });
  expect(result.current[0]).toBe(ORDER);
});

test("the note box closes when its card is played", () => {
  const { rerender, result } = renderNoteCard(stateWith(0));
  open(result, ORDER);
  rerender({ shownState: stateWith("playStack") });
  expect(result.current[0]).toBeUndefined();

  // It does not open again when the card is back, such as in a replay.
  rerender({ shownState: stateWith(0) });
  expect(result.current[0]).toBeUndefined();
});

test("the note box closes when the game ends", () => {
  const { rerender, result } = renderNoteCard(stateWith(0));
  open(result, ORDER);
  rerender({ shownState: stateWith(0, true) });
  expect(result.current[0]).toBeUndefined();
});

test("the note box of a stack base stays open when a card moves", () => {
  const { rerender, result } = renderNoteCard(stateWith(0));
  open(result, STACK_BASE_ORDER);
  rerender({ shownState: stateWith("discard") });
  expect(result.current[0]).toBe(STACK_BASE_ORDER);
});
