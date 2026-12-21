// In-game sounds.

import { MAX_VOLUME } from "@hanabi-live/data";
import { SoundType } from "./SoundType.ts";
import { store } from "./store.ts";

const SOUNDS_PATH = "/public/sounds";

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
}

/**
 * Plays a sound. `mute` stops the sound that plays already. `volume` is from 0 to `MAX_VOLUME`, and
 * defaults to the volume of the settings.
 */
export function play(
  file: SoundType,
  mute = false,
  volume = store.getState().session.settings.volume,
): void {
  if (mute && soundEffect !== undefined) {
    soundEffect.muted = true;
  }

  soundEffect = newSound(file);

  // HTML5 audio volume is a range from 0.0 to 1.0, but volume is stored in the settings as an
  // integer from 0 to MAX_VOLUME.
  soundEffect.volume = volume / MAX_VOLUME;

  soundEffect.play().catch(() => {
    // Do nothing if audio playback fails, since it is most likely due to the user not having
    // interacted with the page yet:
    // https://stackoverflow.com/questions/52807874/how-to-make-audio-play-on-body-onload
  });
}
