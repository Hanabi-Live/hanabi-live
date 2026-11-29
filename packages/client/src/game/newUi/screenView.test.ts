import type { CardOrder, GameState } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "../types/State.ts";

vi.mock("../ui/UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../modals.ts", () => ({}));
vi.mock("../../Globals.ts", () => ({
  globals: {},
}));
vi.mock("../ui/arrows.ts", () => ({}));
vi.mock("../ui/getCardOrStackBase.ts", () => ({}));
vi.mock("../ui/konvaHelpers.ts", () => ({}));
vi.mock("../../utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
const { getDiscardRows, getStrikeSegments } = await import("./screenView.ts");
const { globals: uiGlobals } = await import("../ui/UiGlobals.ts");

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

function linkedCards(state: State): ReadonlyMap<number, boolean> {
  return new Map(
    getDiscardRows(state)
      .flat()
      .map((card) => [card.order, card.linked]),
  );
}

describe("getDiscardRows", () => {
  test("links every card in the leader's hypothetical, which has a timeline", () => {
    expect(linkedCards(withHypothetical(false))).toEqual(
      new Map([
        [0, true],
        [1, true],
      ]),
    );
  });

  test("links no card in our own hypothetical, which has no timeline", () => {
    expect(linkedCards(withHypothetical(true))).toEqual(
      new Map([
        [0, false],
        [1, false],
      ]),
    );
  });
});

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
  (uiGlobals as { state: State }).state = state;
  return getStrikeSegments(state);
}

describe("getStrikeSegments", () => {
  test("has the strikes of the leader's hypothetical, which has a timeline", () => {
    expect(strikeSegments(withStrike(false))).toEqual([3]);
  });

  test("has no strikes in our own hypothetical, which has no timeline", () => {
    expect(strikeSegments(withStrike(true))).toEqual([]);
  });
});
