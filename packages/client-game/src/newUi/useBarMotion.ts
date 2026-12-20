import type { RefObject } from "react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { CLOSE_FADE, getFade, OPEN_FADE, SLIDE, SLIDE_BACK } from "./motion.ts";
import type { ScreenMode } from "./screenMode.ts";

/**
 * Calls `onFinished` when all of these animations finish. A canceled animation means that the
 * controls are already gone, or open again, so then it does not call it.
 */
function onAllFinished(
  animations: readonly Animation[],
  onFinished: () => void,
) {
  Promise.all(animations.map(async (animation) => await animation.finished))
    .then(onFinished)
    .catch(() => undefined);
}

/**
 * In the panel, the replay controls slide out of the top of the panel when a replay starts, as the
 * clue menu slides out of the hand (see "ClueMenu.tsx"), and the panel's top edge rises with them.
 * The clue log's bottom edge rises with the panel's edge. With tabs, the panel's edge stays, and
 * the controls slide down from behind the variant instead. When the replay ends, the controls slide
 * back the same way (see "useClosingControls"). Only the drawing moves: the panel takes its new
 * size at once, so that nothing else moves, and the game screen measures the panel's real size. The
 * sliding only decorates.
 */
export function useReplayDrawer(
  footer: HTMLElement | null,
  controls: RefObject<HTMLDivElement | null>,
  open: boolean,
  closing: boolean,
  onClosed: () => void,
  edgeRises: boolean,
  mode: ScreenMode | undefined,
  reducedMotion: boolean,
): void {
  const wasOpen = useRef(open);
  const wasClosing = useRef(closing);
  const wasMode = useRef(mode);
  useLayoutEffect(() => {
    const opened = open && !wasOpen.current;
    const closed = closing && !wasClosing.current;
    const modeChanged = mode !== wasMode.current;
    wasOpen.current = open;
    wasClosing.current = closing;
    wasMode.current = mode;
    const group = controls.current;

    // When a hypothetical starts or ends, the controls of the other mode fade in where the others
    // were, as in the bar along the bottom (see "useBarControlsFade").
    if (open && !opened && modeChanged && !reducedMotion && group !== null) {
      const animation = group.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        OPEN_FADE,
      );
      return () => {
        animation.cancel();
      };
    }

    if (
      reducedMotion
      || footer === null
      || group === null
      || (!opened && !closed)
    ) {
      if (closed) {
        onClosed();
      }
      return undefined;
    }

    // Without tabs, the controls slide up from behind the numbers below them. With tabs, they slide
    // down from behind the variant above them. They move by their height and the gap beside them.
    const beside = edgeRises
      ? group.nextElementSibling
      : group.previousElementSibling;
    if (!(beside instanceof HTMLElement)) {
      if (closed) {
        onClosed();
      }
      return undefined;
    }
    const rise = edgeRises
      ? beside.offsetTop - group.offsetTop
      : group.offsetTop
        + group.offsetHeight
        - beside.offsetTop
        - beside.offsetHeight;
    const shift = edgeRises ? rise : -rise;
    const radius = getComputedStyle(footer).borderTopLeftRadius;

    // When the replay ends, the controls are still drawn, and they slide back. They stay hidden
    // until they are gone.
    function slide(
      element: Element,
      hidden: Keyframe,
      shown: Keyframe,
    ): Animation {
      return element.animate(
        opened ? [hidden, shown] : [shown, hidden],
        opened
          ? SLIDE
          : {
              ...SLIDE_BACK,
              fill: "forwards",
            },
      );
    }

    // With tabs, the panel fills its place, so its edge stays where it is. Without them, the clue
    // log above the panel reaches down to the panel's edge, which moves the log's bottom edge with
    // it. The panel is drawn over the log, so the log shows only above the edge.
    const clueLog = footer.previousElementSibling;
    const animations = [
      ...(edgeRises
        ? [
            slide(
              footer,
              { clipPath: `inset(${rise}px 0 0 0 round ${radius})` },
              { clipPath: `inset(0 0 0 0 round ${radius})` },
            ),
          ]
        : []),
      ...(edgeRises && clueLog !== null
        ? [
            slide(
              clueLog,
              { marginBottom: `${-rise}px` },
              { marginBottom: "0px" },
            ),
          ]
        : []),
      slide(
        group,
        {
          transform: `translateY(${shift}px)`,
          clipPath: edgeRises
            ? `inset(0 0 ${rise}px 0)`
            : `inset(${rise}px 0 0 0)`,
        },
        {
          transform: "none",
          clipPath: "inset(0 0 0 0)",
        },
      ),
    ];
    if (closed) {
      onAllFinished(animations, onClosed);
    }
    return () => {
      for (const animation of animations) {
        animation.cancel();
      }
    };
  }, [
    open,
    closing,
    onClosed,
    edgeRises,
    mode,
    reducedMotion,
    footer,
    controls,
  ]);
}

/** How far the replay controls in the bar along the bottom rise as they fade in, in CSS pixels. */
const BAR_CONTROLS_RISE = 6;

/**
 * In the bar along the bottom, the replay controls fade in and rise a little when a replay starts,
 * as fast as a tooltip opens, and the divider before them fades in with them. Their place in the
 * bar is empty without them, so nothing has to make room, as in the panel (see "useReplayDrawer").
 * When the replay ends, they fade out and sink back, as fast as a tooltip closes (see
 * "useClosingControls"). When a hypothetical starts or ends, the controls of the other mode fade in
 * where the others were. Only the drawing moves, and the fades only decorate.
 */
