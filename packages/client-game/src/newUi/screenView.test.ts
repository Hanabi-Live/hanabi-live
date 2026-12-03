import type { CardOrder, GameState } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "../types/State.ts";

vi.mock("../oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {},
}));
vi.mock("../oldUi/arrows.ts", () => ({}));
vi.mock("../oldUi/getCardOrStackBase.ts", () => ({}));
vi.mock("../oldUi/konvaHelpers.ts", () => ({}));
vi.mock("@hanabi-live/client-core/utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
const { getStrikeSegments } = await import("./screenView.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { gameStarted } = await import("../gameSlice.ts");

function withDiscards(
  gameState: GameState,
  orders: readonly number[],
): GameState {
  return {
    ...gameState,
    discardStacks: gameState.discardStacks.map((_stack, suitIndex) =>
      suitIndex === 0 ? (orders as readonly CardOrder[]) : [],
    ) as unknown as GameState["discardStacks"],
  };
}

function withHypothetical(own: boolean): State {
  const initial = initialState(getDefaultMetadata(5));
  const start = withDiscards(initial.ongoingGame, [0]);
  const shown = withDiscards(initial.ongoingGame, [0, 1]);
  const hypothetical = {
    ongoing: shown,
    states: [start, shown],
    showDrawnCards: false,
    drawnCardsInHypothetical: [],
    morphedIdentities: [],
    startingPlayerIndex: undefined,
    deducedFromShownIdentities: false,
  };
  return {
    ...initial,
    visibleState: shown,
    replay: {
      ...initial.replay,
      hypothetical,
      ownHypothetical: own ? hypothetical : undefined,
      shared: {
        segment: 0,
        useSharedSegments: true,
        leader: "leader",
        amLeader: !own,
        replayStartedAt: "2026-01-01T00:00:00.000Z",
        spoilerFree: false,
        canPlayAgain: false,
        restartDeclined: [],
        hypothetical: own ? undefined : hypothetical,
        hypotheticalPosition: undefined,
        ownHypotheticalPosition: undefined,
      },
    },
  };
}

function withStrike(own: boolean): State {
  const state = withHypothetical(own);
  const { hypothetical } = state.replay;
  const struck = {
    ...hypothetical!.ongoing,
    strikes: [
      {
        order: 1 as CardOrder,
        segment: 3,
      },
    ],
  };
  const withStrikes = {
    ...hypothetical!,
    ongoing: struck,
  };
  return {
    ...state,
    replay: {
      ...state.replay,
      hypothetical: withStrikes,
      ownHypothetical: own ? withStrikes : undefined,
      shared: {
        ...state.replay.shared!,
        hypothetical: own ? undefined : withStrikes,
      },
    },
  };
}

/** The strike boxes of a state that is also the state of the game screen. */
function strikeSegments(state: State): ReadonlyArray<number | undefined> {
  store.dispatch(gameStarted(state));
  return getStrikeSegments(state);
}

describe("getStrikeSegments", () => {
  test.each([
    ["the leader's hypothetical", false],
    ["our own hypothetical", true],
  ])("has the strikes of %s, which are on its timeline", (_name, own) => {
    expect(strikeSegments(withStrike(own))).toEqual([3]);
  });
});
