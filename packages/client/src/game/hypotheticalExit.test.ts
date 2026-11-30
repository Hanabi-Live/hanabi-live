import type { CardOrder } from "@hanabi-live/game";
import {
  draw,
  gameReducer,
  getDefaultMetadata,
  getInitialGameState,
} from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";
import type { Action } from "./types/actions.ts";

const send = vi.fn();
vi.mock("../Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
    joinedTableId: 42,
  },
}));
const { initialState } =
  await import("./reducers/initialStates/initialState.ts");
const {
  startHypothetical,
  shareOwnHypothetical,
  endHypothetical,
  finishHypothetical,
  sendHypotheticalAction,
  morphCard,
} = await import("./hypothetical.ts");
const { store: appStore } = await import("../store.ts");
const { gameStarted, gameUpdated } = await import("./gameSlice.ts");

/** Starts a game with this state in the store, and reads and changes it like a store of its own. */
function startGame(state: State) {
  appStore.dispatch(gameStarted(state));
  return {
    getState: (): State => appStore.getState().game.current!,
    dispatch: (action: Action) => appStore.dispatch(gameUpdated(action)),
  };
}

/** Starts a finished game's replay, shared with these options or else on our own. */
function startReplay(
  shared: { amLeader: boolean; useSharedSegments: boolean } | undefined,
) {
  const metadata = getDefaultMetadata(2);
  const initial = initialState(metadata);
  const store = startGame({
    ...initial,
    visibleState: initial.ongoingGame,
    playing: false,
    finished: true,
    replay: {
      ...initial.replay,
      segment: 0,
      states: [initial.ongoingGame],
      shared:
        shared === undefined
          ? undefined
          : {
              segment: 0,
              useSharedSegments: shared.useSharedSegments,
              leader: shared.amLeader ? metadata.ourUsername : "leader",
              amLeader: shared.amLeader,
              replayStartedAt: "2026-01-01T00:00:00.000Z",
              spoilerFree: false,
              canPlayAgain: false,
              restartDeclined: [],
              hypothetical: undefined,
              hypotheticalPosition: undefined,
              ownHypotheticalPosition: undefined,
            },
    },
  });
  send.mockClear();
  return store;
}

function setup(shared: boolean) {
  const store = startReplay(
    shared
      ? {
          amLeader: true,
          useSharedSegments: true,
        }
      : undefined,
  );
  store.dispatch({
    type: "hypotheticalStart",
    shared,
    showDrawnCards: false,
    actions: [],
  });
  return { store };
}

