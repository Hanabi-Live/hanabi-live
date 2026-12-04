// @vitest-environment jsdom

import type { PlayerIndex } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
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
// The page has the elements that the modules look up when they load.
const modalDialog = document.createElement("dialog");
modalDialog.id = "modal-dialog";
const modalsContainer = document.createElement("div");
modalsContainer.id = "modals-container";
modalDialog.append(modalsContainer);
document.body.append(modalDialog);
const { store, useAppSelector } =
  await import("@hanabi-live/client-core/store.ts");
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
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
  Element.prototype.animate = () =>
    ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
      addEventListener: vi.fn(),
    }) as unknown as Animation;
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
    startingPlayerIndex: 0 as PlayerIndex,
    deducedFromShownIdentities: false,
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
