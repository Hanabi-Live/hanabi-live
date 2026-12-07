import type { CardOrder, PlayerIndex } from "@hanabi-live/game";
import {
  gameReducer,
  getDefaultMetadata,
  getInitialGameState,
} from "@hanabi-live/game";
import { draw } from "@hanabi-live/game/testing";
import { describe, expect, test, vi } from "vitest";
import { toHypotheticalAction } from "./hypotheticalState.ts";
import { morphedOrders } from "./test/morphedOrders.ts";
import type { State } from "./types/State.ts";
import type { Action } from "./types/actions.ts";

const send = vi.fn();
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => 42,
  getTableId: () => 42,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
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
  confirmHypotheticalBack,
  sendHypotheticalBack,
  showHypotheticalPosition,
  morphCard,
} = await import("./hypothetical.ts");
const { store: appStore } = await import("@hanabi-live/client-core/store.ts");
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
    expect(morphedOrders(replay.hypothetical?.morphedIdentities)).toEqual([]);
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

/** Starts a replay of a game with its hands dealt, in which we do not know the cards. */
function startDealtReplay(
  shared: { amLeader: boolean; useSharedSegments: boolean } | undefined,
) {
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
  const store = startReplay(shared);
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
  return store;
}

/** Gives a clue to the other player of the 2-player hypothetical. */
function clueNextPlayer() {
  const { hypothetical } = appStore.getState().game.current!.replay;
  const giver = hypothetical?.ongoing.turn.currentPlayerIndex ?? 0;
  expect(
    sendHypotheticalAction({
      type: "clue",
      receiverIndex: ((giver + 1) % 2) as PlayerIndex,
      clue: {
        type: "rank",
        rank: 1,
      },
    }),
  ).toBe(true);
}

/** Applies the change to the shared hypothetical that the server sends back for a request. */
function echo(call: readonly unknown[]) {
  const { control: sent } = (
    call[1] as { action: { control: { type: string; events?: [] } } }
  ).action;
  if (sent.type === "back") {
    confirmHypotheticalBack();
  }
  appStore.dispatch(
    gameUpdated(
      sent.type === "back"
        ? {
            type: "hypotheticalBack",
            shared: true,
          }
        : {
            type: "hypotheticalActions",
            shared: true,
            actions: (sent.events ?? []).map(toHypotheticalAction),
          },
    ),
  );
}

describe("a move at an earlier place of a hypothetical", () => {
  test("replaces the later moves of our own hypothetical", () => {
    const store = startDealtReplay(undefined);
    startHypothetical();
    clueNextPlayer();
    clueNextPlayer();
    const before = store.getState().replay.ownHypothetical;
    expect(before?.states).toHaveLength(3);

    // Go back to the first clue, and give another clue from there instead.
    store.dispatch({
      type: "replayOwnHypotheticalPosition",
      position: 1,
    });
    clueNextPlayer();

    const { replay } = store.getState();
    expect(replay.ownTimelinePosition).toBeUndefined();
    expect(replay.hypothetical).toBe(replay.ownHypothetical);
    expect(replay.ownHypothetical?.states).toHaveLength(3);
    expect(replay.ownHypothetical?.states[1]).toBe(before?.states[1]);
    expect(replay.ownHypothetical?.states[2]).not.toBe(before?.states[2]);
    expect(send).not.toHaveBeenCalled();
  });

  test("replaces the later moves of the shared hypothetical", () => {
    const store = startDealtReplay({
      amLeader: true,
      useSharedSegments: true,
    });
    store.dispatch({
      type: "hypotheticalStart",
      shared: true,
      showDrawnCards: false,
      actions: [],
    });
    for (let i = 0; i < 3; i++) {
      send.mockClear();
      clueNextPlayer();
      echo(send.mock.calls[0]!);
    }
    const before = store.getState().replay.shared?.hypothetical;
    expect(before?.states).toHaveLength(4);

    // Go back to the first clue, and give another clue from there instead.
    showHypotheticalPosition(1);
    send.mockClear();
    clueNextPlayer();
    expect(send.mock.calls.map((call) => getControlType(call))).toEqual([
      "back",
      "back",
      "events",
    ]);

    // While the server sends the moves back, the place stays on the screen.
    echo(send.mock.calls[0]!);
    expect(store.getState().replay.hypothetical?.ongoing).toBe(
      before?.states[1],
    );
    echo(send.mock.calls[1]!);
    expect(store.getState().replay.hypothetical?.ongoing).toBe(
      before?.states[1],
    );
    echo(send.mock.calls[2]!);
    const { replay } = store.getState();
    expect(replay.shared?.hypotheticalPosition).toBeUndefined();
    expect(replay.hypothetical).toBe(replay.shared?.hypothetical);
    expect(replay.hypothetical?.states).toHaveLength(3);
  });

  test("does not go back twice before the server sends the moves back", () => {
    const store = startDealtReplay({
      amLeader: true,
      useSharedSegments: true,
    });
    store.dispatch({
      type: "hypotheticalStart",
      shared: true,
      showDrawnCards: false,
      actions: [],
    });
    for (let i = 0; i < 2; i++) {
      send.mockClear();
      clueNextPlayer();
      echo(send.mock.calls[0]!);
    }

    // After the first clue, the second player plays a card that the leader changes first.
    showHypotheticalPosition(1);
    send.mockClear();
    morphCard(5 as CardOrder, {
      suitIndex: 0,
      rank: 1,
    });
    expect(
      sendHypotheticalAction({
        type: "play",
        order: 5 as CardOrder,
      }),
    ).toBe(true);
    expect(send.mock.calls.map((call) => getControlType(call))).toEqual([
      "back",
      "events",
      "events",
    ]);
  });
});

