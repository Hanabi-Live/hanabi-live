import type * as Game from "@hanabi-live/game";
import type { CardIdentity, CardOrder, PlayerIndex } from "@hanabi-live/game";
import {
  CardStatus,
  MAX_STRIKES,
  gameReducer,
  getDeckPossibilities,
  getDefaultMetadata,
  getInitialGameState,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { draw, misplay, rankClue } from "@hanabi-live/game/testing";
import { describe, expect, test, vi } from "vitest";
import { getNumCardOrders } from "./cardOrders.ts";
import type { ActionIncludingHypothetical } from "./hypotheticalState.ts";
import {
  getVisibleMetadata,
  hypotheticalStateReducer,
  initializeHypotheticalState,
  undoHypotheticalTurn,
} from "./hypotheticalState.ts";
import { morphedOrders } from "./test/morphedOrders.ts";
import type { State } from "./types/State.ts";

vi.mock("@hanabi-live/game", async (importOriginal) => {
  const original = await importOriginal<typeof Game>();
  return {
    ...original,
    gameReducer: vi.fn(original.gameReducer),
  };
});

const metadata = getDefaultMetadata(2);
let startingState = getInitialGameState(metadata);
for (let order = 0; order < 10; order++) {
  startingState = gameReducer(
    startingState,
    draw(order < 5 ? 0 : 1, order),
    "hypothetical",
    metadata,
  );
}

describe("hypothetical state", () => {
  test.each([false, true])(
    "initializes with showDrawnCards = %s",
    (showDrawnCards) => {
      const state = initializeHypotheticalState(
        startingState,
        showDrawnCards,
        [],
        metadata,
        [],
      );
      expect(state.ongoing).toBe(startingState);
      expect(state.states).toEqual([startingState]);
      expect(state.states[0]).toBe(startingState);
      expect(state.startingPlayerIndex).toBe(0);
      expect(state.showDrawnCards).toBe(showDrawnCards);
      expect(state.drawnCardsInHypothetical).toEqual([]);
      expect(morphedOrders(state.morphedIdentities)).toEqual([]);
      expect(state.morphedIdentities).toHaveLength(
        getNumCardOrders(getVariantByRecipe(metadata.options.variantRecipe)),
      );
    },
  );

  test.each([1, undefined] as const)(
    "captures starting player %s from the selected state",
    (currentPlayerIndex) => {
      const selected = {
        ...startingState,
        turn: {
          ...startingState.turn,
          segment: 7,
          currentPlayerIndex,
        },
      };
      const state = initializeHypotheticalState(
        selected,
        false,
        [],
        metadata,
        [],
      );
      expect(state.ongoing).toBe(selected);
      expect(state.states[0]).toBe(selected);
      expect(state.startingPlayerIndex).toBe(currentPlayerIndex);
    },
  );

  test("applies initial actions sequentially while retaining the starting player", () => {
    const action = {
      ...rankClue(3, 1, [], 0),
      ignoreNegative: true,
    };
    const state = initializeHypotheticalState(
      startingState,
      false,
      [
        {
          type: "morph",
          order: 0 as CardOrder,
          identity: {
            suitIndex: undefined,
            rank: 3,
          },
        },
        action,
        action,
      ],
      metadata,
      [],
    );
    expect(state.startingPlayerIndex).toBe(0);
    expect(state.states[0]).toBe(startingState);
    expect(state.states).toHaveLength(3);
    expect(state.ongoing.clueTokens).toBe(startingState.clueTokens - 2);
    expect(state.ongoing.clues.map((clue) => clue.negativeList)).toEqual([
      [],
      [],
    ]);
    expect(state.morphedIdentities[0]).toEqual({
      suitIndex: undefined,
      rank: 3,
    });
  });

  test("an unmorph returns the game state to what it was before the morph", () => {
    const initial = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    let state = hypotheticalStateReducer(
      initial,
      {
        type: "morph",
        order: 30 as CardOrder,
        identity: {
          suitIndex: undefined,
          rank: undefined,
        },
      },
      metadata,
    );
    expect(state.morphedIdentities[30]).toEqual({
      suitIndex: undefined,
      rank: undefined,
    });
    expect(state.morphedIdentities[0]).toBeUndefined();
    state = hypotheticalStateReducer(
      state,
      {
        type: "morph",
        order: 30 as CardOrder,
        identity: {
          suitIndex: 1,
          rank: 2,
        },
      },
      metadata,
    );
    expect(state.morphedIdentities[30]).toEqual({
      suitIndex: 1,
      rank: 2,
    });
    state = hypotheticalStateReducer(
      state,
      {
        type: "unmorph",
        order: 30 as CardOrder,
      },
      metadata,
    );
    expect(morphedOrders(state.morphedIdentities)).toEqual([]);
    // The morph changed the cards of the deck, and the unmorph changed them back.
    expect(state.ongoing).toStrictEqual<unknown>(startingState);
    expect(state.states).toStrictEqual<unknown>(initial.states);
    expect(morphedOrders(initial.morphedIdentities)).toEqual([]);
  });

  test.each(["morph", "unmorph"] as const)(
    "ignores a %s of a card order that does not exist",
    (type) => {
      const initial = initializeHypotheticalState(
        startingState,
        false,
        [],
        metadata,
        [],
      );
      const order = initial.morphedIdentities.length as CardOrder;
      const state = hypotheticalStateReducer(
        initial,
        type === "morph"
          ? {
              type,
              order,
              identity: {
                suitIndex: 0,
                rank: 1,
              },
            }
          : {
              type,
              order,
            },
        metadata,
      );
      expect(state.morphedIdentities).toHaveLength(
        initial.morphedIdentities.length,
      );
    },
  );

  test.each([
    {
      name: "duplicate",
      order: 0,
    },
    {
      name: "skipped",
      order: startingState.deck.length + 1,
    },
  ])("ignores a received $name draw order", ({ order }) => {
    const initial = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );

    const result = hypotheticalStateReducer(
      initial,
      draw(0, order, 0, 1),
      metadata,
    );

    expect(result).toBe<unknown>(initial);
  });

  test.each([-1, metadata.options.numPlayers, 1.5])(
    "ignores a received draw with invalid player index %s",
    (playerIndex) => {
      const initial = initializeHypotheticalState(
        startingState,
        false,
        [],
        metadata,
        [],
      );

      const result = hypotheticalStateReducer(
        initial,
        draw(playerIndex as PlayerIndex, startingState.deck.length, 0, 1),
        metadata,
      );

      expect(result).toBe<unknown>(initial);
    },
  );

  test("ignores a received draw when the deck is empty", () => {
    const emptyDeckState = {
      ...startingState,
      cardsRemainingInTheDeck: 0,
    };
    const initial = initializeHypotheticalState(
      emptyDeckState,
      false,
      [],
      metadata,
      [],
    );

    const result = hypotheticalStateReducer(
      initial,
      draw(0, emptyDeckState.deck.length, 0, 1),
      metadata,
    );

    expect(result).toBe<unknown>(initial);
  });

  test("allows drawing the last remaining card", () => {
    const finalCardState = {
      ...startingState,
      cardsRemainingInTheDeck: 1,
    };
    const initial = initializeHypotheticalState(
      finalCardState,
      false,
      [],
      metadata,
      [],
    );
    const nextOrder = finalCardState.deck.length;

    const result = hypotheticalStateReducer(
      initial,
      draw(0, nextOrder, 0, 1),
      metadata,
    );

    expect(result.ongoing.cardsRemainingInTheDeck).toBe(0);
    expect(result.ongoing.deck).toHaveLength(nextOrder + 1);
    expect(result.ongoing.hands[0]).toContain<number>(nextOrder);
    expect(initial.ongoing.cardsRemainingInTheDeck).toBe(1);
  });

  test("ignores a repeated draw after applying it once", () => {
    const initial = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    const nextOrder = startingState.deck.length;
    const once = hypotheticalStateReducer(
      initial,
      draw(0, nextOrder, 0, 1),
      metadata,
    );
    const twice = hypotheticalStateReducer(
      once,
      draw(0, nextOrder, 0, 1),
      metadata,
    );

    expect(twice).toBe(once);
    const drawnCards = once.ongoing.hands[0].filter(
      (order) => order === nextOrder,
    );
    expect(drawnCards).toHaveLength(1);
  });

  test("records every hidden draw and toggles all drawn identities", () => {
    const initial = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    const order = startingState.deck.length;
    let state = hypotheticalStateReducer(
      initial,
      draw(0, order, 0, 1),
      metadata,
    );
    state = hypotheticalStateReducer(state, draw(0, order + 1, 0, 1), metadata);
    expect(state.drawnCardsInHypothetical).toEqual([order, order + 1]);
    expect(state.morphedIdentities[order]).toEqual({
      suitIndex: undefined,
      rank: undefined,
    });
    expect(state.ongoing.cardsRemainingInTheDeck).toBe(
      startingState.cardsRemainingInTheDeck - 2,
    );
    expect(state.states).toBe<unknown>(initial.states);
    state = hypotheticalStateReducer(
      state,
      {
        type: "morph",
        order: 0 as CardOrder,
        identity: {
          suitIndex: 1,
          rank: 2,
        },
      },
      metadata,
    );
    const { ongoing } = state;
    state = hypotheticalStateReducer(
      state,
      {
        type: "showDrawnCards",
        showDrawnCards: true,
      },
      metadata,
    );
    expect(state.showDrawnCards).toBe(true);
    // The cards drawn while hidden show their identities.
    expect(morphedOrders(state.morphedIdentities)).toEqual([0]);
    expect(state.ongoing).toBe(ongoing);
    state = hypotheticalStateReducer(state, draw(0, order + 2, 0, 2), metadata);
    expect(state.morphedIdentities[order + 2]).toBeUndefined();
    const afterDraw = state.ongoing;
    state = hypotheticalStateReducer(
      state,
      {
        type: "showDrawnCards",
        showDrawnCards: false,
      },
      metadata,
    );
    expect(state.showDrawnCards).toBe(false);
    for (const drawnOrder of [order, order + 1, order + 2]) {
      expect(state.morphedIdentities[drawnOrder]).toEqual({
        suitIndex: undefined,
        rank: undefined,
      });
    }
    expect(state.morphedIdentities[0]).toEqual({
      suitIndex: 1,
      rank: 2,
    });
    expect(state.ongoing).toBe(afterDraw);
    expect(state.drawnCardsInHypothetical).toEqual([
      order,
      order + 1,
      order + 2,
    ]);
    expect(initial.drawnCardsInHypothetical).toEqual([]);
  });

  describe.each(["play", "discard"] as const)("a received %s", (type) => {
    function cardAction(order: number) {
      return type === "play"
        ? ({
            type: "play",
            playerIndex: 0,
            order: order as CardOrder,
            identity: {
              suitIndex: 0,
              rank: 1,
            },
          } as const)
        : ({
            type: "discard",
            playerIndex: 0,
            order: order as CardOrder,
            identity: {
              suitIndex: 0,
              rank: 1,
            },
          } as const);
    }

    // Persisted shared replay actions bypass the local action planner. Applying any of these would
    // leave the same order in two collections or reference a card that has not been drawn.
    test.each([
      ["in another player's hand", 5],
      ["that has not been drawn", 20],
    ])("is ignored for a card %s", (_description, order) => {
      const original = initializeHypotheticalState(
        startingState,
        false,
        [],
        metadata,
        [],
      );
      expect(original.ongoing.hands[0]).not.toContain(order);

      const result = hypotheticalStateReducer(
        original,
        cardAction(order),
        metadata,
      );
      expect(result).toBe<unknown>(original);
    });

    test("is ignored for a card that already left the hand", () => {
      const original = initializeHypotheticalState(
        startingState,
        false,
        [cardAction(0)],
        metadata,
        [],
      );
      expect(original.ongoing.hands[0]).not.toContain(0);

      const result = hypotheticalStateReducer(
        original,
        cardAction(0),
        metadata,
      );
      expect(result).toBe<unknown>(original);
    });
  });

  test("applies a clue's ignoreNegative as sent", () => {
    const initial = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    const action = rankClue(3, 1, [], 0);
    expect(action.ignoreNegative).toBe(false);
    const state = hypotheticalStateReducer(initial, action, metadata);
    expect(state.ongoing.clues.at(-1)?.negativeList).toEqual<unknown>(
      startingState.hands[0],
    );
  });

  test("saves segment changes and Back restores the previous saved state", () => {
    let state = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    state = hypotheticalStateReducer(state, rankClue(3, 0, [], 1), metadata);
    const firstMove = state.ongoing;
    expect(firstMove.turn.segment).toBe(1);
    expect(state.states).toHaveLength(2);
    expect(state.states[1]).toBe(firstMove);
    state = hypotheticalStateReducer(state, rankClue(3, 1, [], 0), metadata);
    expect(state.states).toHaveLength(3);
    state = hypotheticalStateReducer(state, { type: "back" }, metadata);
    expect(state.ongoing).toBe(firstMove);
    expect(state.states).toHaveLength(2);
    state = hypotheticalStateReducer(state, { type: "back" }, metadata);
    expect(state.ongoing).toBe(startingState);
  });

  test("a Back with no move to undo keeps the starting state", () => {
    let state = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    state = hypotheticalStateReducer(state, { type: "back" }, metadata);
    expect(state.states).toEqual([startingState]);
    state = hypotheticalStateReducer(state, rankClue(3, 0, [], 1), metadata);
    expect(state.states).toHaveLength(2);
    state = hypotheticalStateReducer(state, { type: "back" }, metadata);
    expect(state.ongoing).toBe(startingState);
  });

  test("a morph that contradicts a clue keeps the empathy of the other cards", () => {
    let state = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    // Bob has no 3. Then his first card becomes a 3 and gets a 3 clue.
    state = hypotheticalStateReducer(state, rankClue(3, 0, [], 1), metadata);
    state = hypotheticalStateReducer(
      state,
      {
        type: "morph",
        order: 5 as CardOrder,
        identity: {
          suitIndex: 0,
          rank: 3,
        },
      },
      metadata,
    );
    state = hypotheticalStateReducer(state, rankClue(3, 0, [5], 1), metadata);
    const neighbor = state.ongoing.deck[6];
    expect(neighbor?.possibleCardsForEmpathy.length).toBeGreaterThan(0);
    expect(neighbor?.possibleCards.length).toBeGreaterThan(0);
  });

  test("showing drawn cards removes their morphs from the deck", () => {
    const order = startingState.deck.length as CardOrder;
    const cardIdentities: CardIdentity[] = [];
    cardIdentities[order] = {
      suitIndex: 0,
      rank: 1,
    };
    let state = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      cardIdentities,
    );
    state = hypotheticalStateReducer(state, draw(0, order, 0, 1), metadata);
    expect(state.ongoing.cardStatus[0][5]).toBe(CardStatus.Critical);

    // The red 1 is shown as a second red 5.
    state = hypotheticalStateReducer(
      state,
      {
        type: "morph",
        order,
        identity: {
          suitIndex: 0,
          rank: 5,
        },
      },
      metadata,
    );
    expect(state.ongoing.cardStatus[0][5]).toBe(CardStatus.NeedsToBePlayed);
    state = hypotheticalStateReducer(
      state,
      {
        type: "showDrawnCards",
        showDrawnCards: true,
      },
      metadata,
    );
    expect(state.morphedIdentities[order]).toBeUndefined();
    expect(state.ongoing.cardStatus[0][5]).toBe(CardStatus.Critical);
  });

  test("a hidden drawn card does not show in the empathy of the other cards", () => {
    const order = startingState.deck.length as CardOrder;
    let state = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    // Alice draws the only red 5, which is hidden.
    state = hypotheticalStateReducer(state, draw(0, order, 0, 5), metadata);
    const bobsCard = state.ongoing.deck[5];
    expect(
      bobsCard?.possibleCardsForEmpathy.some(
        ([suitIndex, rank]) => suitIndex === 0 && rank === 5,
      ),
    ).toBe(true);
  });

  test("uses the real game reducer from the hypothetical perspective", () => {
    const initial = initializeHypotheticalState(
      startingState,
      false,
      [],
      metadata,
      [],
    );
    const reducer = vi.mocked(gameReducer);
    reducer.mockClear();
    try {
      let state = hypotheticalStateReducer(
        initial,
        {
          type: "morph",
          order: 0 as CardOrder,
          identity: {
            suitIndex: undefined,
            rank: undefined,
          },
        },
        metadata,
      );
      state = hypotheticalStateReducer(
        state,
        {
          type: "unmorph",
          order: 0 as CardOrder,
        },
        metadata,
      );
      expect(reducer).not.toHaveBeenCalled();
      const action = draw(0, startingState.deck.length, 0, 1);
      hypotheticalStateReducer(state, action, metadata);
      expect(reducer).toHaveBeenCalledTimes(1);
      // The first argument is an Immer draft that is revoked after the transition.
      expect(reducer.mock.calls[0]?.slice(1)).toEqual([
        action,
        "hypothetical",
        metadata,
      ]);
    } finally {
      reducer.mockClear();
    }
  });

  test("a morph of a card that the others see changes the deck, not their empathy", () => {
    // The first player holds a green 5 (order 0), and the second player has a 5 clued (order 5).
    const identities = [
      [2, 5],
      [0, 1],
      [0, 1],
      [1, 1],
      [1, 1],
      [0, 5],
      [3, 1],
      [3, 1],
      [4, 1],
      [4, 1],
    ] as const;
    let dealtState = getInitialGameState(metadata);
    for (const [order, [suitIndex, rank]] of identities.entries()) {
      dealtState = gameReducer(
        dealtState,
        draw(order < 5 ? 0 : 1, order, suitIndex, rank),
        "hypothetical",
        metadata,
      );
    }
    const cluedOrder = 5;
    const cardIdentities = identities.map(([suitIndex, rank]) => ({
      suitIndex,
      rank,
    }));

    let state = initializeHypotheticalState(
      dealtState,
      true,
      [rankClue(5, 0, [cluedOrder], 1)],
      metadata,
      cardIdentities,
    );
    function empathy() {
      return state.ongoing.deck[cluedOrder]?.possibleCardsForEmpathy;
    }
    const startingEmpathy = empathy();

    // The deck loses its only green 5. The second player still sees that their 5 is not green.
    state = hypotheticalStateReducer(
      state,
      {
        type: "morph",
        order: 0 as CardOrder,
        identity: {
          suitIndex: 3,
          rank: 1,
        },
      },
      metadata,
    );
    expect(state.ongoing.stats.maxScore).toBe(dealtState.stats.maxScore - 1);
    expect(empathy()).toEqual(startingEmpathy);

    // The deck gets a second yellow 5, so their 5 can still be yellow.
    state = hypotheticalStateReducer(
      state,
      {
        type: "morph",
        order: 1 as CardOrder,
        identity: {
          suitIndex: 1,
          rank: 5,
        },
      },
      metadata,
    );
    expect(empathy()).toEqual(startingEmpathy);

    state = hypotheticalStateReducer(
      state,
      {
        type: "unmorph",
        order: 0 as CardOrder,
      },
      metadata,
    );
    expect(state.ongoing.stats.maxScore).toBe(dealtState.stats.maxScore);
    expect(empathy()).toEqual(startingEmpathy);
    expect(state.ongoing.deck[0]).toMatchObject({
      suitIndex: 2,
      rank: 5,
    });
  });

  const lastSegment = {
    ...startingState.turn,
    segment: 0,
  };
  test.each([
    {
      name: "the final round",
      endCondition: "normal",
      turn: {
        ...lastSegment,
        endTurnNum: startingState.turn.turnNum + 1,
      },
    },
    {
      name: "a strikeout",
      endCondition: "strikeout",
      turn: lastSegment,
      strikes: Array.from({ length: MAX_STRIKES }, (_, i) => ({
        order: i as CardOrder,
        segment: 0,
      })),
    },
    {
      name: "the maximum score",
      endCondition: "normal",
      turn: lastSegment,
      score: startingState.stats.maxScore,
    },
  ])("ends after $name", (overrides) => {
    const { name: _name, endCondition, ...stateOverrides } = overrides;
    const ended = initializeHypotheticalState(
      {
        ...startingState,
        ...stateOverrides,
      },
      false,
      [rankClue(3, 0, [], 1)],
      metadata,
      [],
    );
    expect(ended.ongoing.turn.currentPlayerIndex).toBeUndefined();
    expect(ended.gameOver?.endCondition).toBe(endCondition);

    const next = hypotheticalStateReducer(
      ended,
      rankClue(3, 1, [], 0),
      metadata,
    );
    expect(next.ongoing).toBe(ended.ongoing);
  });

  test("saves a move that ends the hypothetical with cards left in the deck", () => {
    const twoStrikes = {
      ...startingState,
      turn: {
        ...startingState.turn,
        segment: 0,
      },
      strikes: Array.from({ length: MAX_STRIKES - 1 }, (_, i) => ({
        order: i as CardOrder,
        segment: 0,
      })),
    };
    const started = initializeHypotheticalState(
      twoStrikes,
      false,
      [],
      metadata,
      [],
    );
    const ended = hypotheticalStateReducer(
      started,
      misplay(0, 0, 0, 5),
      metadata,
    );
    expect(ended.ongoing.turn.currentPlayerIndex).toBeUndefined();
    expect(ended.states).toHaveLength(2);
    expect(ended.states[1]).toBe(ended.ongoing);
    expect(ended.ongoing.turn.segment).toBe(1);

    const back = hypotheticalStateReducer(ended, { type: "back" }, metadata);
    expect(back.gameOver).toBeUndefined();
  });

  test.each([
    {
      rank: 5,
      ends: true,
    },
    {
      rank: 1,
      ends: false,
    },
  ] as const)(
    "with a rank $rank last in the final round, ends = $ends",
    ({ rank, ends }) => {
      let finalRound = getInitialGameState(metadata);
      for (let order = 0; order < 10; order++) {
        finalRound = gameReducer(
          finalRound,
          order < 5 ? draw(0, order) : draw(1, order, 0, rank),
          "hypothetical",
          metadata,
        );
      }
      finalRound = {
        ...finalRound,
        turn: {
          ...finalRound.turn,
          endTurnNum: finalRound.turn.turnNum + metadata.options.numPlayers,
        },
      };

      const state = initializeHypotheticalState(
        finalRound,
        false,
        [rankClue(3, 0, [], 1)],
        metadata,
        [],
      );
      expect(state.ongoing.turn.currentPlayerIndex).toBe(ends ? undefined : 1);
    },
  );

  // The server's `undo_hypothetical_turn` has the same test.
  test("going back removes the last turn's moves and keeps changed cards", () => {
    const identity = {
      suitIndex: 0,
      rank: 1,
    } as const;
    function card(
      type: "play" | "discard",
      order: number,
    ): ActionIncludingHypothetical {
      return {
        type,
        playerIndex: 0,
        order: order as CardOrder,
        identity,
      };
    }

    function turn(turnNum: number): ActionIncludingHypothetical {
      return {
        type: "turn",
        turn: turnNum,
        currentPlayerIndex: 0,
      };
    }
    const morph: ActionIncludingHypothetical = {
      type: "morph",
      order: 2 as CardOrder,
      identity,
    };
    const unmorph: ActionIncludingHypothetical = {
      type: "unmorph",
      order: 6 as CardOrder,
    };

    const first = [card("play", 0), turn(1)];
    const actions = [
      ...first,
      morph,
      card("discard", 3),
      card("play", 4),
      turn(5),
      unmorph,
    ];
    const undone = undoHypotheticalTurn(actions);
    expect(undone).toEqual([...first, morph, unmorph]);
    expect(undoHypotheticalTurn(undone)).toEqual([morph, unmorph]);
    expect(undoHypotheticalTurn([morph])).toEqual([morph]);
  });

  test.each([
    [false, true],
    [true, false],
  ])(
    "with showDrawnCards = %s, the deck can hold the red 5 of the hidden hand: %s",
    (showDrawnCards, possible) => {
      // A spectator sees the red 5 in the hand of the first player, who starts the hypothetical.
      const spectatorMetadata = {
        ...metadata,
        ourPlayerIndex: undefined,
      };
      let ongoing = getInitialGameState(spectatorMetadata);
      for (let order = 0; order < 10; order++) {
        ongoing = gameReducer(
          ongoing,
          order === 0
            ? draw(0, order, 0, 5)
            : draw(order < 5 ? 0 : 1, order, 1, 1),
          "spectator",
          spectatorMetadata,
        );
      }
      const hypothetical = initializeHypotheticalState(
        ongoing,
        showDrawnCards,
        [],
        spectatorMetadata,
        [],
      );

      const possibilities = getDeckPossibilities(
        hypothetical.ongoing.deck,
        getVisibleMetadata({
          metadata: spectatorMetadata,
          replay: { hypothetical } as State["replay"],
          visibleState: hypothetical.ongoing,
        }),
      );

      expect(
        possibilities.some(
          ([suitIndex, rank]) => suitIndex === 0 && rank === 5,
        ),
      ).toBe(possible);
    },
  );
});
