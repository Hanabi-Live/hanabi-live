import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getOpacityFadeStyle } from "@hanabi-live/client-core/FadeLayer.tsx";
import { measure } from "@hanabi-live/client-core/screenScale.ts";
import type { CardOrder } from "@hanabi-live/game";
import type { RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { useFade } from "./motion.ts";
import { DROP_ZONE_CLASS, WELL_SHADOW_CLASS } from "./surfaces.ts";

/**
 * How long the boxes take to fade in when the player picks up a card, and to fade out when the drag
 * ends.
 */
const DROP_ZONE_FADE_MILLISECONDS = 200;

/**
 * The class of an element whose opacity changes as fast as the boxes fade. Give it
 * `DROP_ZONE_FADE_STYLE` too. The "Reduced motion" setting leaves out the fade.
 */
export function getDropZoneFadeClass(reducedMotion: boolean): string {
  return reducedMotion ? "" : "tw:transition-opacity tw:ease-out";
}

/** The style of an element with the class from `getDropZoneFadeClass`. */
export const DROP_ZONE_FADE_STYLE = {
  transitionDuration: `${DROP_ZONE_FADE_MILLISECONDS}ms`,
} as const satisfies React.CSSProperties;

/**
 * The look of a drop target, which changes while the player drags a card. A target that cannot take
 * the card is "unavailable", and "blocked" while the card is over it.
 */
export type ZoneState =
  "idle" | "available" | "hovered" | "unavailable" | "blocked";

export function isRefusing(state: ZoneState): boolean {
  return state === "unavailable" || state === "blocked";
}

interface ZoneLabelProps {
  readonly state: ZoneState;
  readonly text: string;

  /** The text while the target cannot take the card. It is `text` when it is not given. */
  readonly unavailableText?: string;
}

/**
 * The label of a drop target while the player drags a card. It fades in and out with the dark boxes
 * (see "DropZones.tsx"). While the card is over the target, it is in the color of clues, or red
 * when the target cannot take the card.
 */
export function ZoneLabel(
  props: ZoneLabelProps,
): React.JSX.Element | undefined {
  return props.state === "idle" ? undefined : <ShownZoneLabel {...props} />;
}

function ShownZoneLabel({
  state,
  text,
  unavailableText = text,
}: ZoneLabelProps): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  // A label shows only while the viewer drags a card.
  useFade(ref, {
    reducedMotion,
    fadesIn: true,
    milliseconds: DROP_ZONE_FADE_MILLISECONDS,
  });
  // The color is a layer that fades in and out. Only its opacity animates, never a color. The text
  // is white on the dark red, as on the clue count's badge with no clues.
  const lit = state === "hovered" || state === "blocked";
  return (
    <span
      className={`tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-1/2 tw:z-20 tw:isolate tw:-translate-1/2 tw:rounded-full tw:border-2 tw:border-black tw:bg-game-text tw:px-3.5 tw:py-1.5 tw:text-center tw:font-bold tw:whitespace-nowrap tw:shadow-lg ${state === "blocked" ? "tw:text-white" : "tw:text-card-ink"}`}
      ref={ref}
    >
      <span
        aria-hidden="true"
        className={`tw:absolute tw:inset-0 tw:-z-10 tw:rounded-[inherit] ${isRefusing(state) ? "tw:bg-critical" : "tw:bg-clue"}`}
        style={getOpacityFadeStyle(lit, reducedMotion)}
      />
      {isRefusing(state) ? unavailableText : text}
    </span>
  );
}

/**
 * The area that the boxes split. It is not a stacking context, so that each box is in front of or
 * behind the other parts of the screen on its own.
 */
const ZONE_AREA_CLASS = "tw:pointer-events-none tw:absolute tw:inset-0";

const ZONE_BOX_CLASS = "tw:pointer-events-none tw:absolute";

/** The column beside the discard box, which must be in front of it. */
export const DISCARD_COLUMN_CLASS = "tw:z-2";

