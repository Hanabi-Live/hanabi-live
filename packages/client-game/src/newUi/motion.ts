import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import {
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
} from "@hanabi-live/client-core/Tooltip.ts";
import { SECOND_IN_MILLISECONDS } from "complete-common";
import { useLayoutEffect, useRef, useState } from "react";
import { cubicBezier } from "../motion.ts";

/** How an element fades in: as fast as a tooltip opens. */
export const OPEN_FADE = {
  duration: OPEN_DURATION_IN_MILLISECONDS,
  easing: "ease-out",
} as const satisfies KeyframeAnimationOptions;

/** How an element fades out: as fast as a tooltip closes. */
export const CLOSE_FADE = {
  duration: CLOSE_DURATION_IN_MILLISECONDS,
  easing: "ease-in",
} as const satisfies KeyframeAnimationOptions;

/** How an element fades in or out. */
export function getFade(opening: boolean): KeyframeAnimationOptions {
  return opening ? OPEN_FADE : CLOSE_FADE;
}

/** An ease that overshoots its end and settles back, for things that pop. */
export const EASE_OUT_BACK = "cubic-bezier(0.34, 1.56, 0.64, 1)";

/** Cancels animations, such as in the cleanup of an effect that started them. */
export function cancelAll(animations: Iterable<Animation | undefined>): void {
  for (const animation of animations) {
    animation?.cancel();
  }
}

/** Runs a function when an animation ends, whether it finishes or is canceled. */
export function onEnd(animation: Animation, end: () => void): void {
  animation.addEventListener("finish", end);
  animation.addEventListener("cancel", end);
}

/** The control points of the cubic Bezier curve of `SLIDE`. */
const SLIDE_CURVE = [0.33, 1, 0.68, 1] as const;

/** The control points of the curve of `SLIDE_BACK`: `SLIDE_CURVE` played backward. */
const SLIDE_BACK_CURVE = [
  1 - SLIDE_CURVE[2],
  1 - SLIDE_CURVE[3],
  1 - SLIDE_CURVE[0],
  1 - SLIDE_CURVE[1],
] as const;

/**
 * Rounds a point of a curve to 3 decimals, so that a curve that is computed from another one does
 * not get floating-point noise, such as 0.31999999999999995.
 */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Returns the CSS easing of a cubic Bezier curve from its control points (see `round3`). */
function getCubicBezier(
  points: readonly [number, number, number, number],
): string {
  return `cubic-bezier(${points.map((point) => round3(point)).join(", ")})`;
}

/**
 * How a part of the screen slides to its place: a drawer out of its box, such as the clue menu, the
 * chat that covers the table, or the replay controls in the status panel, the timeline's knob to
 * the leader's turn, or an arrow as it drops in.
 */
export const SLIDE = {
  duration: 200,
  easing: getCubicBezier(SLIDE_CURVE),
} as const;

/**
 * How a part of the screen slides back out of view, such as a drawer that closes. It is `SLIDE`
 * played backward: its curve is the mirror of `SLIDE`'s, so that a drawer closes as slowly as it
 * opens. It starts slowly and speeds up as it goes. Do not give it another curve. With `SLIDE`'s
 * own curve, or with a curve that moves evenly, the close looks about twice as fast as the open
 * (this regressed twice). An element that also fades as it closes should fade on its own, faster
 * curve, so that it starts to change at once (see `SLIDE_BACK_FADE`).
 */
export const SLIDE_BACK = {
  duration: SLIDE.duration,
  easing: getCubicBezier(SLIDE_BACK_CURVE),
} as const;

/** The speed at which `SLIDE_BACK_FADE` starts, as a share of the speed of an even fade. */
const SLIDE_BACK_FADE_START_SPEED = 0.5;

/** How many points the curve of `SLIDE_BACK_FADE` has. */
const SLIDE_BACK_FADE_POINTS = 20;

/**
 * How an element fades out as a drawer slides back with it (`SLIDE_BACK`), such as the layer that
 * gives a hand the color of its clue menu (see `ClueHandLayer` in "ClueMenu.tsx"). It starts to
 * change at once, at half the speed of an even fade. Later, it fades only as fast as the drawer
 * slides, so that it is gone only when the drawer is. An even fade is almost gone while the drawer
 * makes the second half of its slide, and the drawer's last pixels then flash past the hand.
 */
export const SLIDE_BACK_FADE = {
  duration: SLIDE_BACK.duration,
  easing: getSlideBackFadeEasing(),
} as const;

