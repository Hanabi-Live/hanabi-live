// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { moveSent, sentMoveCleared } from "../gameSlice.ts";
import { StoreProvider } from "../test/StoreProvider.tsx";
import type { ClientAction } from "../types/ClientAction.ts";
import type { State } from "../types/State.ts";
import { useQueuedMove } from "./useQueuedMove.ts";

afterEach(() => {
  cleanup();
  store.dispatch(sentMoveCleared());
});

const TURN_NUM = 5;
const QUEUED_DISCARD = {
  type: "discard",
  order: 1,
} as unknown as ClientAction;
const OTHER_PLAY = {
  type: "play",
  order: 2,
} as unknown as ClientAction;

function stateWith(premove: ClientAction | undefined): State {
  return {
    premove,
    ongoingGame: {
      turn: {
        turnNum: TURN_NUM,
      },
    },
  } as unknown as State;
}

/** Shows the hook with a queued discard, and returns the result and a way to change the move. */
function renderQueuedDiscard() {
  return renderHook(
    ({ state }: { readonly state: State }) => useQueuedMove(state),
    {
      initialProps: {
        state: stateWith(QUEUED_DISCARD),
      },
      wrapper: StoreProvider,
    },
  );
}

test("a queued move that was dropped does not show as sent when another move is sent", () => {
  const { rerender, result } = renderQueuedDiscard();
  // On our turn, the game no longer allows the queued move, so it is dropped and not sent.
  rerender({ state: stateWith(undefined) });
  expect(result.current.move).toBeUndefined();

  act(() => {
    store.dispatch(
      moveSent({
        move: OTHER_PLAY,
        turnNum: TURN_NUM,
        queued: false,
      }),
    );
  });

  expect(result.current.move).toBeUndefined();
  expect(result.current.sent).toBe(false);
});

test("a queued move that was sent shows until it arrives", () => {
  const { rerender, result } = renderQueuedDiscard();
  act(() => {
    store.dispatch(
      moveSent({
        move: QUEUED_DISCARD,
        turnNum: TURN_NUM,
        queued: true,
      }),
    );
  });
  rerender({ state: stateWith(undefined) });

  expect(result.current.move).toBe(QUEUED_DISCARD);
  expect(result.current.sent).toBe(true);
});