/** The space between each box and the hands, in CSS pixels. A card dropped there goes back. */
const HANDS_MARGIN = 16;

/**
 * The ring of the box under the held card, in the color of clues. It is a layer of its own, so that
 * it fades in and out as the card moves between the boxes. The shadow of the box's top edge falls
 * on it. At max clues, only the discard pile itself has the red border.
 */
function ZoneLayers({
  state,
}: {
  readonly state: ZoneState;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const shown = state === "hovered";
  return (
    <>
      <span
        className="tw:absolute tw:inset-0 tw:rounded-[inherit] tw:inset-ring-3 tw:inset-ring-clue"
        style={getOpacityFadeStyle(shown, reducedMotion)}
      />
      <span
        className={`tw:absolute tw:inset-0 tw:rounded-[inherit] ${WELL_SHADOW_CLASS}`}
      />
    </>
  );
}

/** Where a box is in the area, in CSS pixels. */
interface ZoneBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface ZoneBoxes {
  readonly play: ZoneBox;
  readonly discard: ZoneBox;
}

/**
 * The two dark boxes that show while the player drags a card: everything to the left of the hands
 * plays the card, and everything to the right discards it, including the chat. In the phone layout,
 * where the columns stack, everything above the hand of the card plays it, and everything below
 * discards it. A player who aims for the play stacks or the discard pile and misses still gets the
 * move that they meant. Each box is the area where a drop counts (see "useCardDrag.ts"), so the
 * player sees exactly where the card can go. The space between a box and the hands, and the hands,
 * put the card back. The boxes fade in and out, except with "Reduced motion".
 *
 * The boxes are behind the columns, from the top of the screen to the bar at the bottom. They need
 * a positioned parent that holds the columns and the chat, and they come before the columns, which
 * are positioned too. The discard box is in front of the chat, and the column beside it must be in
 * front of the discard box (see "DISCARD_COLUMN_CLASS"). When the chat covers the table, the
 * discard box is in front of it too.
 */
export function DropZones({
  handsElement,
  heldCard,
  phoneLayout,
  playState,
  discardState,
  playZoneRef,
  discardZoneRef,
  chatCoversTable,
}: {
  readonly handsElement: HTMLElement | null;

  /** The card that the player drags. */
  readonly heldCard: CardOrder | undefined;

  /** Whether the screen has the phone layout, where the columns stack. */
  readonly phoneLayout: boolean;
  readonly playState: ZoneState;
  readonly discardState: ZoneState;
  readonly playZoneRef: RefObject<HTMLElement | null>;
  readonly discardZoneRef: RefObject<HTMLElement | null>;

  /** Whether the open chat covers the table. */
  readonly chatCoversTable: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const dragging = playState !== "idle";

  // The boxes stay while they fade out after the drag ends.
  const [boxes, setBoxes] = useState<ZoneBoxes>();
  const areaRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!dragging) {
      if (reducedMotion) {
        setBoxes(undefined);
      }
      return undefined;
    }

    // The screen can change size during a drag, such as when a phone turns.
    function update() {
      setBoxes(
        measureBoxes(areaRef.current, handsElement, heldCard, phoneLayout),
      );
    }
    update();
    const observer = new ResizeObserver(update);
    if (areaRef.current !== null) {
      observer.observe(areaRef.current);
    }
    if (handsElement !== null) {
      observer.observe(handsElement);
    }
    return () => {
      observer.disconnect();
    };
  }, [dragging, handsElement, heldCard, phoneLayout, reducedMotion]);

  if (boxes === undefined) {
    return <div className={ZONE_AREA_CLASS} ref={areaRef} />;
  }

  // In the phone layout, the discard box is behind the other hands and the discard pile, as the
  // play box is behind the play stacks.
  let discardLayerClass = phoneLayout ? "" : "tw:z-1";
  if (chatCoversTable) {
    discardLayerClass = "tw:z-30";
  }
  const discardBoxClass = `${discardLayerClass} ${phoneLayout ? "tw:rounded-t-game-panel" : "tw:rounded-l-game-panel"}`;

  // While the boxes fade out, neither has a ring. Without the fade, they come and go at once.
  const fadeClass = `${getDropZoneFadeClass(reducedMotion)} ${
    reducedMotion
      ? ""
      : `tw:starting:opacity-0 ${dragging ? "" : "tw:opacity-0"}`
  }`;

  return (
    <div className={ZONE_AREA_CLASS} ref={areaRef}>
      <div
        aria-hidden="true"
        className={`${ZONE_BOX_CLASS} ${phoneLayout ? "tw:rounded-b-game-panel" : "tw:rounded-r-game-panel"} ${DROP_ZONE_CLASS} ${fadeClass}`}
        onTransitionEnd={(event) => {
          if (!dragging && event.target === event.currentTarget) {
            setBoxes(undefined);
          }
        }}
        ref={zoneRef(playZoneRef)}
        style={{
          ...boxes.play,
          ...DROP_ZONE_FADE_STYLE,
        }}
      >
        <ZoneLayers state={playState} />
      </div>
      <div
        aria-hidden="true"
        className={`${ZONE_BOX_CLASS} ${discardBoxClass} ${DROP_ZONE_CLASS} ${fadeClass}`}
        ref={zoneRef(discardZoneRef)}
        style={{
          ...boxes.discard,
          ...DROP_ZONE_FADE_STYLE,
        }}
      >
        <ZoneLayers state={discardState} />
      </div>
    </div>
  );
}