function getSlideBackFadeEasing(): string {
  const slideBack = cubicBezier(...SLIDE_BACK_CURVE);
  const points: number[] = [];
  for (let i = 0; i <= SLIDE_BACK_FADE_POINTS; i++) {
    const t = i / SLIDE_BACK_FADE_POINTS;
    const progress = Math.max(SLIDE_BACK_FADE_START_SPEED * t, slideBack(t));
    points.push(round3(progress));
  }
  return `linear(${points.join(", ")})`;
}

/**
 * The CSS transition of an element that shows or hides with the class `tw:invisible`: its opacity
 * fades as in `getOpacityTransition`, and it becomes invisible only when it has faded out. Give it
 * an opacity of 0 while it is hidden.
 */
export function getVisibilityTransition(shown: boolean): string {
  return shown
    ? getOpacityTransition(true)
    : `${getOpacityTransition(false)}, visibility 0s linear ${CLOSE_DURATION_IN_MILLISECONDS}ms`;
}

/**
 * The style of an element that shows or hides with the class `tw:invisible` (see
 * `getVisibilityTransition`). The "Reduced motion" setting leaves out the fade.
 */
export function getVisibilityFadeStyle(
  shown: boolean,
  reducedMotion: boolean,
): React.CSSProperties {
  return {
    opacity: shown ? 1 : 0,
    transition: reducedMotion ? undefined : getVisibilityTransition(shown),
  };
}

/** The attributes by which the page finds elements, which a copy from `fadeOutCopy` leaves out. */
const COPY_HIDDEN_ATTRIBUTES = [
  "id",
  "data-card-order",
  "data-card-place",
  "data-clue-button",
  "data-out-of-max",
] as const;

/**
 * Leaves a copy of an element that React is about to remove, and plays an animation on the copy,
 * such as a fade-out. The copy goes when the animation finishes or is canceled. Then the element
 * itself can go at once, and the copy shows what it showed last. The copy cannot be clicked or
 * focused, and screen readers skip it. Call it while the element is still on the page, such as in
 * the cleanup of a layout effect. If the element stays on the page, the copy goes at once. It
 * returns the copy, so that its parts can play their own animations.
 */
export function fadeOutCopy<Copied extends HTMLElement | SVGElement>(
  element: Copied,
  keyframes: readonly Keyframe[],
  options: KeyframeAnimationOptions,
): Copied | undefined {
  if (!element.isConnected) {
    return undefined;
  }

  const copy = element.cloneNode(true) as Copied;
  copyCanvases(element, copy);
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  copy.style.pointerEvents = "none";
  for (const part of copy.querySelectorAll("[role]")) {
    part.removeAttribute("role");
  }
  // The page finds some elements by these attributes, such as the chat's messages by their IDs, the
  // cards that move by their order (see "cardMotion.ts"), and the maximum score that pops (see
  // "scoreMotion.ts"). It must not find the copy.
  for (const attribute of COPY_HIDDEN_ATTRIBUTES) {
    copy.removeAttribute(attribute);
    for (const part of copy.querySelectorAll(`[${CSS.escape(attribute)}]`)) {
      part.removeAttribute(attribute);
    }
  }
  element.after(copy);

  // A copy does not keep how far its lists were scrolled, or the text in its boxes.
  const parts = element.querySelectorAll("*");
  const copiedParts = copy.querySelectorAll("*");
  for (const [i, part] of parts.entries()) {
    const copiedPart = copiedParts[i];
    if (copiedPart === undefined) {
      continue;
    }
    if (part.scrollTop !== 0) {
      copiedPart.scrollTop = part.scrollTop;
    }
    if (
      (part instanceof HTMLInputElement
        && copiedPart instanceof HTMLInputElement)
      || (part instanceof HTMLTextAreaElement
        && copiedPart instanceof HTMLTextAreaElement)
    ) {
      copiedPart.value = part.value;
    }
  }

  const animation = copy.animate([...keyframes], {
    ...options,
    fill: "forwards",
  });
  function remove() {
    copy.remove();
  }
  onEnd(animation, remove);

  // In development, React's strict mode runs the cleanup of a new element's effects once more,
  // without removing the element. React removes an element in the same task as the cleanup, so an
  // element that is still on the page after it stays, and needs no copy. The copy goes at once,
  // because the "cancel" event waits for the next frame.
  queueMicrotask(() => {
    if (!element.isConnected) {
      return;
    }

    animation.cancel();
    remove();
  });

  return copy;
}

