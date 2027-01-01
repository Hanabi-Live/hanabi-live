import {
  CARD_HEIGHT_PER_WIDTH,
  getCardCornerRadius,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { SECOND_IN_MILLISECONDS } from "complete-common";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Card3dArt, Card3dPose } from "./card3d.ts";
import { LAMP_SHADOW_OPACITY, SHADOW_COLOR, onBackLoaded } from "./card3d.ts";
import type { Card3dParts } from "./card3dPose.ts";
import { PILE_LAYERS, poseCard } from "./card3dPose.ts";
import { useScreenScale } from "./hooks.ts";

/** Leans a 3D card toward a pose. */
export interface Card3dControl {
  readonly lean: (pose: Card3dPose) => void;
}

/**
 * How fast a card leans toward its pose, per second. It takes about as long as the CSS transition
 * of the badges and borders on the card, so that they move together.
 */
const LEAN_SPEED = 16;

/**
 * The longest time that one frame moves the lean, in seconds. After a long pause between frames,
 * such as in a background tab, the card does not jump to its pose.
 */
const MAX_FRAME_SECONDS = 0.05;

/**
 * How close the lean comes to its pose before it stops: in degrees, in pixels of lift, and as a
 * fraction of the card's width for the rise.
 */
const LEAN_DONE_DEGREES = 0.05;
const LEAN_DONE_LIFT = 0.1;
const LEAN_DONE_RISE = 0.001;

/**
 * How long a card takes to slide up to its raised place when a clue newly touches it, without a
 * bounce.
 */
const CARD_RISE_TIMING_CLASS = "tw:duration-200 tw:ease-out";

/**
 * The rise of a card and of the layers that rise with it (see "Card.tsx"). They all use this class,
 * so that they never come apart.
 */
export const CARD_RISE_CLASS = `tw:transition-[translate] ${CARD_RISE_TIMING_CLASS}`;

/** The most canvas pixels that a card's face has for each pixel of the display. */
const MAX_DEVICE_PIXEL_RATIO = 2;

/**
 * A New UI card drawn as a 3D object with CSS transforms. Its face, its edge, the cards under it,
 * and its shadows are layers in 3D, lit by the lamp of "card3d.ts". The card leans in its own
 * animation, which poses every layer in the same frame.
 */