/** Returns a callback ref that gives a box to the drag, which drops the card where it is. */
function zoneRef(
  ref: RefObject<HTMLElement | null>,
): (element: HTMLElement | null) => () => void {
  return (element) => {
    ref.current = element;
    return () => {
      ref.current = null;
    };
  };
}

/**
 * Splits the area at the boxes of the hands, not at the space for the clue rail beside them. In the
 * phone layout, it splits the area above and below the hand of the held card instead. The last card
 * of the deck is in no hand, so the area splits at the first hand.
 */
function measureBoxes(
  area: HTMLElement | null,
  handsElement: HTMLElement | null,
  heldCard: CardOrder | undefined,
  phoneLayout: boolean,
): ZoneBoxes | undefined {
  if (area === null || handsElement === null) {
    return undefined;
  }

  const handElements = [...handsElement.querySelectorAll("[data-hand]")];
  if (handElements.length === 0) {
    return undefined;
  }
  const areaRect = measure(area);
  const width = area.clientWidth;
  const height = area.clientHeight;

  if (phoneLayout) {
    const heldHand = handElements.find((hand) =>
      [...hand.querySelectorAll<HTMLElement>("[data-card-order]")].some(
        (card) => card.dataset["cardOrder"] === String(heldCard),
      ),
    );
    const hand = measure(heldHand ?? handElements[0]!);
    const discardTop = hand.bottom - areaRect.top + HANDS_MARGIN;
    return {
      play: {
        left: 0,
        top: 0,
        width,
        height: Math.max(hand.top - areaRect.top - HANDS_MARGIN, 0),
      },
      discard: {
        left: 0,
        top: discardTop,
        width,
        height: Math.max(height - discardTop, 0),
      },
    };
  }

  const hands = handElements.map((hand) => measure(hand));
  const handsLeft = Math.min(...hands.map((hand) => hand.left)) - areaRect.left;
  const handsRight =
    Math.max(...hands.map((hand) => hand.right)) - areaRect.left;
  const discardLeft = handsRight + HANDS_MARGIN;
  return {
    play: {
      left: 0,
      top: 0,
      width: Math.max(handsLeft - HANDS_MARGIN, 0),
      height,
    },
    discard: {
      left: discardLeft,
      top: 0,
      width: Math.max(width - discardLeft, 0),
      height,
    },
  };
}