interface FadeOptions {
  /** Whether the "Reduced motion" setting leaves out both fades. */
  readonly reducedMotion: boolean;

  /**
   * Whether the element fades in. It must not when the screen opens with it, since nothing
   * happened: use `useAppeared`. It can be `true` when only something that the viewer does makes
   * the element appear, such as a drag. Only its value when the element appears counts.
   */
  readonly fadesIn: boolean;

  /**
   * How long both fades take, for an element that fades with something that takes that long. By
   * default, it fades as fast as a tooltip opens and closes.
   */
  readonly milliseconds?: number;
}

/**
 * An element fades in when it appears, and a copy of it fades out when it goes (see `fadeOutCopy`).
 */
export function useFade(
  ref: React.RefObject<HTMLElement | null>,
  { reducedMotion, fadesIn, milliseconds }: FadeOptions,
): void {
  const fadeIn = useRef(fadesIn);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null || reducedMotion) {
      return undefined;
    }
    const animation = fadeIn.current
      ? element.animate([{ opacity: 0 }, { opacity: 1 }], {
          ...OPEN_FADE,
          duration: milliseconds ?? OPEN_FADE.duration,
        })
      : undefined;

    // The element is still on the page when the cleanup runs: React removes it after that.
    return () => {
      const shown = Number(getComputedStyle(element).opacity);
      animation?.cancel();
      fadeOutCopy(element, [{ opacity: shown }, { opacity: 0 }], {
        ...CLOSE_FADE,
        duration: milliseconds ?? CLOSE_FADE.duration,
      });
    };
  }, [ref, reducedMotion, milliseconds]);
}

/**
 * Returns whether something that shows now appeared while the screen was open: `shown` was false on
 * an earlier render. Something that shows from the first render, such as the pause panel when the
 * screen opens on a paused game, did not appear, so it does not play the animation of its arrival.
 */
export function useAppeared(shown: boolean): boolean {
  const [hidden, setHidden] = useState(!shown);
  if (!shown && !hidden) {
    setHidden(true);
  }
  return shown && hidden;
}

interface EntranceOptions<T extends Element> {
  /**
   * Whether the element appeared while the screen showed (see `useAppeared`). Only its value when
   * the element mounts counts, so that a change of a setting does not play the animation again.
   */
  readonly appeared: boolean;

  /** Whether the "Reduced motion" setting leaves out the animation. */
  readonly reducedMotion: boolean;

  /**
   * Whether the element is ready to play the animation, such as once it is measured. It plays each
   * time that this becomes true. By default, it is ready when it mounts.
   */
  readonly ready?: boolean;

  /** Starts the animations of the element's arrival. They are canceled when it goes. */
  readonly play: (element: T) => ReadonlyArray<Animation | undefined>;
}

/**
 * Plays the animation of an element's arrival, such as a flip or a pulse that says that something
 * just happened. It does not play when the screen opens with the element (see `useAppeared`). For a
 * fade in, use `useFade`.
 */
export function useEntrance<T extends Element>(
  ref: React.RefObject<T | null>,
  { appeared, reducedMotion, ready = true, play }: EntranceOptions<T>,
): void {
  const appearedRef = useRef(appeared);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null || !ready || reducedMotion || !appearedRef.current) {
      return undefined;
    }
    const animations = play(element);
    return () => {
      cancelAll(animations);
    };
    // It plays when the element gets ready, with the values of that render, and not again when they
    // change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
}

/**
 * Paints the canvases of a copy of an element, such as the cards drawn in 3D, since a copy's
 * canvases start empty.
 */
export function copyCanvases(from: Element, to: Element): void {
  const copies = to.querySelectorAll("canvas");
  for (const [i, source] of [...from.querySelectorAll("canvas")].entries()) {
    const copy = copies[i];
    if (copy === undefined) {
      continue;
    }
    copy.width = source.width;
    copy.height = source.height;
    // A 3D card's canvas shows a picture larger than the canvas, so the copy scales it to fit.
    copy.getContext("2d")?.drawImage(source, 0, 0, copy.width, copy.height);
  }
}

/**
 * A warning pulse: the element grows and shrinks back once. The deck pulses when it gets down to
 * its last card and when it runs out, and the clue count when it reaches a limit (see `ClueLimit`
 * in "TableTokens.tsx").
 */
