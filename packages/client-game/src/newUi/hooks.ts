import {
  LARGE_TEXT_SCALE,
  FONT_SIZE_IN_EMS as TOOLTIP_FONT_SIZE_IN_EMS,
} from "@hanabi-live/client-core/Tooltip.ts";
import {
  getScreenScaleForWindow,
  STACKED_MAX_WIDTH,
} from "@hanabi-live/client-core/screenScale.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { pixels } from "@hanabi-live/client-core/visibleEdge.ts";
import type { Variant } from "@hanabi-live/game";
import { getDefaultVariant, getVariantByRecipe } from "@hanabi-live/game";
import type { RefObject } from "react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import * as clock from "../clock.ts";
import { onEscapeKey } from "./escapeKey.ts";

/**
 * A value that `read` gets from the players' clocks (see "../clock.ts"), which count outside of the
 * store. The component draws again only when the value changes, so only the components that show a
 * clock draw again when it counts. The value must stay equal while the clocks do not change, such
 * as a number.
 */
export function useClock<T>(read: () => T): T {
  return useSyncExternalStore(clock.subscribe, read);
}

/**
 * The game's variant, or the default variant before the server has described the game. It is the
 * same object until the variant changes.
 */
export function useVariant(): Variant {
  const recipe = useAppSelector(
    (root) => root.game.current?.metadata.options.variantRecipe,
  );
  return useMemo(
    () =>
      recipe === undefined ? getDefaultVariant() : getVariantByRecipe(recipe),
    [recipe],
  );
}

/** The current time, updated at the given interval, for clocks that count down. */
export function useNow(intervalMilliseconds: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, intervalMilliseconds);
    return () => {
      clearInterval(interval);
    };
  }, [intervalMilliseconds]);

  return now;
}

/**
 * The size of an element, which changes as the window does. It is measured before the browser draws
 * the element, so that the first frame does not show a layout for an element without a size.
 */
export function useElementSize(element: HTMLElement | null): {
  width: number;
  height: number;
} {
  const [size, setSize] = useState({
    width: 0,
    height: 0,
  });
  useLayoutEffect(() => {
    if (element === null) {
      return undefined;
    }

    const target = element;
    function measure() {
      const width = target.clientWidth;
      const height = target.clientHeight;
      setSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : {
              width,
              height,
            },
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [element]);

  return size;
}

/** The size of the window, which changes as it is resized. */
export function useWindowSize(): { width: number; height: number } {
  const [size, setSize] = useState(() => ({
    width: globalThis.innerWidth,
    height: globalThis.innerHeight,
  }));
  useEffect(() => {
    function onResize() {
      setSize({
        width: globalThis.innerWidth,
        height: globalThis.innerHeight,
      });
    }
    globalThis.addEventListener("resize", onResize);
    return () => {
      globalThis.removeEventListener("resize", onResize);
    };
  }, []);

  return size;
}

/** How much the game screen grows with the window (see "screenScale.ts"). */
export function useScreenScale(): number {
  const windowSize = useWindowSize();
  return getScreenScaleForWindow(windowSize.width, windowSize.height);
}

/**
 * Window widths at or below which the game screen makes room: first the chat covers the table when
 * open, and then the columns stack and the page scrolls (the phone layout, see the "phone"
 * variant). Before that, the parts beside the hands give up room when the hands need it (see
 * "getWideLayoutRoom"). The first is a breakpoint from "public/css/tokens.css".
 */
export const CHAT_OVERLAY_WIDTH_QUERY = "(max-width: 1280px)";
export const STACKED_WIDTH_QUERY = `(max-width: ${STACKED_MAX_WIDTH}px)`;

/** Whether a media query, such as a window width, matches. It updates as the window changes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = globalThis.matchMedia(query);
      media.addEventListener("change", listener);
      return () => {
        media.removeEventListener("change", listener);
      };
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia(query).matches,
  );
}

/** Closes an open menu when the player clicks outside of its container or presses Escape. */
export function useCloseOnOutsideClick(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  setOpen: (open: boolean) => void,
): void {
  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function onPointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node
        && containerRef.current?.contains(event.target) !== true
      ) {
        setOpen(false);
      }
    }

    const stopEscape = onEscapeKey(() => {
      setOpen(false);
    });
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      stopEscape();
    };
  }, [open, containerRef, setOpen]);
}

/**
 * The size of a note's text in the card tooltips, in the CSS pixels of the zoomed screen. The
 * tooltip is outside the zoomed screen, and its size comes from the page's text, which is smaller
 * in a smaller window. Use it for notes on the screen, so that they have the same size.
 */
export function useNoteFontSize(): number {
  const windowSize = useWindowSize();
  const screenScale = getScreenScaleForWindow(
    windowSize.width,
    windowSize.height,
  );
  return (
    (pixels(getComputedStyle(document.body).fontSize)
      * TOOLTIP_FONT_SIZE_IN_EMS
      * LARGE_TEXT_SCALE)
    / screenScale
  );
}
