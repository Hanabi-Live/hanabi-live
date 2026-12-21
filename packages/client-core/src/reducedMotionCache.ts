// "Reduced motion" is an account setting. Each browser caches the last value it received, so that
// the pages that show before the server sends the settings, such as the public pages and the login
// screen, also leave out their animations.

import { LOCAL_STORAGE_KEY } from "./constants.ts";
import { settingsChanged } from "./sessionSlice.ts";
import { observeStoreValue, store } from "./store.ts";

/** Puts the cached "Reduced motion" setting in the store, until the server sends the settings. */
export function loadCachedReducedMotion(): void {
  let cached = false;
  try {
    cached = localStorage.getItem(LOCAL_STORAGE_KEY.REDUCED_MOTION) !== null;
  } catch {
    // The localStorage API may be unavailable.
  }
  if (cached) {
    store.dispatch(
      settingsChanged({
        ...store.getState().session.settings,
        reducedMotion: true,
      }),
    );
  }
}

/** Caches the "Reduced motion" setting each time that it changes. */
export function cacheReducedMotion(): void {
  observeStoreValue(
    (state) => state.session.settings.reducedMotion,
    (reducedMotion) => {
      try {
        if (reducedMotion) {
          localStorage.setItem(LOCAL_STORAGE_KEY.REDUCED_MOTION, "true");
        } else {
          localStorage.removeItem(LOCAL_STORAGE_KEY.REDUCED_MOTION);
        }
      } catch {
        // The localStorage API may be unavailable.
      }
    },
  );
}
