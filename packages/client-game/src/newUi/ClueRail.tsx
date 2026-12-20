// The rail to the left of the hands that joins the giver of a clue to its receiver.

import { measure } from "@hanabi-live/client-core/screenScale.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { useLayoutEffect, useRef } from "react";
import { ClueToken } from "./ClueToken.tsx";
import type { ClueMarkerView } from "./viewTypes.ts";

/**
 * How far the rail that joins a clue's giver and receiver runs to the left of the hands, in CSS
 * pixels, when the play stacks are not beside the hands (on a narrow window, where the columns
 * stack). Otherwise, the rail runs halfway between the play stacks and the hands.
 */
const CLUE_RAIL_OFFSET = 16;

/**
 * The least space between the rail and the left edge of the window. On a narrow window, where the
 * hands reach almost to that edge, the rail moves closer to the hands to keep it.
 */
const CLUE_RAIL_WINDOW_MARGIN = 6;

/**
 * The most width of the clue token on the rail, in CSS pixels. Large cards on a narrow window have
 * large tokens, but the rail has little room beside the hands.
 */
export const CLUE_RAIL_TOKEN_MAX_SIZE = 40;

/**
 * The most width of the clue token on the rail in the phone layout, in CSS pixels. There, the room
 * left of the hands is taken from the cards, so it is kept small.
 */
export const CLUE_RAIL_PHONE_TOKEN_MAX_SIZE = 28;

/**
 * The room from the left edge of the window to the hands in the phone layout, in CSS pixels. It
 * holds the rail at its usual distance from the hands, with the token centered on it.
 */
export const PHONE_CLUE_RAIL_SPACE =
  CLUE_RAIL_WINDOW_MARGIN
  + CLUE_RAIL_PHONE_TOKEN_MAX_SIZE / 2
  + CLUE_RAIL_OFFSET;

/** The radius of the rail's corners, in CSS pixels. */
const CLUE_RAIL_CORNER = 6;

/** The width of the rail's white line, and of the ring around the giver's name. */
const CLUE_RAIL_WIDTH = 4;
export const CLUE_RING_WIDTH = 3;

/** The width of the edge around the rail and around the ring, which keeps them visible. */
export const CLUE_EDGE_WIDTH = 2;

/** The color of the rail and of the ring around the giver's name, and of the edge around them. */
export const CLUE_RAIL_COLOR = "white";
export const CLUE_EDGE_COLOR = "black";
const CLUE_EDGE_CLASS = "tw:stroke-[black]";

/**
 * The rail's arrowhead, in CSS pixels: a broad head with a notch in its back, so that it reads as
 * an arrow at a glance.
 */
const CLUE_RAIL_HEAD = {
  length: 30,
  halfHeight: 20,
  notch: 8,
} as const;

/**
 * A rail to the left of the hands, from the name of the player who gave the clue on the turn that
 * shows to the name of the player who got it, with an arrowhead at the receiver. At a crowded
 * table, it shows who clued whom at a glance. A clue token in the middle of the rail shows which
 * clue it was. It draws itself from the giver when the clue is given (see "cardMotion.ts").
 */
