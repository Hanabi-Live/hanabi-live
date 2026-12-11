import type { CardOrder, GameState, PlayerIndex } from "@hanabi-live/game";
import {
  gameReducer,
  getDefaultMetadata,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { discard, draw } from "@hanabi-live/game/testing";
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
const { getShownIdentities, getStrikeSegments } =
  await import("./screenView.ts");
const { initializeHypotheticalState, hypotheticalStateReducer } =
  await import("../hypotheticalState.ts");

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
    cardIdentities: [],
    startingPlayerIndex: undefined,
    deducedFromShownIdentities: false,
    gameOver: undefined,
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

/** The strike boxes of a state. */
function strikeSegments(state: State): ReadonlyArray<number | undefined> {
  return getStrikeSegments(
    state,
    getVariantByRecipe(state.metadata.options.variantRecipe),
  );
}

describe("getStrikeSegments", () => {
  test.each([
    ["the leader's hypothetical", false],
    ["our own hypothetical", true],
  ])("has the strikes of %s, which are on its timeline", (_name, own) => {
    expect(strikeSegments(withStrike(own))).toEqual([3]);
  });
});

describe("getShownIdentities", () => {
  test("keeps the identities of the cards that a hypothetical did not hide", () => {
    const metadata = getDefaultMetadata(2);
    const initial = initialState(metadata);
    let ongoing = initial.ongoingGame;
    for (let order = 0; order < 10; order++) {
      ongoing = gameReducer(
        ongoing,
        draw(order < 5 ? 0 : 1, order),
        "hypothetical",
        metadata,
      );
    }
    let hypothetical = initializeHypotheticalState(
      ongoing,
      false,
      [],
      metadata,
      [],
    );
    // Each discard draws a card, which the hypothetical hides.
    for (const [playerIndex, order, drawnOrder] of [
      [0, 0, 10],
      [1, 5, 11],
    ] as const) {
      for (const action of [
        discard(playerIndex, order, 0, 1),
        draw(playerIndex, drawnOrder),
        {
          type: "turn",
          turn: playerIndex + 1,
          currentPlayerIndex: (1 - playerIndex) as PlayerIndex,
        } as const,
      ]) {
        hypothetical = hypotheticalStateReducer(hypothetical, action, metadata);
      }
    }
    const cardIdentities = initial.cardIdentities.map((_identity, order) => ({
      suitIndex: 0,
      rank: order < 12 ? 2 : undefined,
    })) as State["cardIdentities"];

    const identities = getShownIdentities({
      ...initial,
      cardIdentities,
      replay: {
        ...initial.replay,
        hypothetical,
      },
    });

    expect(identities[1]).toEqual({
      suitIndex: 0,
      rank: 2,
    });
    expect(identities[6]).toEqual({
      suitIndex: 0,
      rank: 2,
    });
    expect(identities[10]).toEqual({
      suitIndex: undefined,
      rank: undefined,
    });
    expect(identities[11]).toEqual({
      suitIndex: undefined,
      rank: undefined,
    });
  });
});
