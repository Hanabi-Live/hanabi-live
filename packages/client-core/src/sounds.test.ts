// @vitest-environment jsdom

import type { Clock } from "@sinonjs/fake-timers";
import { install } from "@sinonjs/fake-timers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SoundType } from "./SoundType.ts";
import { MAX_SOUND_DELAY_MILLISECONDS, play, preload } from "./sounds.ts";

let clock: Clock;
let audios: FakeAudio[] = [];

/** Whether the browser lets the page play sounds. It can wait for a click. */
let playAllowed = true;

/** An audio element that starts to play only when the test says so, like one in a frozen tab. */
class FakeAudio {
  private start: (() => void) | undefined;
  private stopped = false;
  played = false;
  muted = false;
  paused = true;
  volume = 1;

  constructor() {
    audios.push(this);
  }

  load(): void {
    this.played = false;
  }

  async play(): Promise<void> {
    this.played = true;
    if (!playAllowed) {
      throw new DOMException("The user did not interact.", "NotAllowedError");
    }
    await new Promise<void>((resolve) => {
      this.start = resolve;
    });
    // A real audio element rejects the promise of `play` when `pause` comes first.
    if (this.stopped) {
      throw new DOMException(
        "The play() request was interrupted.",
        "AbortError",
      );
    }
    this.paused = false;
  }

  pause(): void {
    this.paused = true;
    this.stopped = true;
  }

  /** Starts the playback, and waits for the code that runs when it starts. */
  async begin(): Promise<void> {
    this.start?.();
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
  }
}

describe("sounds", () => {
  beforeEach(() => {
    clock = install({ toFake: ["Date"] });
    audios = [];
    vi.stubGlobal("Audio", FakeAudio);
  });

  afterEach(() => {
    clock.uninstall();
    vi.unstubAllGlobals();
  });

  test("plays only the last of the sounds that wait to start", async () => {
    play(SoundType.Us, false, 50);
    play(SoundType.Other, false, 50);
    play(SoundType.Tone, false, 50);

    for (const audio of audios) {
      await audio.begin(); // eslint-disable-line no-await-in-loop
    }

    expect(audios.map((audio) => audio.paused)).toStrictEqual([
      true,
      true,
      false,
    ]);
  });

  test("stops a sound that starts late", async () => {
    play(SoundType.Us, false, 50);
    clock.tick(MAX_SOUND_DELAY_MILLISECONDS + 1);

    await audios[0]?.begin();

    expect(audios[0]?.paused).toBe(true);
  });

  test("plays a sound that starts on time", async () => {
    play(SoundType.Us, false, 50);

    await audios[0]?.begin();

    expect(audios[0]?.paused).toBe(false);
  });

  test("plays a muted sound as soon as the browser allows it", async () => {
    playAllowed = false;
    preload(50);
    await Promise.resolve();
    await Promise.resolve();
    audios = [];

    playAllowed = true;
    document.dispatchEvent(new MouseEvent("click"));
    document.dispatchEvent(new MouseEvent("click"));

    expect(
      audios.map(({ played, muted }) => ({
        muted,
        played,
      })),
    ).toStrictEqual([
      {
        muted: true,
        played: true,
      },
    ]);
  });
});
