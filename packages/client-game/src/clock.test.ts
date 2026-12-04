import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ClockChange } from "./clock.ts";

const storeState = {
  game: {
    current: {
      pause: {
        pausingPlayerIndex: undefined as number | undefined,
      },
      metadata: {
        options: {
          timeControl: undefined as
            { baseSeconds: number; perTurnSeconds: number } | undefined,
        },
      },
    },
  },
  session: {
    settings: {
      soundTimer: true,
    },
    errorOccurred: false,
  },
};
vi.mock("@hanabi-live/client-core/store.ts", () => ({
  addSlice: vi.fn(),
  store: {
    getState: () => storeState,
  },
}));
vi.mock("@hanabi-live/client-core/sounds.ts", () => ({ play: vi.fn() }));
const clock = await import("./clock.ts");
const sounds = await import("@hanabi-live/client-core/sounds.ts");

beforeEach(() => {
  vi.useFakeTimers();
  storeState.game.current.pause.pausingPlayerIndex = undefined;
  storeState.game.current.metadata.options.timeControl = undefined;
  vi.mocked(sounds.play).mockClear();
});
afterEach(() => {
  clock.reset();
  vi.useRealTimers();
});

test("an untimed game's active clock counts up and tells the listeners", () => {
  const listener = vi.fn<(change: ClockChange) => void>();
  const unsubscribe = clock.subscribe(listener);
  clock.update({
    playerTimesMs: [5000, 0],
    currentPlayerIndex: 0,
    turnElapsedMs: 0,
    turnTimesMs: [],
  });
  expect(listener).toHaveBeenLastCalledWith({ type: "update" });

  vi.advanceTimersByTime(1000);
  expect(clock.getPlayerTimes()).toEqual([6000, 0]);
  expect(clock.getTurnTime()).toBe(1000);
  expect(listener).toHaveBeenLastCalledWith({
    type: "tick",
    warning: false,
  });
  unsubscribe();
});

test("finishing a game stops the clocks", () => {
  clock.update({
    playerTimesMs: [5000, 0],
    currentPlayerIndex: 0,
    turnElapsedMs: 0,
    turnTimesMs: [],
  });
  clock.finish();
  vi.advanceTimersByTime(3000);
  expect(clock.getActivePlayerIndex()).toBeUndefined();
  expect(clock.getPlayerTimes()).toEqual([5000, 0]);
});

test("the clocks do not count while the game is paused", () => {
  storeState.game.current.pause.pausingPlayerIndex = 1;
  clock.update({
    playerTimesMs: [5000, 0],
    currentPlayerIndex: 0,
    turnElapsedMs: 0,
    turnTimesMs: [],
  });
  vi.advanceTimersByTime(3000);
  // The clocks show, such as after a reload during a pause, but they do not count.
  expect(clock.getPlayerTimes()).toEqual([5000, 0]);
});

test.each([
  [5, false],
  [6, true],
])(
  "with %i seconds per turn, the low-time warning sounding is %s",
  (perTurnSeconds, warns) => {
    storeState.game.current.metadata.options.timeControl = {
      baseSeconds: 60,
      perTurnSeconds,
    };
    clock.update({
      playerTimesMs: [5000, 0],
      currentPlayerIndex: 0,
      turnElapsedMs: 0,
      turnTimesMs: [],
    });
    vi.advanceTimersByTime(1000);
    expect(sounds.play).toHaveBeenCalledTimes(warns ? 1 : 0);
  },
);
