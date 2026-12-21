import type {
  CardOrder,
  GameState,
  PlayerIndex,
  Rank,
} from "@hanabi-live/game";
import {
  getDefaultMetadata,
  getInitialCardState,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { PlanHypotheticalActionContext } from "./hypotheticalPlanning.ts";
import { planHypotheticalAction } from "./hypotheticalPlanning.ts";
import type {
  ActionIncludingHypothetical,
  HypotheticalState,
} from "./hypotheticalState.ts";
import type { SharedReplayState } from "./types/SharedReplayState.ts";

// The moves name no table here.
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => undefined,
  getTableId: () => undefined,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {},
}));
const { initialState } =
  await import("./reducers/initialStates/initialState.ts");
const { sendHypotheticalAction } = await import("./hypothetical.ts");
const { store } = await import("@hanabi-live/client-core/store.ts");
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const { gameStarted, gameUpdated } = await import("./gameSlice.ts");

afterEach(() => {
  vi.restoreAllMocks();
});

/** Records the game's actions without changing the store. */
function spyOnDispatch() {
  return vi.spyOn(store, "dispatch").mockImplementation((action) => action);
}

const bottomOrder = 2 as CardOrder;

const DECK_PLAYS_RECIPE = "r-y-g-b-p_deckplays";

function makeContext(rank: Rank = 1): PlanHypotheticalActionContext {
  const defaultMetadata = getDefaultMetadata(2);
  // The variant with the rule of Bottom-Deck Blind Plays.
  const metadata = {
    ...defaultMetadata,
    options: {
      ...defaultMetadata.options,
      variantRecipe: DECK_PLAYS_RECIPE,
    },
  };
  const variant = getVariantByRecipe(DECK_PLAYS_RECIPE);
  const state = initialState(metadata);
  const deck = [0, 1].map((order) => ({
    ...getInitialCardState(order as CardOrder, variant, 2),
    location: order as PlayerIndex,
  }));
  return {
    metadata,
    // The variant with the rule of Bottom-Deck Blind Plays.
    variant: {
      ...variant,
      deckPlays: true,
    },
    gameState: {
      ...state.ongoingGame,
      turn: {
        ...state.ongoingGame.turn,
        segment: 4,
        turnNum: 6,
        currentPlayerIndex: 0,
      },
      deck,
      hands: [[0 as CardOrder], [1 as CardOrder]],
      cardsRemainingInTheDeck: 1,
    },
    cardIdentities: [
      {
        suitIndex: 0,
        rank: 1,
      },
      {
        suitIndex: 0,
        rank: 1,
      },
      {
        suitIndex: 0,
        rank,
      },
    ],
    morphedIdentities: [],
    showDrawnCards: true,
    startingPlayerIndex: 0,
    notes: state.notes.ourNotes,
    playing: false,
    // Only drawn cards have UI views. The bottom card is absent from both collections.
    cardViews: deck.map((card) => ({
      state: card,
      isStackBase: false,
      visibleSuitIndex: undefined,
      visibleRank: undefined,
    })),
  };
}

/** A hypothetical in a solo replay is our own, and we show it. */
function soloHypothetical(ongoing: GameState) {
  const hypothetical = {
    ongoing,
    morphedIdentities: [],
  } as unknown as HypotheticalState;
  return {
    ownHypothetical: hypothetical,
    ownHypotheticalLog: undefined,
    hypothetical,
  };
}

describe("hypothetical moves", () => {
  test.each([1, 2] as const)(
    "sends a bottom-deck rank %s play through the real client handoff before the card is drawn",
    (rank) => {
      const context = makeContext(rank);
      const state = initialState(context.metadata);
      store.dispatch(
        gameStarted({
          ...state,
          playing: context.playing,
          visibleState: context.gameState,
          cardIdentities: context.cardIdentities,
          replay: {
            ...state.replay,
            ...soloHypothetical(context.gameState),
          },
        }),
      );
      expect(
        store.getState().game.current?.visibleState?.deck[bottomOrder],
      ).toBeUndefined();
      const dispatch = spyOnDispatch();

      sendHypotheticalAction({
        type: "play",
        order: bottomOrder,
      });

      const actions = planHypotheticalAction(
        {
          type: "play",
          order: bottomOrder,
        },
        context,
      );
      expect(actions).not.toBeUndefined();
      expect(dispatch).toHaveBeenCalledOnce();
      expect(dispatch).toHaveBeenCalledWith(
        gameUpdated({
          type: "hypotheticalActions",
          shared: false,
          actions: actions!,
        }),
      );
    },
  );

  test("reads the visible card for a hypothetical clue", () => {
    const context = makeContext();
    const state = initialState(context.metadata);
    store.dispatch(
      gameStarted({
        ...state,
        playing: false,
        visibleState: context.gameState,
        cardIdentities: context.cardIdentities,
        notes: {
          ...state.notes,
          ourNotes: context.notes,
        },
        replay: {
          ...state.replay,
          ...soloHypothetical(context.gameState),
        },
      }),
    );
    const dispatch = spyOnDispatch();

    sendHypotheticalAction({
      type: "clue",
      receiverIndex: 1 as PlayerIndex,
      clue: {
        type: "rank",
        rank: 1,
      },
    });

    expect(dispatch).toHaveBeenCalledWith(
      gameUpdated({
        type: "hypotheticalActions",
        shared: false,
        actions: expect.arrayContaining([
          {
            type: "clue",
            clue: {
              type: "rank",
              rank: 1,
            },
            playerIndex: 0 as PlayerIndex,
            orders: [1 as CardOrder],
            receiverIndex: 1 as PlayerIndex,
            ignoreNegative: false,
          },
        ]) as unknown as readonly ActionIncludingHypothetical[],
      }),
    );
  });

  test("the leader's second move waits for the server's answer to the first", () => {
    const context = makeContext();
    const state = initialState(context.metadata);
    const hypothetical = {
      ongoing: context.gameState,
      morphedIdentities: [],
    } as unknown as HypotheticalState;
    store.dispatch(
      gameStarted({
        ...state,
        playing: false,
        visibleState: context.gameState,
        cardIdentities: context.cardIdentities,
        notes: {
          ...state.notes,
          ourNotes: context.notes,
        },
        replay: {
          ...state.replay,
          shared: {
            amLeader: true,
            useSharedSegments: true,
            hypothetical,
            hypotheticalPosition: undefined,
          } as unknown as SharedReplayState,
          hypothetical,
        },
      }),
    );
    const replies: Array<(reply: { ok: boolean }) => void> = [];
    const send = vi.fn(
      (
        _command: string,
        _data: unknown,
        onReply: (reply: { ok: boolean }) => void,
      ) => {
        replies.push(onReply);
      },
    );
    Object.assign(globals, {
      connection: {
        send,
      },
    });
    const clue = {
      type: "clue",
      receiverIndex: 1 as PlayerIndex,
      clue: {
        type: "rank",
        rank: 1,
      },
    } as const;

    // The shared hypothetical changes only when the server sends the move back. Until then, a
    // second move would start from the same state.
    expect(sendHypotheticalAction(clue)).toBe(true);
    expect(sendHypotheticalAction(clue)).toBe(false);
    expect(send).toHaveBeenCalledOnce();

    replies[0]?.({ ok: true });
    expect(sendHypotheticalAction(clue)).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    replies[1]?.({ ok: true });
  });
});