export function Card3d({
  art,
  width,
  raise,
  pile,
  rest,
  opacity,
  controlRef,
  onPose,
}: {
  readonly art: Card3dArt;
  readonly width: number;
  readonly raise: number;

  /** The number of cards under the card, such as on a play stack. */
  readonly pile: number;

  /** The pose of the card when nothing leans it. */
  readonly rest: Card3dPose;
  readonly opacity: number;
  readonly controlRef: React.Ref<Card3dControl>;

  /**
   * Called with each pose of the card, as it takes it, so that the card's badges and borders can
   * take the same pose in the same frame.
   */
  readonly onPose: (pose: Card3dPose) => void;
}): React.JSX.Element {
  const parts = useRef<Card3dParts>({
    ambient: null,
    lampWrapper: null,
    lamp: null,
    pileSides: [],
    pileTops: [],
    edge: null,
    face: null,
    faceLight: undefined,
  });
  const current = useRef<Card3dPose>(rest);
  const target = useRef<Card3dPose>(rest);
  // The rise that the shadows show, as a fraction of the card's width. It follows `raise` at the
  // speed of the lean, so that the shadows change while the card slides up with its CSS transition.
  // A fraction stays right when the card changes its size, such as when it moves from a hand to a
  // play stack.
  const rise = width > 0 ? raise / width : 0;
  const shownRise = useRef(rise);
  const targetRise = useRef(rise);
  targetRise.current = rise;
  const frame = useRef<number | undefined>(undefined);
  // The game screen is zoomed with the window (see "screenScale.ts"), so the face's canvas has more
  // pixels when the screen is larger, and stays sharp. A display with many pixels gets at most two
  // for each CSS pixel, which is already sharp.
  const pixelRatio =
    Math.min(globalThis.devicePixelRatio, MAX_DEVICE_PIXEL_RATIO)
    * useScreenScale();
  const poseArgs = useRef({
    art,
    width,
    pile,
    pixelRatio,
    onPose,
  });
  poseArgs.current = {
    art,
    width,
    pile,
    pixelRatio,
    onPose,
  };

  function show() {
    const args = poseArgs.current;
    const pose = current.current;
    poseCard(
      parts.current,
      args.art,
      args.width,
      args.pile,
      pose,
      shownRise.current * args.width,
      args.pixelRatio,
    );
    args.onPose(pose);
  }

  /** Paints the face again, such as when its art changes. */
  function paint() {
    parts.current.faceLight = undefined;
    show();
  }

  function step(last: number) {
    frame.current = requestAnimationFrame((now) => {
      // A frame's time is when the frame started, which can be before `last`. A negative time would
      // move the card away from its pose.
      const seconds = Math.min(
        Math.max((now - last) / SECOND_IN_MILLISECONDS, 0),
        MAX_FRAME_SECONDS,
      );
      const amount = 1 - Math.exp(-seconds * LEAN_SPEED);
      const from = current.current;
      const to = target.current;
      const next = {
        rotateX: from.rotateX + (to.rotateX - from.rotateX) * amount,
        rotateY: from.rotateY + (to.rotateY - from.rotateY) * amount,
        lift: from.lift + (to.lift - from.lift) * amount,
      };
      const toRise = targetRise.current;
      const nextRise =
        shownRise.current + (toRise - shownRise.current) * amount;
      const done =
        Math.abs(next.rotateX - to.rotateX) < LEAN_DONE_DEGREES
        && Math.abs(next.rotateY - to.rotateY) < LEAN_DONE_DEGREES
        && Math.abs(next.lift - to.lift) < LEAN_DONE_LIFT
        && Math.abs(nextRise - toRise) < LEAN_DONE_RISE;
      current.current = done ? to : next;
      shownRise.current = done ? toRise : nextRise;
      show();
      if (done) {
        frame.current = undefined;
      } else {
        step(now);
      }
    });
  }

  useImperativeHandle(controlRef, () => ({
    lean: (pose: Card3dPose) => {
      target.current = pose;
      // A card that already has the pose does not move.
      const from = current.current;
      if (
        frame.current === undefined
        && (from.rotateX !== pose.rotateX
          || from.rotateY !== pose.rotateY
          || from.lift !== pose.lift)
      ) {
        step(performance.now());
      }
    },
  }));

  useLayoutEffect(paint, [art.key, width, pixelRatio]);
  useLayoutEffect(show, [pile]);
  const stepRef = useRef(step);
  stepRef.current = step;
  useLayoutEffect(() => {
    if (frame.current === undefined && shownRise.current !== rise) {
      stepRef.current(performance.now());
    }
  }, [rise]);
  const paintRef = useRef(paint);
  paintRef.current = paint;
  useEffect(
    () =>
      onBackLoaded(() => {
        paintRef.current();
      }),
    [],
  );
  // The browser clears every canvas when the graphics card resets, such as after a crash of its
  // driver. It then makes the canvas usable again, but empty. The pictures that the faces are
  // painted from are lost too, and "card3d.ts" has dropped them by then.
  useEffect(() => {
    const { face } = parts.current;
    function repaint() {
      paintRef.current();
    }
    face?.addEventListener("contextrestored", repaint);
    return () => {
      face?.removeEventListener("contextrestored", repaint);
    };
  }, []);
  useEffect(
    () => () => {
      if (frame.current === undefined) {
        return;
      }

      cancelAnimationFrame(frame.current);
      // React can run the effect again on the same card, such as in Strict Mode. The next lean then
      // starts a new loop.
      frame.current = undefined;
    },
    [],
  );

  const height = width * CARD_HEIGHT_PER_WIDTH;
  const layer: React.CSSProperties = {
    position: "absolute",
    left: 0,
    top: 0,
    width,
    height,
    borderRadius: getCardCornerRadius(width),
  };
  return (
    <div
      aria-hidden="true"
      className={`tw:pointer-events-none tw:absolute tw:top-0 tw:left-0 ${CARD_RISE_CLASS}`}
      style={{
        width,
        height,
        translate: `0 ${-raise}px`,
        opacity,
      }}
    >
      <div
        ref={(element) => {
          parts.current.ambient = element;
        }}
        style={{
          ...layer,
          background: SHADOW_COLOR,
        }}
      />
      <div
        className="tw:absolute tw:inset-0"
        ref={(element) => {
          parts.current.lampWrapper = element;
        }}
        style={{ opacity: LAMP_SHADOW_OPACITY }}
      >
        <div
          ref={(element) => {
            parts.current.lamp = element;
          }}
          style={{
            ...layer,
            borderRadius: 0,
            background: SHADOW_COLOR,
          }}
        />
      </div>
      {/* The deepest card is first, so that each card covers the ones under it. */}
      {PILE_LAYERS.toReversed().map((i) => [
        <div
          key={`side ${i}`}
          ref={(element) => {
            parts.current.pileSides[i] = element;
          }}
          style={{
            ...layer,
            display: "none",
          }}
        />,
        <div
          key={`top ${i}`}
          ref={(element) => {
            parts.current.pileTops[i] = element;
          }}
          style={{
            ...layer,
            display: "none",
          }}
        />,
      ])}
      <div
        ref={(element) => {
          parts.current.edge = element;
        }}
        style={layer}
      />
      <canvas
        ref={(element) => {
          parts.current.face = element;
        }}
        style={layer}
      />
    </div>
  );
}
