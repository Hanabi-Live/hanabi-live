// In-game sounds.

import { MAX_VOLUME } from "@hanabi-live/data";
import { SoundType } from "./SoundType.ts";
import { store } from "./store.ts";

const SOUNDS_PATH = "/public/sounds";

/**
 * A sound that starts later than this after the request stops at once. A hidden tab can hold its
 * sounds for a long time, and then start all of them when it shows again.
 */
export const MAX_SOUND_DELAY_MILLISECONDS = 1000;

/** An audio element that loads a sound. */
function newSound(soundType: SoundType): HTMLAudioElement {
  return new Audio(`${SOUNDS_PATH}/${soundType}.mp3`);
}

const PRELOAD_SOUND_TYPES = [
  SoundType.Tone,
  SoundType.Blind1,
  // (Do not preload the rest of the blind-play sounds, since they will only occur very rarely.)
  SoundType.Fail1,
  SoundType.Other,
  SoundType.Us,
  // (Do not preload shared replay sound effects or pause sound effects, as they are used more
  // rarely.)
] as const;

let soundEffect: HTMLAudioElement | undefined;
let soundEffectStarted = false;
let preloaded = false;

/**
 * Downloads the common sounds, unless the volume is 0. The page calls it once the server sends the
 * settings, so that the sounds do not slow down the first load of the page.
 */
export function preload(volume: number): void {
  if (preloaded || volume === 0) {
    return;
  }
  preloaded = true;
  for (const soundType of PRELOAD_SOUND_TYPES) {
    const audio = newSound(soundType);
    audio.load();
  }
  allowSoundsWhileHidden();
}

/**
 * Plays a muted sound, so that the next sounds play while the tab is hidden, such as when someone
 * joins our table. Chrome holds the sounds of a hidden tab until it shows again, unless the page
 * has played a sound before. (To load a sound is not enough.) The browser can refuse to play until
 * the user interacts with the page, so this tries again on each click and key until it plays.
 */
function allowSoundsWhileHidden() {
  const sound = newSound(SoundType.Tone);
  sound.muted = true;
  sound.play().catch(() => {
    const controller = new AbortController();
    for (const type of ["click", "keydown"]) {
      document.addEventListener(
        type,
        () => {
          controller.abort();
          allowSoundsWhileHidden();
        },
        {
          capture: true,
          signal: controller.signal,
        },
      );
    }
  });
}

/**
 * Plays a sound. `mute` stops the sound that plays already. A sound that has not started yet always
 * stops, so that only the newest of the sounds that wait plays. `volume` is from 0 to `MAX_VOLUME`,
 * and defaults to the volume of the settings.
 */
export function play(
  file: SoundType,
  mute = false,
  volume = store.getState().session.settings.volume,
): void {
  if (soundEffect !== undefined) {
    if (!soundEffectStarted) {
      soundEffect.pause();
    } else if (mute) {
      soundEffect.muted = true;
    }
  }

  const sound = newSound(file);
  soundEffect = sound;
  soundEffectStarted = false;
  const requestTime = Date.now();

  // HTML5 audio volume is a range from 0.0 to 1.0, but volume is stored in the settings as an
  // integer from 0 to MAX_VOLUME.
  sound.volume = volume / MAX_VOLUME;

  sound
    .play()
    .then(() => {
      if (sound === soundEffect) {
        soundEffectStarted = true;
      }
      if (Date.now() - requestTime > MAX_SOUND_DELAY_MILLISECONDS) {
        sound.pause();
      }
    })
    .catch(() => {
      // Do nothing if audio playback fails. The user most likely has not interacted with the page
      // yet, or a newer sound stopped this one before it started:
      // https://stackoverflow.com/questions/52807874/how-to-make-audio-play-on-body-onload
    });
}