describe("a shared hypothetical after a reconnection", () => {
  test("goes back for each move after the shown place, although a Back was never answered", async () => {
    const { gameCommands } = await import("./gameCommands.ts");
    const store = startDealtReplay({
      amLeader: true,
      useSharedSegments: true,
    });
    store.dispatch({
      type: "hypotheticalStart",
      shared: true,
      showDrawnCards: false,
      actions: [],
    });
    const events: object[] = [];
    for (let i = 0; i < 2; i++) {
      send.mockClear();
      clueNextPlayer();
      const call: readonly unknown[] = send.mock.calls[0]!;
      events.push(
        ...(call[1] as { action: { control: { events: object[] } } }).action
          .control.events,
      );
      echo(call);
    }

    // The connection drops before the server answers the Back. The server then sends the whole game
    // again, with the hypothetical as it is there.
    sendHypotheticalBack();
    const metadata = getDefaultMetadata(2);
    vi.stubGlobal("location", { hash: "" });
    gameCommands.get("gameState")!({
      tableId: 42,
      events: Array.from({ length: 10 }, (_value, order) =>
        draw(order < 5 ? 0 : 1, order),
      ),
      notes: [],
      spectators: [],
      phase: {
        type: "replay",
        deck: Array.from({ length: 50 }, (_value, order) => ({
          suitIndex: order % 5,
          rank: 1,
        })),
        sharedReplay: {
          turn: 0,
          efficiencyModifier: 0,
          restartDecliners: [],
          owner: {
            username: metadata.ourUsername,
          },
          hypothetical: {
            showDrawnCards: false,
            events,
            position: undefined,
          },
        },
      },
    } as never);
    expect(
      appStore.getState().game.current!.replay.hypothetical?.states,
    ).toHaveLength(3);

    showHypotheticalPosition(1);
    send.mockClear();
    clueNextPlayer();
    expect(send.mock.calls.map((call) => getControlType(call))).toEqual([
      "back",
      "events",
    ]);
  });
});

function getControlType(call: readonly unknown[]): string {
  return (call[1] as { action: { control: { type: string } } }).action.control
    .type;
}

describe("the leader of a shared hypothetical", () => {
  test("can move a card right after they choose what it is", () => {
    const store = startDealtReplay({
      amLeader: true,
      useSharedSegments: true,
    });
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
    expect(
      morphedOrders(store.getState().replay.hypothetical?.morphedIdentities),
    ).toEqual([]);

    expect(
      sendHypotheticalAction({
        type: "play",
        order,
      }),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