describe("hypothetical exit", () => {
  test("waits for the shared replay's end event before clearing pending actions", () => {
    const { store } = setup(true);

    endHypothetical();

    expect(send).toHaveBeenCalledWith("replayAction", {
      tableId: 42,
      action: {
        type: "hypothetical",
        control: {
          type: "end",
        },
      },
    });
    expect(store.getState().replay.hypothetical).not.toBeUndefined();

    // An earlier action can arrive after Exit was clicked but before the hypothetical ends.
    store.dispatch({
      type: "hypotheticalActions",
      shared: true,
      actions: [
        {
          type: "morph",
          order: 0 as CardOrder,
          identity: {
            suitIndex: 0,
            rank: 1,
          },
        },
      ],
    });
    expect(store.getState().replay.hypothetical?.morphedIdentities[0]).toEqual({
      suitIndex: 0,
      rank: 1,
    });

    finishHypothetical();
    expect(store.getState().replay.hypothetical).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("ends a solo hypothetical locally without sending to the server", () => {
    const { store } = setup(false);

    endHypothetical();

    expect(store.getState().replay.hypothetical).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  test("ignores a duplicate end event after the hypothetical has ended", () => {
    const { store } = setup(true);
    finishHypothetical();
    finishHypothetical();
    expect(store.getState().replay.hypothetical).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("hypothetical start", () => {
  test("starts our own hypothetical when we do not lead or follow", () => {
    const store = startReplay({
      amLeader: false,
      useSharedSegments: false,
    });

    startHypothetical();

    const { replay } = store.getState();
    expect(replay.ownHypothetical).not.toBeUndefined();
    expect(replay.hypothetical).toBe(replay.ownHypothetical);
    expect(send).not.toHaveBeenCalled();
  });

  test("stops following the leader and starts our own hypothetical", () => {
    const store = startReplay({
      amLeader: false,
      useSharedSegments: true,
    });

    startHypothetical();

    const { replay } = store.getState();
    expect(replay.shared?.useSharedSegments).toBe(false);
    expect(replay.ownHypothetical).not.toBeUndefined();
    expect(replay.hypothetical).toBe(replay.ownHypothetical);
    expect(send).not.toHaveBeenCalled();
  });

  test("starts the leader's own hypothetical while they do not share their turns", () => {
    const store = startReplay({
      amLeader: true,
      useSharedSegments: false,
    });

    startHypothetical();

    const { replay } = store.getState();
    expect(replay.ownHypothetical).not.toBeUndefined();
    expect(replay.hypothetical).toBe(replay.ownHypothetical);
    expect(replay.shared?.hypothetical).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });
});

/** The arguments of the request that sends a change to the shared hypothetical. */
function control(type: string, fields: object = {}): readonly unknown[] {
  return [
    "replayAction",
    {
      tableId: 42,
      action: {
        type: "hypothetical",
        control: {
          type,
          ...fields,
        },
      },
    },
  ];
}

describe("a new leader's own hypothetical", () => {
  const morph = {
    type: "morph",
    order: 0 as CardOrder,
    identity: {
      suitIndex: 0,
      rank: 1,
    },
  } as const;

  test("becomes the shared hypothetical", () => {
    const store = startReplay({
      amLeader: false,
      useSharedSegments: true,
    });
    startHypothetical();
    store.dispatch({
      type: "hypotheticalActions",
      shared: false,
      actions: [morph],
    });
    expect(store.getState().replay.ownHypotheticalLog?.actions).toEqual([
      morph,
    ]);

    store.dispatch({
      type: "replayLeader",
      username: store.getState().metadata.ourUsername,
    });
    shareOwnHypothetical();

    expect(send.mock.calls).toEqual([
      control("start"),
      control("events", { events: [morph] }),
    ]);
    const { replay } = store.getState();
    expect(replay.ownHypothetical).toBeUndefined();
    expect(replay.shared?.useSharedSegments).toBe(true);
    // The moves come back from the server, as the moves of a leader do.
    expect(replay.hypothetical).toBe(replay.shared?.hypothetical);
    expect(replay.hypothetical?.morphedIdentities).toEqual([]);
  });

  test("is left alone while another player leads", () => {
    const store = startReplay({
      amLeader: false,
      useSharedSegments: true,
    });
    startHypothetical();

    shareOwnHypothetical();

    expect(send).not.toHaveBeenCalled();
    expect(store.getState().replay.ownHypothetical).not.toBeUndefined();
  });
});

describe("the leader of a shared hypothetical", () => {
  test("can move a card right after they choose what it is", () => {
    // A game with its hands dealt, in which we do not know the cards.
    const metadata = getDefaultMetadata(2);
    let dealt = getInitialGameState(metadata);
    for (let order = 0; order < 10; order++) {
      dealt = gameReducer(
        dealt,
        draw(order < 5 ? 0 : 1, order),
        "hypothetical",
        metadata,
      );
    }
    const store = startReplay({
      amLeader: true,
      useSharedSegments: true,
    });
    appStore.dispatch(
      gameStarted({
        ...store.getState(),
        ongoingGame: dealt,
        visibleState: dealt,
        replay: {
          ...store.getState().replay,
          states: [dealt],
        },
      }),
    );
    store.dispatch({
      type: "hypotheticalStart",
      shared: true,
      showDrawnCards: false,
      actions: [],
    });
    send.mockClear();

    // The morph changes the hypothetical only when the server sends it back.
    const order = 0 as CardOrder;
    morphCard(order, {
      suitIndex: 0,
      rank: 1,
    });
    expect(store.getState().replay.hypothetical?.morphedIdentities).toEqual([]);

    expect(
      sendHypotheticalAction({
        type: "play",
        order,
      }),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
