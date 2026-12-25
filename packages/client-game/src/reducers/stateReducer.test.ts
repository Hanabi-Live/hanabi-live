import { userIdSchema } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import { getDefaultMetadata } from "@hanabi-live/game";
import { draw } from "@hanabi-live/game/testing";
import { describe, expect, test } from "vitest";
import { getCardsGottenByNotes } from "../efficiency.ts";
import type { Action } from "../types/actions.ts";

const { replayEnter, init } = await import("../test/testActions.ts");
const { initialState } = await import("./initialStates/initialState.ts");
const { stateReducer } = await import("./stateReducer.ts");

const numPlayers = 3;

/** A "gameStateLoaded" action with nothing in it but `parts`. */
function gameStateLoaded(
  parts: Partial<Extract<Action, { type: "gameStateLoaded" }>>,
): Action {
  return {
    type: "gameStateLoaded",
    sharedReplay: undefined,
    actions: [],
    cardIdentities: undefined,
    notes: [],
    pause: undefined,
    spectators: [],
    hypothetical: undefined,
    ...parts,
  };
}
const defaultMetadata = getDefaultMetadata(numPlayers);

describe("stateReducer", () => {
  test("does not mutate state", () => {
    const state = initialState(defaultMetadata);
    const unchangedState = initialState(defaultMetadata);
    const newState = stateReducer(state, draw(0, 0));
    expect(newState).not.toEqual(state);
    expect(newState).not.toStrictEqual(state);
    expect(state).toStrictEqual(unchangedState);
  });
  test("has an undefined visibleState until the game's state is loaded", () => {
    let state = initialState(defaultMetadata);
    expect(state.visibleState).toBeUndefined();

    state = stateReducer(state, draw(0, 0));
    expect(state.visibleState).toBeUndefined();

    state = stateReducer(state, replayEnter());
    expect(state.visibleState).toBeUndefined();

    state = stateReducer(state, gameStateLoaded({}));
    expect(state.visibleState).not.toBeUndefined();
  });
  test("loading the game's state keeps each of its steps", () => {
    const joined = stateReducer(initialState(defaultMetadata), init());
    const state = stateReducer(
      joined,
      gameStateLoaded({
        sharedReplay: {
          turn: 0,
          efficiencyModifier: 3,
          restartDecliners: [],
          leader: "alice",
        },
        actions: [draw(0, 0, 0, 1), draw(1, 1, 0, 2)],
        notes: [
          {
            username: "bob",
            notes: ["a note"],
            spectator: true,
          },
        ],
      }),
    );
    // The notes load after the shared replay's efficiency modifier, which they keep.
    expect(state.notes.efficiencyModifier).toBe(3);
    expect(state.notes.allNotes[0]?.[0]?.text).toBe("a note");
    expect(state.ongoingGame.deck).toHaveLength(2);
    expect(state.replay.shared?.leader).toBe("alice");
  });
  test("loading the game's state again replaces the leader's hypothetical", () => {
    const sharedReplay = {
      turn: 0,
      efficiencyModifier: 0,
      restartDecliners: [],
      leader: "alice",
    };
    const hypothetical = {
      shared: true,
      showDrawnCards: false,
      actions: [],
      position: undefined,
    };
    const joined = stateReducer(initialState(defaultMetadata), init());
    const loaded = stateReducer(
      joined,
      gameStateLoaded({
        sharedReplay,
        hypothetical,
      }),
    );
    expect(loaded.replay.shared?.hypothetical).toBeDefined();

    // The leader still plays through the hypothetical after we reconnect.
    const reloaded = stateReducer(
      loaded,
      gameStateLoaded({
        sharedReplay,
        hypothetical,
      }),
    );
    expect(reloaded.replay.shared?.hypothetical).toBeDefined();

    // The leader ended the hypothetical while we were away.
    const ended = stateReducer(loaded, gameStateLoaded({ sharedReplay }));
    expect(ended.replay.shared?.hypothetical).toBeUndefined();
    expect(ended.replay.hypothetical).toBeUndefined();
  });
  test("a spectator's own notes count toward efficiency when the game loads", () => {
    const metadata = {
      ...defaultMetadata,
      ourUsername: "spectator",
      ourPlayerIndex: undefined,
    };
    const spectating = stateReducer(initialState(metadata), {
      type: "init",
      startedAt: new Date(0).toString(),
      finishedAt: undefined,
      mode: {
        type: "spectating",
      },
    });
    const state = stateReducer(
      spectating,
      gameStateLoaded({
        actions: [draw(0, 0, 0, 1), draw(1, 1, 0, 2)],
        notes: [
          {
            username: "spectator",
            notes: ["f", "f"],
            spectator: true,
          },
        ],
      }),
    );
    expect(getCardsGottenByNotes(state)).toBe(2);
  });
  test("joining a shared replay applies its efficiency modifier", () => {
    const joined = stateReducer(initialState(defaultMetadata), init());
    const state = stateReducer(joined, {
      type: "sharedReplayState",
      turn: 0,
      efficiencyModifier: 3,
      restartDecliners: [],
      leader: "alice",
    });
    expect(state.notes.efficiencyModifier).toBe(3);
  });
  test("a pause message replaces the pause state", () => {
    const queued = stateReducer(initialState(defaultMetadata), {
      type: "pause",
      pausingPlayerIndex: undefined,
      queued: true,
    });
    expect(queued.pause.queued).toBe(true);
    const paused = stateReducer(queued, {
      type: "pause",
      pausingPlayerIndex: 1,
      queued: true,
    });
    expect(paused.pause).toMatchObject({
      pausingPlayerIndex: 1,
      queued: true,
    });
  });
  test("a game that ends while it is paused is no longer paused", () => {
    const started = initialState(defaultMetadata);
    const paused = stateReducer(
      {
        ...started,
        // A spectator, whose game is not computed again from the actions.
        playing: false,
        ongoingGame: {
          ...started.ongoingGame,
          turn: {
            ...started.ongoingGame.turn,
            segment: 1,
          },
        },
      },
      {
        type: "pause",
        pausingPlayerIndex: 1,
        queued: true,
      },
    );
    const finished = stateReducer(paused, {
      type: "gameFinished",
      actions: [],
      finishedAt: new Date(0).toString(),
      leader: "alice",
      seed: undefined,
      view: init().mode as Extract<Action, { type: "gameFinished" }>["view"],
      sharedReplay: {
        turn: 0,
        efficiencyModifier: 0,
        restartDecliners: [],
        owner: {
          userId: userIdSchema.parse(1),
          username: "alice",
        },
      },
    });
    expect(finished.finished).toBe(true);
    expect(finished.pause).toEqual({
      pausingPlayerIndex: undefined,
      queued: false,
    });
  });
  test("a game that ends shows its last turn", () => {
    const started = initialState(defaultMetadata);
    const finished = stateReducer(
      {
        ...started,
        // A spectator, whose game is not computed again from the actions.
        playing: false,
        ongoingGame: {
          ...started.ongoingGame,
          turn: {
            ...started.ongoingGame.turn,
            segment: 3,
          },
        },
      },
      {
        type: "gameFinished",
        actions: [],
        finishedAt: new Date(0).toString(),
        leader: "alice",
        seed: undefined,
        view: init().mode as Extract<Action, { type: "gameFinished" }>["view"],
        sharedReplay: {
          turn: 3,
          efficiencyModifier: 0,
          restartDecliners: [],
          owner: {
            userId: userIdSchema.parse(1),
            username: "alice",
          },
        },
      },
    );
    expect(finished.replay.segment).toBe(3);
    expect(finished.replay.shared?.segment).toBe(3);
  });
  test("a game that ends clears our own notes", () => {
    const started = initialState(defaultMetadata);
    const noted = stateReducer(
      {
        ...started,
        // A spectator, whose game is not computed again from the actions.
        playing: false,
        ongoingGame: {
          ...started.ongoingGame,
          turn: {
            ...started.ongoingGame.turn,
            segment: 1,
          },
        },
      },
      {
        type: "editNote",
        order: 0 as CardOrder,
        text: "r1",
      },
    );
    expect(noted.notes.ourNotes[0]?.possibilities).toEqual([[0, 1]]);
    const finished = stateReducer(noted, {
      type: "gameFinished",
      actions: [],
      finishedAt: new Date(0).toString(),
      leader: "alice",
      seed: undefined,
      view: init().mode as Extract<Action, { type: "gameFinished" }>["view"],
      sharedReplay: {
        turn: 1,
        efficiencyModifier: 0,
        restartDecliners: [],
        owner: {
          userId: userIdSchema.parse(1),
          username: "alice",
        },
      },
    });
    expect(finished.notes.ourNotes).toEqual(started.notes.ourNotes);
    // The tooltips still show everyone's notes.
    expect(finished.notes.allNotes[0]).toHaveLength(1);
  });
  test("choosing a seat in a replay computes its steps again from that seat", () => {
    const joined = stateReducer(initialState(defaultMetadata), init());
    const loaded = stateReducer(
      joined,
      gameStateLoaded({ actions: [draw(0, 0, 0, 1), draw(1, 1, 0, 2)] }),
    );
    const state = stateReducer(loaded, {
      type: "seatChosen",
      playerIndex: 2,
    });
    expect(state.metadata.ourPlayerIndex).toBe(2);
    expect(state.replay.actions).toEqual(loaded.replay.actions);
    expect(state.replay.states).toHaveLength(loaded.replay.states.length);
    expect(state.replay.states[0]).not.toBe(loaded.replay.states[0]);
  });
  test("a replay can be viewed from no seat", () => {
    const joined = stateReducer(initialState(defaultMetadata), init());
    const state = stateReducer(joined, {
      type: "seatChosen",
      playerIndex: undefined,
    });
    expect(state.metadata.ourPlayerIndex).toBeUndefined();
  });
  test("choosing a seat does nothing in a game in progress", () => {
    const state = initialState(defaultMetadata);
    expect(
      stateReducer(state, {
        type: "seatChosen",
        playerIndex: 2,
      }),
    ).toBe(state);
  });
});
