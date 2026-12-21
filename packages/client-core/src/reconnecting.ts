// The parts that the banner and the panel share, which show while the connection to the server is
// down, and the breathing icon that the error modal also uses.

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * How long the connection must stay down before the banner or the panel shows, in milliseconds.
 * Most drops recover sooner than this, and a notice that flashes for a moment would only distract.
 */
const SHOW_DELAY_MILLISECONDS = 1000;

/** How long one breath of an icon takes, in milliseconds. */
const BREATHE_MILLISECONDS = 1600;

function subscribeToOnline(onChange: () => void): () => void {
  globalThis.addEventListener("online", onChange);
  globalThis.addEventListener("offline", onChange);
  return () => {
    globalThis.removeEventListener("online", onChange);
    globalThis.removeEventListener("offline", onChange);
  };
}

function isOnline(): boolean {
  return navigator.onLine;
}

/** Whether the device has a network. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeToOnline, isOnline);
}

/** Whether the connection has stayed down long enough for a notice to show. */
export function useShownAfterDelay(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setShown(true);
    }, SHOW_DELAY_MILLISECONDS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return shown;
}

/** Makes an icon breathe until the animation is canceled, while the client waits for the server. */
export function breathe(icon: HTMLElement): Animation {
  return icon.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], {
    duration: BREATHE_MILLISECONDS,
    easing: "ease-in-out",
    iterations: Infinity,
  });
}