const WARNING_PULSE_MILLISECONDS = 600;
const WARNING_PULSE_SCALE = 1.35;

/** Plays the warning pulse on an element (see `WARNING_PULSE_MILLISECONDS`). */
export function pulseWarning(element: HTMLElement | null): void {
  element?.animate(
    [
      { transform: "scale(1)" },
      { transform: `scale(${WARNING_PULSE_SCALE})` },
      { transform: "scale(1)" },
    ],
    {
      duration: WARNING_PULSE_MILLISECONDS,
      easing: "ease-out",
    },
  );
}

/**
 * Adds a layer that covers an element, for an effect such as a glow. It does not take the pointer.
 * `prepend` puts it before the element's other children.
 */
export function addOverlay(
  parent: Element,
  style: Partial<CSSStyleDeclaration>,
  prepend = false,
): HTMLDivElement {
  const overlay = document.createElement("div");
  Object.assign(
    overlay.style,
    {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
    },
    style,
  );
  if (prepend) {
    parent.prepend(overlay);
  } else {
    parent.append(overlay);
  }
  return overlay;
}

/** The ID of every card movement, so that the page can tell them from other animations. */
export const CARD_MOVE_ANIMATION_ID = "card-move";

/**
 * The ID of every part of a play or a misplay. The next update of the game does not finish these,
 * since the server sends the turn a moment after the play, and a misplay takes over a second.
 */
export const PLAY_EFFECT_ANIMATION_ID = "play-effect";

/** The animations on the page that have an ID. */
export function getAnimationsById(id: string): readonly Animation[] {
  return document.getAnimations().filter((animation) => animation.id === id);
}

/** Whether an animation moves a card, in a card move or in a play or misplay. */
export function isCardMotion(animation: Animation): boolean {
  return (
    animation.id === CARD_MOVE_ANIMATION_ID
    || animation.id === PLAY_EFFECT_ANIMATION_ID
  );
}

/** How many keyframes a sampled animation has for each second that it runs. */
const SAMPLES_PER_SECOND = 60;

/** How many steps a path that is sampled for `ms` milliseconds has: at least 2. */
export function getSampleSteps(ms: number): number {
  return Math.max(
    2,
    Math.ceil((ms / SECOND_IN_MILLISECONDS) * SAMPLES_PER_SECOND),
  );
}

/** The height of an arc at `progress` (from 0 to 1): 0 at its ends, and 1 in its middle. */
export function getArcHeight(progress: number): number {
  return 4 * progress * (1 - progress);
}

/** Moving cards go over the panels that they cross. */
export const MOVING_CARD_Z_INDEX = "30";

/** A played or misplayed card goes over the cards that move into its old place in the hand. */
export const PLAYED_CARD_Z_INDEX = "40";

/** The effects go over everything on the screen. */
export const EFFECT_Z_INDEX = "60";

/**
 * How far a color has faded back to its own, in percent, at `ms` milliseconds into an animation of
 * `duration` milliseconds. It keeps the new color until `hold`, and then fades back by the end.
 */
function getFadeBackPercent(
  ms: number,
  hold: number,
  duration: number,
): number {
  return duration <= hold
    ? 0
    : Math.min(100, (Math.max(0, ms - hold) / (duration - hold)) * 100);
}

/**
 * The color of an element that turned `color` and fades back to its own color, `normal`, at `ms`
 * milliseconds into an animation of `duration` milliseconds (see `getFadeBackPercent`).
 */
export function getFadeBackColor(
  normal: string,
  color: string,
  ms: number,
  hold: number,
  duration: number,
): string {
  return `color-mix(in srgb, ${normal} ${getFadeBackPercent(ms, hold, duration)}%, ${color})`;
}

/**
 * Animates an element along a path that a function gives for each moment, from 0 to `duration`
 * milliseconds. The animation has evenly spaced keyframes, since a path can have any shape.
 */
export function animateSampled(
  element: Element,
  duration: number,
  frame: (time: number) => Keyframe,
  {
    delay = 0,
    id = PLAY_EFFECT_ANIMATION_ID,
    fill = "backwards",
  }: {
    readonly delay?: number;
    readonly id?: string;
    readonly fill?: FillMode;
  } = {},
): Animation {
  const steps = getSampleSteps(duration);
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const offset = i / steps;
    keyframes.push({
      ...frame(offset * duration),
      offset,
    });
  }
  return element.animate(keyframes, {
    id,
    duration,
    delay,
    fill,
  });
}