export function ClueRail({
  giver,
  target,
  marker,
  tokenSize,
  fadeStyle,
}: {
  readonly giver: PlayerIndex;
  readonly target: PlayerIndex;
  readonly marker: ClueMarkerView;
  readonly tokenSize: number;

  /** How the rail and its token fade out while the viewer chooses a clue. */
  readonly fadeStyle: React.CSSProperties;
}): React.JSX.Element {
  const ref = useRef<SVGSVGElement>(null);
  const tokenRef = useRef<HTMLSpanElement>(null);

  // The rail follows the names, which move when the window or the cards change size. The shapes are
  // set here instead of through state, so that they are in place before the screen's own layout
  // effect animates them.
  useLayoutEffect(() => {
    const rail = ref.current;
    const hands = rail?.parentElement;
    if (rail === null || hands === null || hands === undefined) {
      return undefined;
    }

    function place() {
      if (rail === null || hands === null || hands === undefined) {
        return;
      }

      const box = measure(hands);
      const fromChip = hands.querySelector(
        `[data-name-chip="${CSS.escape(giver.toString())}"]`,
      );
      const toChip = hands.querySelector(
        `[data-name-chip="${CSS.escape(target.toString())}"]`,
      );
      if (fromChip === null || toChip === null) {
        return;
      }
      const from = measure(fromChip);
      const to = measure(toChip);

      // The line starts on the ring around the giver's name, so that the two join into one shape:
      // the colored line meets the ring's color, and the line's edge meets the ring's edge.
      const chipX = from.left - box.left;
      const coreStartX = chipX - CLUE_RING_WIDTH + 1;
      const edgeStartX = chipX - CLUE_RING_WIDTH - CLUE_EDGE_WIDTH + 1;
      const fromY = from.top - box.top + from.height / 2;
      const toX = to.left - box.left - 3;
      const toY = to.top - box.top + to.height / 2;
      const stacksElement = document.querySelector("[data-play-stacks]");
      const stacks =
        stacksElement === null ? undefined : measure(stacksElement);
      const railX =
        stacks !== undefined && stacks.right < box.left
          ? -(box.left - stacks.right) / 2
          : // The token stays centered on the rail, so the rail leaves room for half of it.
            -Math.min(
              CLUE_RAIL_OFFSET,
              box.left - CLUE_RAIL_WINDOW_MARGIN - tokenSize / 2,
            );
      const corner = Math.min(CLUE_RAIL_CORNER, Math.abs(toY - fromY) / 2);
      const down = toY > fromY ? 1 : -1;
      // On a narrow window, the head shrinks to fit between the rail's corner and the name.
      const headScale = Math.min(
        1,
        Math.max(0, toX - railX - corner) / CLUE_RAIL_HEAD.length,
      );
      const length = CLUE_RAIL_HEAD.length * headScale;
      const halfHeight = CLUE_RAIL_HEAD.halfHeight * headScale;
      const notch = CLUE_RAIL_HEAD.notch * headScale;
      const backX = toX - length;
      const route = [
        `H ${railX + corner}`,
        `Q ${railX} ${fromY} ${railX} ${fromY + down * corner}`,
        `V ${toY - down * corner}`,
        `Q ${railX} ${toY} ${railX + corner} ${toY}`,
        `H ${backX + notch + 1}`,
      ].join(" ");
      rail
        .querySelector("[data-clue-rail-edge]")
        ?.setAttribute("d", `M ${edgeStartX} ${fromY} ${route}`);
      rail
        .querySelector("[data-clue-rail-core]")
        ?.setAttribute("d", `M ${coreStartX} ${fromY} ${route}`);
      rail
        .querySelector("[data-clue-rail-head]")
        ?.setAttribute(
          "points",
          [
            `${backX},${toY - halfHeight}`,
            `${toX},${toY}`,
            `${backX},${toY + halfHeight}`,
            `${backX + notch},${toY}`,
          ].join(" "),
        );

      // The token's disc is centered on the middle of the rail's vertical part. Near the left edge
      // of the window, it moves right to stay in view.
      const token = tokenRef.current;
      if (token === null) {
        return;
      }
      const tokenX = Math.max(
        railX - tokenSize / 2,
        CLUE_RAIL_WINDOW_MARGIN - box.left,
      );
      token.style.left = `${tokenX}px`;
      token.style.top = `${(fromY + toY) / 2 - tokenSize / 2}px`;
    }

    // While a name slides, the rail follows it on each frame.
    let frame: number | undefined;
    function follow() {
      place();
      frame =
        hands !== null && hands !== undefined && isNameSliding(hands)
          ? requestAnimationFrame(follow)
          : undefined;
    }

    function onTransitionRun() {
      if (frame === undefined) {
        follow();
      }
    }

    follow();
    const observer = new ResizeObserver(place);
    observer.observe(hands);
    hands.addEventListener("transitionrun", onTransitionRun);
    return () => {
      observer.disconnect();
      hands.removeEventListener("transitionrun", onTransitionRun);
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  });

  const rail = (
    <svg
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:z-10 tw:size-full tw:overflow-visible"
      ref={ref}
      style={fadeStyle}
    >
      {/* The rail is white for every clue, since its token shows the clue. The dark edge keeps it
          visible on the table. */}
      <path
        className={CLUE_EDGE_CLASS}
        data-clue-rail-edge
        data-clue-rail-line
        fill="none"
        pathLength={1}
        strokeDasharray={1}
        strokeWidth={CLUE_RAIL_WIDTH + 2 * CLUE_EDGE_WIDTH}
      />
      <path
        data-clue-rail-core
        data-clue-rail-line
        fill="none"
        pathLength={1}
        stroke={CLUE_RAIL_COLOR}
        strokeDasharray={1}
        strokeWidth={CLUE_RAIL_WIDTH}
      />
      {/* The arrowhead grows from its own center when it pops in. */}
      <polygon
        className={`${CLUE_EDGE_CLASS} tw:origin-center tw:[transform-box:fill-box]`}
        data-clue-rail-head
        fill={CLUE_RAIL_COLOR}
        strokeLinejoin="round"
        strokeWidth={CLUE_EDGE_WIDTH}
      />
    </svg>
  );

  return (
    <>
      {rail}
      <span
        aria-hidden="true"
        className="tw:pointer-events-none tw:absolute tw:z-10"
        data-clue-rail-token
        ref={tokenRef}
        style={{
          ...fadeStyle,
          width: tokenSize,
          height: tokenSize,
        }}
      >
        <ClueToken marker={marker} size={tokenSize} />
      </span>
    </>
  );
}

/** Returns whether a name in the hands slides (see `useNameSlide` in "Hands.tsx"). */
function isNameSliding(hands: Element): boolean {
  return hands
    .getAnimations({ subtree: true })
    .some(
      (animation) =>
        animation instanceof CSSTransition
        && animation.transitionProperty === "transform"
        && animation.effect instanceof KeyframeEffect
        && animation.effect.target?.hasAttribute("data-name-slide") === true,
    );
}
