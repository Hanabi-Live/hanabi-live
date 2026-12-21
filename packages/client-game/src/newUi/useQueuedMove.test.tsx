// @vitest-environment jsdom

import { store } from "@hanabi-live/client-core/store.ts";
import { act, cleanup, render } from "@testing-library/react";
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

let shown: ReturnType<typeof useQueuedMove> | undefined;

function Probe({ state }: { readonly state: State }) {
  shown = useQueuedMove(state);
  return null;
}

function show(premove: ClientAction | undefined) {
  return <Probe state={stateWith(premove)} />;
}

test("a queued move that was dropped does not show as sent when another move is sent", () => {
  const { rerender } = render(show(QUEUED_DISCARD), { wrapper: StoreProvider });
  // On our turn, the game no longer allows the queued move, so it is dropped and not sent.
  rerender(show(undefined));
  expect(shown?.move).toBeUndefined();

  act(() => {
    store.dispatch(
      moveSent({
        move: OTHER_PLAY,
        turnNum: TURN_NUM,
        queued: false,
      }),
    );
  });

  expect(shown?.move).toBeUndefined();
  expect(shown?.sent).toBe(false);
});

test("a queued move that was sent shows until it arrives", () => {
  const { rerender } = render(show(QUEUED_DISCARD), { wrapper: StoreProvider });
  act(() => {
    store.dispatch(
      moveSent({
        move: QUEUED_DISCARD,
        turnNum: TURN_NUM,
        queued: true,
      }),
    );
  });
  rerender(show(undefined));

  expect(shown?.move).toBe(QUEUED_DISCARD);
  expect(shown?.sent).toBe(true);
});
