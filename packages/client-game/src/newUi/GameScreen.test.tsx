// @vitest-environment jsdom

import type { GameState, PlayerIndex } from "@hanabi-live/game";
import {
  gameReducer,
  getDefaultMetadata,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { discard, draw } from "@hanabi-live/game/testing";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useLayoutEffect } from "react";
import { Provider } from "react-redux";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { stubAnimate } from "../test/stubAnimate.ts";
import type { State } from "../types/State.ts";

// The moves name no table here.
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => undefined,
  getTableId: () => undefined,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
    },
  },
}));
const { store, useAppSelector } =
  await import("@hanabi-live/client-core/store.ts");
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
const { parseNote } = await import("../reducers/notesReducer.ts");
const { gameStarted, gameCleared } = await import("../gameSlice.ts");
const { GameScreen } = await import("./GameScreen.tsx");

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly unobserve = vi.fn();
  readonly disconnect = vi.fn();
}

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
  Element.prototype.getAnimations = () => [];
  document.getAnimations = () => [];
  stubAnimate();
});

afterEach(() => {
  cleanup();
  store.dispatch(gameCleared());
});

/**
 * A solo replay of a 2-player game, in a hypothetical of our own on the given turn. We make every
 * player's moves in it.
 */
function hypotheticalOnTurn(turnNum: number): State {
  const state = initialState(getDefaultMetadata(2));
  const gameState = {
    ...state.ongoingGame,
    turn: {
      ...state.ongoingGame.turn,
      turnNum,
      segment: turnNum,
      currentPlayerIndex: (turnNum % 2) as PlayerIndex,
    },
  };
  const hypothetical = {
    ongoing: gameState,
    states: [gameState],
    showDrawnCards: true,
    drawnCardsInHypothetical: [],
    morphedIdentities: [],
    cardIdentities: [],
    startingPlayerIndex: 0 as PlayerIndex,
    deducedFromShownIdentities: false,
    gameOver: undefined,
  };
  return {
    ...state,
    playing: false,
    finished: true,
    visibleState: gameState,
    replay: {
      ...state.replay,
      segment: 0,
      ownHypothetical: hypothetical,
      hypothetical,
    },
  };
}

/** Whether the clue menu is open, in the DOM of each commit that changes the turn. */
const menuOpenAtTurnChange: boolean[] = [];

function TurnProbe() {
  const turnNum = useAppSelector(
    (root) => root.game.current?.replay.hypothetical?.ongoing.turn.turnNum,
  );
  useLayoutEffect(() => {
    menuOpenAtTurnChange.push(
      // A closed menu leaves an inert copy of itself while it slides back.
      document.querySelector('[role="dialog"]:not([inert])') !== null,
    );
  }, [turnNum]);
  return null;
}

test("in a 2-player hypothetical, the first frame of the next turn shows the clue menu", () => {
  store.dispatch(gameStarted(hypotheticalOnTurn(0)));
  render(
    <Provider store={store}>
      <GameScreen />
      <TurnProbe />
    </Provider>,
  );
  // The menu of the other player opens by itself. A press beside it closes it.
  expect(screen.queryByRole("dialog")).not.toBeNull();
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("dialog")).toBeNull();

  menuOpenAtTurnChange.length = 0;
  act(() => {
    store.dispatch(gameStarted(hypotheticalOnTurn(1)));
  });

  // On the next turn, the menu of the other player opens by itself again, from the turn's first
  // frame.
  expect(menuOpenAtTurnChange).toStrictEqual([true]);
  expect(screen.queryByRole("dialog")?.getAttribute("aria-label")).toBe(
    "Give Alice a clue",
  );
});

/**
 * A replay of a 2-player game with an empty deck after the deal. It shows the discard of the given
 * card of the first player, if there is one.
 */
function replayWithHands(discarded: number | undefined): State {
  const metadata = getDefaultMetadata(2);
  const state = initialState(metadata);
  let gameState: GameState = state.ongoingGame;
  for (let order = 0; order < 10; order++) {
    gameState = gameReducer(
      gameState,
      draw(order < 5 ? 0 : 1, order),
      "spectator",
      metadata,
    );
  }
  if (discarded !== undefined) {
    // The deck is empty, so no card is drawn.
    gameState = gameReducer(
      gameState,
      discard(0, discarded, 0, 1),
      "spectator",
      metadata,
    );
  }
  return {
    ...state,
    playing: false,
    finished: true,
    visibleState: gameState,
    replay: {
      ...state.replay,
      segment: 0,
    },
  };
}

function getCardPlace(order: number): string | undefined {
  return document.querySelector<HTMLElement>(
    `[data-card-order="${CSS.escape(order.toString())}"]`,
  )?.dataset["cardPlace"];
}

test("a hand card that slides toward the chop when its hand gets shorter changes its place", () => {
  store.dispatch(gameStarted(replayWithHands(undefined)));
  render(
    <Provider store={store}>
      <GameScreen />
    </Provider>,
  );
  // The newest card is order 4, and the chop is order 0.
  const newestBefore = getCardPlace(4);
  const chopBefore = getCardPlace(0);

  act(() => {
    store.dispatch(gameStarted(replayWithHands(2)));
  });

  // The hand is drawn from the chop, on the right. Without a new card, the newer cards slide right,
  // so they move only when their place changes. The chop stays.
  expect(newestBefore).toBeDefined();
  expect(getCardPlace(4)).not.toBe(newestBefore);
  expect(getCardPlace(0)).toBe(chopBefore);
});

/** The replay on the given turn, with our note on the first card of the first player. */
function replayWithNote(turnNum: number, text: string): State {
  const state = replayWithHands(undefined);
  const variant = getVariantByRecipe(state.metadata.options.variantRecipe);
  const gameState = state.visibleState!;
  return {
    ...state,
    visibleState: {
      ...gameState,
      turn: {
        ...gameState.turn,
        turnNum,
      },
    },
    notes: {
      ...state.notes,
      ourNotes: [parseNote(variant, text)],
      allNotes: [
        [
          {
            username: "Alice",
            text,
            spectator: false,
          },
        ],
      ],
    },
  };
}

test("a hand card fades to its new face when its note changes, but not on a turn of its note", () => {
  store.dispatch(gameStarted(replayWithNote(0, "#2 [f] | #3 kt")));
  render(
    <Provider store={store}>
      <GameScreen />
    </Provider>,
  );
  // The copy of the face from before, which fades out over the card.
  const fadingFace = '[data-card-order="0"] > [inert]';

  // The tooltip of the note now shows the section of turn 2 in bold, but the card looks the same.
  act(() => {
    store.dispatch(gameStarted(replayWithNote(1, "#2 [f] | #3 kt")));
  });
  expect(document.querySelector(fadingFace)).toBeNull();

  act(() => {
    store.dispatch(gameStarted(replayWithNote(1, "#2 blank")));
  });
  expect(document.querySelector(fadingFace)).not.toBeNull();
});
