import type { PromptModal } from "@hanabi-live/client-core/modalSlice.ts";
import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";
import type { Action } from "./types/actions.ts";

vi.mock("./oldUi/UiGlobals.ts", () => ({
  globals: {},
}));
const showPrompt = vi.hoisted(() =>
  vi.fn<(prompt: PromptModal, onSubmit: (answer: string) => void) => void>(),
);
vi.mock("@hanabi-live/client-core/modals.ts", () => ({ showPrompt }));
// The leader's steps through a hypothetical send the place that they show to the server.
const send = vi.hoisted(() => vi.fn());
// The moves name no table here.
vi.mock("@hanabi-live/client-core/joinedTable.ts", () => ({
  getJoinedTableId: () => undefined,
  getTableId: () => undefined,
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send,
    },
  },
}));
vi.mock("./oldUi/arrows.ts", () => ({}));
vi.mock("./oldUi/getCardOrStackBase.ts", () => ({}));
vi.mock("./oldUi/konvaHelpers.ts", () => ({}));
vi.mock("@hanabi-live/client-core/utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("./reducers/initialStates/initialState.ts");
const replay = await import("./replay.ts");
const { globals } = await import("./oldUi/UiGlobals.ts");
const { store: appStore } = await import("@hanabi-live/client-core/store.ts");
const { gameStarted, gameUpdated } = await import("./gameSlice.ts");
const { newUiShownChanged } = await import("./newUi/newUiSlice.ts");
const { getLogStates, getLogSegments } = await import("./newUi/PlayerLog.tsx");
const { movesInHypothetical, showsNewestHypotheticalMove } =
  await import("./controlsHypothetical.ts");
const { confirmHypotheticalShow, resetHypotheticalShows } =
  await import("./hypothetical.ts");

/** Starts a game with this state in the store, and reads and changes it like a store of its own. */
function startGame(state: State) {
  appStore.dispatch(gameStarted(state));
  return {
    getState: (): State => appStore.getState().game.current!,
    dispatch: (action: Action) => appStore.dispatch(gameUpdated(action)),
  };
}

function setup(amLeader: boolean) {
  const metadata = getDefaultMetadata(2);
  const initial = initialState(metadata);
  const sharedSegment = 1;
  const ongoingGame = {
    ...initial.ongoingGame,
    turn: {
      ...initial.ongoingGame.turn,
      segment: sharedSegment,
    },
  };
  const store = startGame({
    ...initial,
    visibleState: initial.ongoingGame,
    playing: false,
    finished: true,
    ongoingGame,
    replay: {
      ...initial.replay,
      segment: sharedSegment,
      states: [initial.ongoingGame, ongoingGame],
      shared: {
        segment: sharedSegment,
        useSharedSegments: true,
        leader: amLeader ? metadata.ourUsername : "leader",
        amLeader,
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
  // The classic screen leaves the hypothetical on a step through the turns.
  appStore.dispatch(newUiShownChanged(false));
  Object.defineProperty(globals, "state", {
    configurable: true,
    get: () => store.getState(),
  });
  store.dispatch({
    type: "hypotheticalStart",
    shared: true,
    showDrawnCards: false,
    actions: [],
  });
  return store;
}

/** The leader gives clues in the hypothetical, which each make a new state. */
function makeMoves(store: ReturnType<typeof setup>, moves: number) {
  for (let i = 0; i < moves; i++) {
    store.dispatch({
      type: "hypotheticalActions",
      shared: true,
      actions: [
        {
          type: "clue",
          clue: {
            type: "rank",
            rank: 1,
          },
          playerIndex: 0,
          receiverIndex: 1,
          orders: [],
        },
      ],
    });
  }
}

describe("replay navigation during a shared hypothetical", () => {
  test("a spectator leaves the hypothetical by pausing the shared turns", () => {
    const store = setup(false);

    replay.back();

    const state = store.getState().replay;
    expect(state.shared?.useSharedSegments).toBe(false);
    expect(state.hypothetical).toBeUndefined();
    expect(state.shared?.hypothetical).not.toBeUndefined();
    expect(state.segment).toBe(0);
  });

  test("the leader stays in the hypothetical", () => {
    const store = setup(true);

    replay.back();

    const state = store.getState().replay;
    expect(state.shared?.useSharedSegments).toBe(true);
    expect(state.hypothetical).not.toBeUndefined();
    expect(state.segment).toBe(1);
  });
});

/** The leader's hypothetical in the New UI, after the leader made three moves. */
function setupNewUi(amLeader = false) {
  const store = setup(amLeader);
  appStore.dispatch(newUiShownChanged(true));
  makeMoves(store, 3);
  return store;
}

/**
 * The state of the leader's hypothetical that the screen shows, as an index of its states, or -1
 * for a state of the game.
 */
function shownMove(store: ReturnType<typeof setup>) {
  const { visibleState, replay: replayState } = store.getState();
  return replayState.shared!.hypothetical!.states.indexOf(visibleState!);
}

// The hypothetical starts on segment 1, so its timeline is segment 0 of the game, and then the
// hypothetical's four states.

describe("a spectator's steps through a shared hypothetical in the New UI", () => {
  test("a step back shows the move before, and stops following the leader", () => {
    const store = setupNewUi();
    expect(store.getState().replay.shared?.hypothetical?.states).toHaveLength(
      4,
    );

    replay.back();

    const state = store.getState().replay;
    expect(state.shared?.useSharedSegments).toBe(false);
    expect(state.shared?.ownHypotheticalPosition).toBe(3);
    expect(state.hypothetical?.states).toHaveLength(3);
    expect(shownMove(store)).toBe(2);
    expect(state.segment).toBe(1);

    replay.forwardFull();
    expect(shownMove(store)).toBe(3);
  });

  test("a step back past the start shows the game, and stays in the hypothetical", () => {
    const store = setupNewUi();

    replay.backFull();

    const { visibleState, replay: state } = store.getState();
    expect(state.shared?.ownHypotheticalPosition).toBe(0);
    expect(state.hypothetical).not.toBeUndefined();
    expect(visibleState).toBe(state.states[0]);

    replay.forward();
    expect(shownMove(store)).toBe(0);
  });

  test("the leader's new moves do not move the spectator", () => {
    const store = setupNewUi();
    replay.back();

    makeMoves(store, 1);

    expect(shownMove(store)).toBe(2);
    replay.forwardFull();
    expect(shownMove(store)).toBe(4);
  });

  test("the leader's undo moves a spectator who is past it", () => {
    const store = setupNewUi();
    replay.back();
    store.dispatch({
      type: "hypotheticalBack",
      shared: true,
    });
    store.dispatch({
      type: "hypotheticalBack",
      shared: true,
    });

    expect(store.getState().replay.shared?.ownHypotheticalPosition).toBe(2);
    expect(shownMove(store)).toBe(1);
  });

  test("following the leader again shows what they show", () => {
    const store = setupNewUi();
    replay.backFull();

    replay.toggleSharedSegments();

    const state = store.getState().replay;
    expect(state.shared?.useSharedSegments).toBe(true);
    expect(state.shared?.ownHypotheticalPosition).toBeUndefined();
    expect(shownMove(store)).toBe(3);
  });

  test("a follower sees the place that the leader shows", () => {
    const store = setupNewUi();

    store.dispatch({
      type: "hypotheticalShow",
      position: 2,
    });

    expect(shownMove(store)).toBe(1);
  });

  test("a turn of the game leaves the hypothetical, even the turn that it starts on", () => {
    const store = setupNewUi();
    replay.back();

    replay.goToSegment(1, true);

    const state = store.getState().replay;
    expect(state.hypothetical).toBeUndefined();
    expect(state.segment).toBe(1);
  });

  test("the end of the hypothetical shows the game's turns", () => {
    const store = setupNewUi();
    replay.back();

    store.dispatch({
      type: "hypotheticalEnd",
      shared: true,
    });

    const state = store.getState().replay;
    expect(state.shared?.ownHypotheticalPosition).toBeUndefined();
    expect(state.hypothetical).toBeUndefined();
  });

  test("a line of the hypothetical's log shows its move", () => {
    const store = setupNewUi();
    const state = store.getState();
    const { log } = state.visibleState!;
    const segments = getLogSegments(log, getLogStates(state), state.metadata);

    // Each clue is a segment after the start.
    const secondClue = log.at(-2)!;
    expect(segments.get(secondClue)).toBe(3);

    replay.goToTurn(3);
    expect(shownMove(store)).toBe(2);
  });

  test("a line of the game before the hypothetical shows that turn in it", () => {
    const store = setupNewUi();

    replay.goToTurn(0);

    const { visibleState, replay: state } = store.getState();
    expect(state.hypothetical).not.toBeUndefined();
    expect(visibleState).toBe(state.states[0]);
  });
});

describe("the leader's steps through a shared hypothetical in the New UI", () => {
  test("show earlier places to everyone, where the leader cannot undo moves", () => {
    const store = setupNewUi(true);

    replay.back();

    let state = store.getState();
    expect(state.replay.shared?.hypotheticalPosition).toBe(3);
    expect(shownMove(store)).toBe(2);
    expect(movesInHypothetical(state)).toBe(true);
    expect(showsNewestHypotheticalMove(state)).toBe(false);
    expect(send).toHaveBeenLastCalledWith("replayAction", {
      tableId: undefined,
      action: {
        type: "hypothetical",
        control: {
          type: "show",
          position: 3,
        },
      },
    });

    // Before the hypothetical started, the leader cannot make moves.
    replay.backFull();
    state = store.getState();
    expect(state.replay.hypothetical).not.toBeUndefined();
    expect(state.visibleState).toBe(state.replay.states[0]);
    expect(movesInHypothetical(state)).toBe(false);

    replay.forwardFull();
    state = store.getState();
    expect(state.replay.shared?.hypotheticalPosition).toBeUndefined();
    expect(showsNewestHypotheticalMove(state)).toBe(true);
  });

  test("a new move shows the newest move again", () => {
    const store = setupNewUi(true);
    replay.back();

    makeMoves(store, 1);

    expect(
      store.getState().replay.shared?.hypotheticalPosition,
    ).toBeUndefined();
    expect(shownMove(store)).toBe(4);
  });

  test("a line of the log shows its move", () => {
    const store = setupNewUi(true);

    replay.goToTurn(2);

    expect(store.getState().replay.shared?.hypotheticalPosition).toBe(2);
    expect(shownMove(store)).toBe(1);
  });

  test("the turn prompt shows a place on the timeline", () => {
    const store = setupNewUi(true);

    replay.promptTurn();

    const [prompt, onSubmit] = showPrompt.mock.lastCall!;
    expect(prompt).toMatchObject({
      value: "5",
      max: "5",
    });

    onSubmit("3");

    expect(store.getState().replay.shared?.hypotheticalPosition).toBe(2);
    expect(shownMove(store)).toBe(1);
  });
});

describe("a new leader of a shared hypothetical", () => {
  test("shows its newest move, where they can make moves", () => {
    const store = setupNewUi();
    // The follower looks at an earlier move on their own.
    replay.back();
    expect(store.getState().replay.shared?.ownHypotheticalPosition).toBe(3);

    store.dispatch({
      type: "replayLeader",
      username: store.getState().metadata.ourUsername,
    });

    const state = store.getState();
    expect(state.replay.shared?.useSharedSegments).toBe(true);
    expect(state.replay.shared?.ownHypotheticalPosition).toBeUndefined();
    expect(state.replay.shared?.hypotheticalPosition).toBeUndefined();
    expect(movesInHypothetical(state)).toBe(true);
  });

  test("shows the newest move to the followers", () => {
    const store = setupNewUi(true);
    // The old leader shows an earlier move.
    replay.back();

    store.dispatch({
      type: "replayLeader",
      username: "leader",
    });

    expect(
      store.getState().replay.shared?.hypotheticalPosition,
    ).toBeUndefined();
    expect(shownMove(store)).toBe(3);
  });
});

describe("the server's echo of the leader's steps", () => {
  test("puts the leader where the followers are after a move that was in flight", () => {
    const leader = setupNewUi(true);
    resetHypotheticalShows();
    // The leader steps back before the server sends back the move that they made.
    replay.back();
    // It shows the place before the newest move (see the tests above).
    const sent = 3;
    makeMoves(leader, 1);

    // The server applied the move, and then the step, as the followers do.
    expect(confirmHypotheticalShow()).toBe(true);
    leader.dispatch({
      type: "hypotheticalShow",
      position: sent,
    });
    expect(leader.getState().replay.shared?.hypotheticalPosition).toBe(sent);
  });

  test("shows only the last of several steps", () => {
    setupNewUi(true);
    resetHypotheticalShows();
    replay.back();
    replay.back();

    expect(confirmHypotheticalShow()).toBe(false);
    expect(confirmHypotheticalShow()).toBe(true);
  });
});
