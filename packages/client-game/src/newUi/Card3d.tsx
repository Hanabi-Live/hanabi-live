import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Card3dArt, Card3dPose } from "./card3d.ts";
import {
  CARD_3D_MARGIN_PER_WIDTH,
  drawCard3d,
  onBackLoaded,
} from "./card3d.ts";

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
 * A New UI card drawn as a real 3D object (see "card3d.ts"). Its canvas is larger than the card, so
 * that the card's shadow and its lean fit. Returns false through `onFail` when the browser cannot
 * draw it, so that the card goes back to its flat art.
 */
export function Card3d({
  art,
  width,
  perspective,
  raise,
  pile,
  rest,
  opacity,
  controlRef,
  onFail,
  onPose,
}: {
  readonly art: Card3dArt;
  readonly width: number;
  readonly perspective: number;
  readonly raise: number;
  /** The number of cards under the card, such as on a play stack. */
  readonly pile: number;
  /** The pose of the card when nothing leans it. */
  readonly rest: Card3dPose;
  readonly opacity: number;
  readonly controlRef: React.Ref<Card3dControl>;
  readonly onFail: () => void;
  /**
   * Called with the pose of each picture of the card, as it is drawn, so that the card's badges and
   * borders can take the same pose in the same frame.
   */
  readonly onPose: (pose: Card3dPose) => void;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<Card3dPose>(rest);
  const target = useRef<Card3dPose>(rest);
  // The rise that the shadows show, as a fraction of the card's width. It follows `raise` at the
  // speed of the lean, so that the shadows change while the canvas slides up with its CSS
  // transition. A fraction stays right when the card changes its size, such as when it moves from a
  // hand to a play stack. A rise in pixels from a large card would lift a small card far above the
  // felt, and its shadow would need a huge texture.
  const rise = width > 0 ? raise / width : 0;
  const shownRise = useRef(rise);
  const targetRise = useRef(rise);
  targetRise.current = rise;
  const frame = useRef<number | undefined>(undefined);
  const drawArgs = useRef({
    art,
    width,
    perspective,
    pile,
    onFail,
    onPose,
  });
  drawArgs.current = {
    art,
    width,
    perspective,
    pile,
    onFail,
    onPose,
  };

  function draw() {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const args = drawArgs.current;
    const pose = current.current;
    // The badges and borders lean when the card shows its new lean.
    if (
      !drawCard3d(
        canvas,
        args.art,
        args.width,
        pose,
        args.perspective,
        args.pile,
        shownRise.current * args.width,
        () => {
          args.onPose(pose);
        },
      )
    ) {
      args.onFail();
    }
  }

  function step(last: number) {
    frame.current = requestAnimationFrame((now) => {
      // A frame's time is when the frame started, which can be before `last`. A negative time would
      // move the card away from its pose.
      const seconds = Math.min(Math.max((now - last) / 1000, 0), 0.05);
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
        Math.abs(next.rotateX - to.rotateX) < 0.05
        && Math.abs(next.rotateY - to.rotateY) < 0.05
        && Math.abs(next.lift - to.lift) < 0.1
        && Math.abs(nextRise - toRise) < 0.001;
      current.current = done ? to : next;
      shownRise.current = done ? toRise : nextRise;
      draw();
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
      // A card that already has the pose does not draw again.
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

  useLayoutEffect(draw, [art.key, width, perspective, pile]);
  const stepRef = useRef(step);
  stepRef.current = step;
  useLayoutEffect(() => {
    if (frame.current === undefined && shownRise.current !== rise) {
      stepRef.current(performance.now());
    }
  }, [rise]);
  useEffect(() => onBackLoaded(draw), []);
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

  const margin = width * CARD_3D_MARGIN_PER_WIDTH;
  return (
    <canvas
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:transition-[translate] tw:duration-200 tw:ease-out"
      ref={canvasRef}
      style={{
        left: -margin,
        top: -margin,
        width: width + 2 * margin,
        height: width * CARD_HEIGHT_PER_WIDTH + 2 * margin,
        translate: `0 ${-raise}px`,
        opacity,
      }}
    />
  );
}
