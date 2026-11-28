import { getDefaultMetadata } from "@hanabi-live/game";
import { describe, expect, test, vi } from "vitest";
import type { State } from "../types/State.ts";
import type { Action } from "../types/actions.ts";

vi.mock("./UiGlobals.ts", () => ({
  globals: {},
}));
vi.mock("../../modals.ts", () => ({}));
vi.mock("./arrows.ts", () => ({}));
vi.mock("./getCardOrStackBase.ts", () => ({}));
vi.mock("./konvaHelpers.ts", () => ({}));
vi.mock("../../utils.ts", () => ({
  getHtmlElement: vi.fn(),
  getHtmlInputElement: vi.fn(),
}));
const { initialState } =
  await import("../reducers/initialStates/initialState.ts");
const replay = await import("./replay.ts");
const { globals } = await import("./UiGlobals.ts");
const { store: appStore } = await import("../../store.ts");
const { gameStarted, gameUpdated } = await import("../gameSlice.ts");
const { newUiShownChanged } = await import("../newUi/newUiSlice.ts");
const { getLogStates, getLogSegments } = await import("../newUi/PlayerLog.tsx");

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
        hypotheticalIndex: undefined,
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

/** A spectator who follows the leader in the New UI, after the leader made three moves. */
function setupNewUi() {
  const store = setup(false);
  appStore.dispatch(newUiShownChanged(true));
  makeMoves(store, 3);
  return store;
}

/** The state of the hypothetical that the screen shows, as an index of its states. */
function shownMove(store: ReturnType<typeof setup>) {
  const { visibleState, replay: replayState } = store.getState();
  return replayState.shared!.hypothetical!.states.indexOf(visibleState!);
}

describe("a spectator's steps through a shared hypothetical in the New UI", () => {
  test("a step back shows the move before, and stops following the leader", () => {
    const store = setupNewUi();
    expect(store.getState().replay.shared?.hypothetical?.states).toHaveLength(
      4,
    );

    replay.back();

    const state = store.getState().replay;
    expect(state.shared?.useSharedSegments).toBe(false);
    expect(state.shared?.hypotheticalIndex).toBe(2);
    expect(state.hypothetical?.states).toHaveLength(3);
    expect(shownMove(store)).toBe(2);
    expect(state.segment).toBe(1);

    replay.backFull();
    expect(shownMove(store)).toBe(0);

    replay.forwardFull();
    expect(shownMove(store)).toBe(3);
  });

  test("the leader's new moves do not move the spectator", () => {
    const store = setupNewUi();
    replay.backFull();

    makeMoves(store, 1);

    expect(shownMove(store)).toBe(0);
    replay.forwardFull();
    expect(shownMove(store)).toBe(4);
  });

  test("the leader's step back moves a spectator who is past it", () => {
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

    expect(store.getState().replay.shared?.hypotheticalIndex).toBe(1);
    expect(shownMove(store)).toBe(1);
  });

  test("following the leader again shows their last move", () => {
    const store = setupNewUi();
    replay.backFull();

    replay.toggleSharedSegments();

    const state = store.getState().replay;
    expect(state.shared?.useSharedSegments).toBe(true);
    expect(state.shared?.hypotheticalIndex).toBeUndefined();
    expect(shownMove(store)).toBe(3);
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
    expect(state.shared?.hypotheticalIndex).toBeUndefined();
    expect(state.hypothetical).toBeUndefined();
  });

  test("a line of the hypothetical's log shows its move", () => {
    const store = setupNewUi();
    const state = store.getState();
    const { log } = state.visibleState!;
    const segments = getLogSegments(log, getLogStates(state));

    // The hypothetical starts on segment 1, and each clue is a segment after it.
    const secondClue = log.at(-2)!;
    expect(segments.get(secondClue)).toBe(3);

    replay.goToSegmentInHypothetical(3);
    expect(shownMove(store)).toBe(2);
  });

  test("a line of the game before the hypothetical leaves it", () => {
    const store = setupNewUi();

    replay.goToSegmentInHypothetical(0);

    const state = store.getState().replay;
    expect(state.hypothetical).toBeUndefined();
    expect(state.segment).toBe(0);
  });
});

describe("a line of the log in a hypothetical that we control", () => {
  test("does nothing", () => {
    const store = setup(true);
    appStore.dispatch(newUiShownChanged(true));
    makeMoves(store, 3);

    replay.goToSegmentInHypothetical(2);

    const state = store.getState().replay;
    expect(state.hypothetical?.states).toHaveLength(4);
    expect(state.segment).toBe(1);
  });
});
