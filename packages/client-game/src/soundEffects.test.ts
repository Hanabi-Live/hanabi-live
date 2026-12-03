import { SoundType } from "@hanabi-live/client-core/SoundType.ts";
import type { GameAction, GameState } from "@hanabi-live/game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { State } from "./types/State.ts";

vi.mock("@hanabi-live/client-core/sounds.ts", () => ({ play: vi.fn() }));
vi.mock("./getSoundType.ts", () => ({
  SOUND_TYPE_ACTIONS: [],
  getSoundType: () => SoundType.Us,
  getStandardSoundType: () => SoundType.Us,
}));
const sounds = await import("@hanabi-live/client-core/sounds.ts");
const { setPlayStartSound, onNewSoundEffect } =
  await import("./soundEffects.ts");

const state = {
  replay: {
    hypothetical: undefined,
    states: [],
  },
  finished: false,
  playing: true,
  metadata: {
    ourPlayerIndex: 0,
    options: {
      variantRecipe: "r-y-g-b-p",
    },
  },
} as unknown as State;

const firstTurn = {
  gameState: {
    turn: {
      turnNum: 0,
      currentPlayerIndex: 0,
    },
  } as GameState,
  actions: [] as readonly GameAction[],
};

describe("sound on the first load", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("plays when the game started just now", () => {
    setPlayStartSound(true);

    onNewSoundEffect(state, firstTurn, undefined);

    expect(sounds.play).toHaveBeenCalledWith(SoundType.Us, false);
  });

  test("does not play after a refresh on the first turn", () => {
    setPlayStartSound(false);

    onNewSoundEffect(state, firstTurn, undefined);

    expect(sounds.play).not.toHaveBeenCalled();
  });

  test("plays only once when the game is described again", () => {
    setPlayStartSound(true);

    onNewSoundEffect(state, firstTurn, undefined);
    onNewSoundEffect(state, firstTurn, undefined);

    expect(sounds.play).toHaveBeenCalledTimes(1);
  });
});

describe("sound on a new turn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("plays while we explore a hypothetical in a game in progress", () => {
    const inHypothetical = {
      ...state,
      replay: {
        ...state.replay,
        hypothetical: {},
      },
    } as unknown as State;
    const secondTurn = {
      gameState: {
        turn: {
          turnNum: 1,
          currentPlayerIndex: 1,
        },
      } as GameState,
      actions: [] as readonly GameAction[],
    };

    onNewSoundEffect(inHypothetical, secondTurn, firstTurn);

    expect(sounds.play).toHaveBeenCalledTimes(1);
  });
});