export function useBarControlsFade(
  controls: RefObject<HTMLDivElement | null>,
  divider: RefObject<HTMLSpanElement | null>,
  open: boolean,
  closing: boolean,
  onClosed: () => void,
  mode: ScreenMode | undefined,
  reducedMotion: boolean,
): void {
  const last = useRef({
    open,
    mode,
  });

  useLayoutEffect(() => {
    const previous = last.current;
    last.current = {
      open,
      mode,
    };
    const group = controls.current;
    if (group === null) {
      return undefined;
    }
    if (reducedMotion) {
      if (closing) {
        onClosed();
      }
      return undefined;
    }
    const elements = [group, divider.current].filter(
      (element): element is HTMLElement => element !== null,
    );

    const hidden = {
      opacity: 0,
      transform: `translateY(${BAR_CONTROLS_RISE}px)`,
    };
    const shown = {
      opacity: 1,
      transform: "none",
    };
    let animations: Animation[] = [];
    if (closing) {
      animations = elements.map((element) =>
        element.animate([shown, hidden], {
          ...CLOSE_FADE,
          fill: "forwards",
        }),
      );
      onAllFinished(animations, onClosed);
    } else if (open && !previous.open) {
      animations = elements.map((element) =>
        element.animate([hidden, shown], OPEN_FADE),
      );
    } else if (open && previous.mode !== mode) {
      animations = [group.animate([{ opacity: 0 }, { opacity: 1 }], OPEN_FADE)];
    }
    return () => {
      for (const animation of animations) {
        animation.cancel();
      }
    };
  }, [controls, divider, open, closing, onClosed, mode, reducedMotion]);
}

/**
 * When a replay ends, the panel keeps its controls until they slide back into it (see
 * "useReplayDrawer"). It returns the controls that are sliding back, and the function that removes
 * them.
 */
export function useClosingControls(
  replayControls: React.ReactNode,
  slides: boolean,
): readonly [React.ReactNode, () => void] {
  // The controls that showed last. Each render makes new controls, so only whether there are
  // controls is compared.
  const last = useRef(replayControls);
  const [closing, setClosing] = useState<React.ReactNode>(undefined);
  // It runs while rendering, so the controls stay on the page as they start to slide back. A new
  // copy would start over, such as an element that fades in.
  const shown = replayControls !== undefined;
  const [wasShown, setWasShown] = useState(shown);
  if (shown !== wasShown) {
    setWasShown(shown);
    setClosing(shown || !slides ? undefined : last.current);
  } else if (!slides && closing !== undefined) {
    setClosing(undefined);
  }
  if (shown) {
    last.current = replayControls;
  }
  const close = useCallback(() => {
    setClosing(undefined);
  }, []);
  return [closing, close] as const;
}

/** The attribute of the layer that fades out the colors of the mode before (see `useModeFade`). */
export const MODE_FADE_ATTRIBUTE = "data-mode-fade";

/** How deep a mode is: the game, a replay of it, or a hypothetical in the replay. */
function getModeDepth(mode: ScreenMode | undefined): number {
  switch (mode) {
    case undefined: {
      return 0;
    }

    case "inGameReplay":
    case "finishedReplay": {
      return 1;
    }

    case "hypothetical": {
      return 2;
    }
  }
}

/**
 * When the screen's mode changes, the bar's colors fade into those of the new mode: a layer with
 * the colors from before covers the bar's background, under its contents, and fades out. Going into
 * a replay or a hypothetical fades as fast as a tooltip opens, and coming back as fast as one
 * closes.
 *
 * Only the layer's opacity animates, never a background color. Chrome 157 runs an animation of a
 * background color on the compositor, and then sometimes crashes the tab when the element's style
 * changes (see "playMotion.ts"). While the layer fades, the bar is its own stacking context, so
 * that the layer can be under the bar's contents but over its background.
 */
export function useModeFade(
  footer: HTMLElement | null,
  mode: ScreenMode | undefined,
  reducedMotion: boolean,
): void {
  const last = useRef<{
    readonly footer: HTMLElement;
    readonly mode: ScreenMode | undefined;
    readonly backgroundColor: string;
    readonly boxShadow: string;
  }>(undefined);

  useLayoutEffect(() => {
    if (footer === null) {
      return undefined;
    }
    const previous = last.current;
    const style = getComputedStyle(footer);
    last.current = {
      footer,
      mode,
      backgroundColor: style.backgroundColor,
      boxShadow: style.boxShadow,
    };
    // When the bar moves into the panel or back, it is a new element with other colors.
    if (
      reducedMotion
      || previous === undefined
      || previous.footer !== footer
      || previous.mode === mode
    ) {
      return undefined;
    }

    const layer = document.createElement("div");
    layer.setAttribute(MODE_FADE_ATTRIBUTE, "");
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, {
      position: "absolute",
      inset: "0",
      zIndex: "-1",
      borderRadius: "inherit",
      pointerEvents: "none",
      backgroundColor: previous.backgroundColor,
      boxShadow: previous.boxShadow,
    });
    footer.style.isolation = "isolate";
    footer.append(layer);
    const opening = getModeDepth(mode) > getModeDepth(previous.mode);
    const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
      ...getFade(opening),
      fill: "forwards",
    });
    function remove() {
      layer.remove();
      footer?.style.removeProperty("isolation");
    }
    fade.addEventListener("finish", remove);
    fade.addEventListener("cancel", remove);
    return () => {
      fade.cancel();
    };
  }, [footer, mode, reducedMotion]);
}

/** Trims a box's text to the top of its capital letters and the baseline. */
