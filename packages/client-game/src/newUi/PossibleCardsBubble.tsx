// The bubble of the cards that a card can still be, which opens over the card.

import { getCardCornerRadius } from "@hanabi-live/client-core/cardArt/constants.ts";
import { getRankLabel } from "@hanabi-live/client-core/constants.ts";
import {
  isReducedMotion,
  useReducedMotion,
} from "@hanabi-live/client-core/fade.ts";
import { getFadeTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import { getScreenScale } from "@hanabi-live/client-core/screenScale.ts";
import {
  ARROW_SIZE_IN_PIXELS,
  CLOSE_DURATION_IN_MILLISECONDS,
  SLIDE_IN_PIXELS,
} from "@hanabi-live/client-core/Tooltip.ts";
import { getVisibleEdge } from "@hanabi-live/client-core/visibleEdge.ts";
import type { CardOrder, Rank, SuitIndex, Variant } from "@hanabi-live/game";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getCardSelector } from "./arrowAnchor.ts";
import { getFaceColors, useColorblindMode } from "./cardFace.ts";
import { fadeOutCopy, OPEN_FADE } from "./motion.ts";
import {
  rankColumns,
  RULED_OUT_OPACITY,
  SeenSlash,
  SuitChip,
} from "./PossibleCards.tsx";
import type { PossibleCardsView } from "./viewTypes.ts";

/**
 * The sizes in the bubble of possible cards, as fractions of the width of the card that it is for.
 */
const POSSIBLE_CARDS = {
  /** A small card in the bubble. */
  cardWidth: 0.3,
  cardHeight: 0.4,
  /** The rank on a small card. */
  font: 0.27,
  /** The cell of a suit's pip at the start of a row. */
  pip: 0.36,
  /** The space between small cards. */
  gap: 0.05,
  padding: 0.12,
  /**
   * The width of the icon in the corner of a card that the card cannot be. The two cards are
   * narrower than the note, since they are taller than they are wide.
   */
  removedIcon: {
    seen: 0.09,
    note: 0.1,
  },
} as const;

/**
 * The pointer that points from the bubble of possible cards at the card, in the window's pixels. It
 * is the same size as the arrow of a tooltip, such as a card's note, at every card size.
 */
const POSSIBLE_CARDS_POINTER = {
  width: 2 * ARROW_SIZE_IN_PIXELS,
  height: ARROW_SIZE_IN_PIXELS,
} as const;

/** The outline of the bubble of possible cards and of its pointer, in pixels. */
const POSSIBLE_CARDS_OUTLINE = 1;

/**
 * The shadow of the bubble of possible cards and of its pointer: a tight shadow that marks the
 * edge, and a wide one that lifts the bubble off the table.
 */
const POSSIBLE_CARDS_SHADOW =
  "drop-shadow(0 2px 3px rgb(0 0 0 / 55%)) drop-shadow(0 10px 24px rgb(0 0 0 / 60%))";

/** The color of the outline of the bubble of possible cards and of its pointer. */
const POSSIBLE_CARDS_OUTLINE_COLOR = "rgb(0 0 0 / 45%)";

/**
 * How far the pointer reaches into the bubble, past the bubble's outline, in pixels. It covers the
 * outline where the two shapes meet, so that one outline goes around both. It reaches further than
 * the outline, since the scale of the screen can round the outline to the next pixel.
 */
const POSSIBLE_CARDS_POINTER_OVERLAP = 2;

/** The least space between the bubble of possible cards and the edge of the window, in pixels. */
const POSSIBLE_CARDS_WINDOW_MARGIN = 8;

/**
 * The least width of the card that the bubble of possible cards is sized for, in the window's
 * pixels. With small cards, as in the phone layout, the bubble is still easy to read.
 */
const POSSIBLE_CARDS_MIN_UNIT = 90;

/**
 * The size and the corners of a small card in the bubble of possible cards, from the width of the
 * card that the bubble is for. Its corners are rounder than a card's, so that they show at its
 * size.
 */
function getSmallCardBox(unit: number): React.CSSProperties {
  const width = unit * POSSIBLE_CARDS.cardWidth;
  return {
    width,
    height: unit * POSSIBLE_CARDS.cardHeight,
    borderRadius: getCardCornerRadius(width) * 2,
  };
}

/** A small card in the bubble of possible cards: a card face of the suit's color with the rank. */
function PossibleCard({
  variant,
  suitIndex,
  rank,
  unit,
}: {
  readonly variant: Variant;
  readonly suitIndex: SuitIndex;
  readonly rank: Rank;
  /** The width of the card that the bubble is for, in the window's pixels. */
  readonly unit: number;
}): React.JSX.Element {
  const colorblindMode = useColorblindMode();
  const suit = variant.suits[suitIndex];
  const faceColors = getFaceColors(variant, suit, rank, colorblindMode);
  return (
    <span
      className={`tw:flex tw:items-center tw:justify-center tw:font-extrabold tw:leading-none tw:ring-1 tw:ring-black/45 ${faceColors.className}`}
      data-possible-card
      style={{
        ...getSmallCardBox(unit),
        background: faceColors.background,
        color: faceColors.ink,
        fontSize: unit * POSSIBLE_CARDS.font,
      }}
    >
      {getRankLabel(rank)}
    </span>
  );
}

/**
 * A card that the clues allow, but that the card cannot be: a faded small card with an icon in its
 * corner that says what ruled it out. It also has a slash when the holder sees every copy of it, as
 * a suit or a rank on the card does.
 */
function RemovedCard({
  by,
  unit,
  ...cardProps
}: {
  readonly by: "seen" | "note";
  readonly variant: Variant;
  readonly suitIndex: SuitIndex;
  readonly rank: Rank;
  readonly unit: number;
}): React.JSX.Element {
  const icon = unit * POSSIBLE_CARDS.removedIcon[by];
  return (
    <span className="tw:relative tw:flex tw:items-center tw:justify-center">
      <span className="tw:block" style={{ opacity: RULED_OUT_OPACITY }}>
        <PossibleCard unit={unit} {...cardProps} />
      </span>
      <SeenSlash by={by} kind="suit" size={unit * POSSIBLE_CARDS.cardWidth} />
      {/* The icon's edges meet the card's edges, so that it never covers the next card. */}
      <span
        className="tw:absolute tw:right-0 tw:bottom-0"
        style={{ opacity: REMOVED_BY_ICON_OPACITY }}
      >
        <RemovedByIcon by={by} size={icon} />
      </span>
    </span>
  );
}

/** How opaque the icon on a card that the card cannot be is. It fades less than the card. */
const REMOVED_BY_ICON_OPACITY = 0.66;

/** The width of the outline of the icons, in their drawing's units. */
const REMOVED_BY_ICON_STROKE = 9;

/**
 * The box around each icon's shape and its outline, in its drawing's units. The icon is drawn in
 * this box, so that the shape touches the edges of the icon.
 */
const REMOVED_BY_ICON_BOUNDS = {
  // The back card's corner is at x 10 and y 6, and the front card's corner is at x 86 and y 94.
  seen: {
    left: 10 - REMOVED_BY_ICON_STROKE / 2,
    top: 6 - REMOVED_BY_ICON_STROKE / 2,
    right: 86 + REMOVED_BY_ICON_STROKE / 2,
    bottom: 94 + REMOVED_BY_ICON_STROKE / 2,
  },
  note: {
    left: 8 - REMOVED_BY_ICON_STROKE / 2,
    top: 8 - REMOVED_BY_ICON_STROKE / 2,
    right: 92 + REMOVED_BY_ICON_STROKE / 2,
    bottom: 92 + REMOVED_BY_ICON_STROKE / 2,
  },
} as const;

/**
 * Two stacked cards when the holder sees every copy of the card elsewhere, or a note for the note
 * on the card. It is `size` wide, and as tall as its shape. (It is not an eye, since an eye already
 * means spectators and a player's view of a hand.)
 */
function RemovedByIcon({
  by,
  size,
}: {
  readonly by: "seen" | "note";
  readonly size: number;
}): React.JSX.Element {
  const bounds = REMOVED_BY_ICON_BOUNDS[by];
  const boxWidth = bounds.right - bounds.left;
  const boxHeight = bounds.bottom - bounds.top;
  return (
    <svg
      aria-hidden="true"
      className="tw:block"
      height={(size * boxHeight) / boxWidth}
      viewBox={`${bounds.left} ${bounds.top} ${boxWidth} ${boxHeight}`}
      width={size}
    >
      {by === "seen" ? (
        <>
          <rect
            className="tw:fill-card-unknown tw:stroke-card-ink"
            height={66}
            rx={6}
            strokeWidth={REMOVED_BY_ICON_STROKE}
            width={50}
            x={10}
            y={6}
          />
          <rect
            className="tw:fill-white tw:stroke-card-ink"
            height={66}
            rx={6}
            strokeWidth={REMOVED_BY_ICON_STROKE}
            width={50}
            x={36}
            y={28}
          />
        </>
      ) : (
        <>
          <path
            className="tw:fill-card-note tw:stroke-card-ink"
            d="M 8 8 H 92 V 68 L 68 92 H 8 Z"
            strokeLinejoin="round"
            strokeWidth={REMOVED_BY_ICON_STROKE}
          />
          <path
            className="tw:stroke-card-ink/70"
            d="M 26 34 H 74 M 26 56 H 58"
            strokeLinecap="round"
            strokeWidth={11}
          />
        </>
      )}
    </svg>
  );
}

/** An empty place in the bubble of possible cards, for a card that this card cannot be. */
function ImpossibleCard({
  unit,
}: {
  readonly unit: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:box-border tw:border tw:border-dashed tw:border-card-ink/25"
      style={getSmallCardBox(unit)}
    />
  );
}

interface PossibleCardsBubbleProps {
  readonly variant: Variant;
  readonly bubble: PossibleCardsView;
  /**
   * The width of a card that the bubble is sized for, in the game screen's pixels, when it is not
   * the width of the anchor. The deck is smaller than a card in a hand, but its bubble is as large.
   */
  readonly cardWidth?: number;
}

/**
 * Every card that a card can be, in a bubble beside it while the viewer holds the pointer down on
 * it or holds Space over it. It is a grid with a row for each suit that the card can be and a
 * column for every rank of the variant, so that each rank is always in the same column. A card that
 * this card cannot be leaves an empty place.
 *
 * Like a tooltip, the bubble fades in as it slides toward the card, and it fades out when it
 * closes, except with the "Reduced motion" setting.
 */
export function PossibleCardsBubble({
  open,
  anchor,
  bubble,
  ...props
}: Omit<PossibleCardsBubbleProps, "bubble"> & {
  readonly open: boolean;
  /** The element that the bubble points at. */
  readonly anchor: HTMLElement | null | undefined;
  /**
   * The cards to show. A card loses them when it stops showing its holder's view, such as when the
   * viewer lets go of Space.
   */
  readonly bubble: PossibleCardsView | undefined;
}): React.ReactNode {
  const shownNow =
    open && bubble !== undefined && anchor !== null && anchor !== undefined
      ? {
          bubble,
          anchor,
        }
      : undefined;

  // The bubble stays on the page while it fades out, with what it showed last.
  const [lastShown, setLastShown] = useState(shownNow);
  const [closing, setClosing] = useState(false);
  if (
    shownNow !== undefined
    && (shownNow.bubble !== lastShown?.bubble
      || shownNow.anchor !== lastShown.anchor)
  ) {
    setLastShown(shownNow);
  }
  const isShown = shownNow !== undefined;
  const [wasShown, setWasShown] = useState(isShown);
  // The "Reduced motion" setting leaves out the fades, so the bubble goes at once.
  const reducedMotion = useReducedMotion();
  if (isShown !== wasShown) {
    setWasShown(isShown);
    setClosing(!isShown && !reducedMotion);
  }
  useEffect(() => {
    if (!closing) {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setClosing(false);
    }, CLOSE_DURATION_IN_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [closing]);

  const shown = shownNow ?? (closing ? lastShown : undefined);
  return shown === undefined
    ? null
    : createPortal(
        <PossibleCardsGrid
          anchor={shown.anchor}
          bubble={shown.bubble}
          closing={shownNow === undefined}
          {...props}
        />,
        document.body,
      );
}

/**
 * The copy of an open bubble that went, and the frame in which it went. A bubble that opens in the
 * same frame takes its place without a fade.
 */
let removedOpenBubble:
  | {
      readonly time: NonNullable<AnimationTimeline["currentTime"]>;
      readonly copy: HTMLElement;
    }
  | undefined;

/**
 * The hand of a card, or of the card that the player holds, which is drawn outside of its hand (see
 * "HeldCardGhost.tsx").
 */
function getHandOf(anchor: HTMLElement): Element | undefined {
  const hand = anchor.closest("[data-hand]");
  if (hand !== null) {
    return hand;
  }
  const order =
    anchor.closest<HTMLElement>("[data-held-card]")?.dataset["heldCard"];
  return order === undefined
    ? undefined
    : (document
        .querySelector(
          `[data-hand] ${getCardSelector(Number(order) as CardOrder)}`,
        )
        ?.closest("[data-hand]") ?? undefined);
}

/** Whether the bubbles of a hand's cards go below the hand, where it has more room. */
function isHandBubbleBelow(hand: DOMRect): boolean {
  return window.innerHeight - hand.bottom >= hand.top;
}

/** The open bubble of possible cards of each card face, which other tooltips keep clear of. */
const openBubbles = new WeakMap<Element, HTMLElement>();

/** The bubble of possible cards that a card face has open, if any. */
export function getOpenPossibleCards(face: Element): HTMLElement | undefined {
  return openBubbles.get(face);
}

/** Whether the bubble of possible cards of a card in a hand goes below the card. */
export function isHandCardBubbleBelow(card: HTMLElement): boolean {
  const hand = getHandOf(card);
  return hand === undefined || isHandBubbleBelow(hand.getBoundingClientRect());
}

/**
 * The least room that a bubble has beside the cards of any hand, on the side that the hand puts its
 * bubbles, in the window's pixels.
 */
function getHandsRoom(offset: number): number {
  let least = Infinity;
  for (const hand of document.querySelectorAll("[data-hand]")) {
    const card = hand
      .querySelector("[data-card-place]")
      ?.getBoundingClientRect();
    // A hand that is not on the screen, such as one that the page is scrolled away from, has no
    // bubble to fit.
    if (
      card === undefined
      || card.height === 0
      || card.top < 0
      || card.bottom > window.innerHeight
    ) {
      continue;
    }
    const room = isHandBubbleBelow(hand.getBoundingClientRect())
      ? window.innerHeight - POSSIBLE_CARDS_WINDOW_MARGIN - card.bottom - offset
      : card.top - offset - POSSIBLE_CARDS_WINDOW_MARGIN;
    least = Math.min(least, room);
  }
  return least;
}

function measureAnchor(anchor: HTMLElement) {
  return {
    anchor,
    rect: anchor.getBoundingClientRect(),
  };
}

function PossibleCardsGrid({
  variant,
  bubble,
  cardWidth,
  anchor,
  closing,
}: PossibleCardsBubbleProps & {
  readonly anchor: HTMLElement;
  readonly closing: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (closing || element === null) {
      return undefined;
    }

    openBubbles.set(anchor, element);
    return () => {
      if (openBubbles.get(anchor) === element) {
        openBubbles.delete(anchor);
      }
    };
  }, [anchor, closing]);
  const [position, setPosition] = useState<{
    readonly left: number;
    readonly top: number;
    /** The side of the card that the bubble is on. */
    readonly side: "below" | "above";
    /** Where the tip of the pointer is, from the left edge of the bubble. */
    readonly pointerX: number;
    /** How much smaller the bubble is drawn, so that it fits in the window. */
    readonly scale: number;
  }>();

  // Where the card is. The bubble is outside of the zoomed game screen, so it is measured in the
  // window's pixels. It is not measured on every render: in Safari, a card that is moving is in a
  // new place each time that it is measured, even in the same frame. The bubble would then take its
  // place again without end.
  const [measured, setMeasured] = useState(() => measureAnchor(anchor));
  let { rect: anchorRect } = measured;
  if (measured.anchor !== anchor) {
    const newMeasured = measureAnchor(anchor);
    setMeasured(newMeasured);
    anchorRect = newMeasured.rect;
  }

  // The card can still move after the bubble opens, such as when it lifts under the pointer. The
  // bubble follows it once per frame, so that the pointer stays on the card.
  useEffect(() => {
    let frame = requestAnimationFrame(function follow() {
      const newMeasured = measureAnchor(anchor);
      const { rect } = newMeasured;
      if (
        rect.top !== anchorRect.top
        || rect.left !== anchorRect.left
        || rect.width !== anchorRect.width
      ) {
        setMeasured(newMeasured);
      }
      frame = requestAnimationFrame(follow);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [anchor, anchorRect]);
  const unit = Math.max(
    cardWidth === undefined ? anchorRect.width : cardWidth * getScreenScale(),
    POSSIBLE_CARDS_MIN_UNIT,
  );
  const radius = getCardCornerRadius(unit) * 2;

  // The bubble goes below the card. It goes above the card when only that side has room. When
  // neither side has room, it goes on the side with more room, and it is drawn smaller so that it
  // fits. It is also drawn smaller when it is wider than the window. The pointer points at the
  // middle of the card, even when the edge of the window moves the bubble to one side. A card in a
  // hand uses the side of the hand with more room instead. Then the bubbles of all the cards in a
  // hand are on the same side, so that the viewer knows where to look as they go from one card to
  // the next. The bubbles of all the hands are drawn as small as the one in the hand with the least
  // room, so that they are all the same size.
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }

    // The sizes before the bubble is scaled.
    const { offsetHeight: height, offsetWidth: width } = element;
    const offset =
      getVisibleEdge(anchor)
      + POSSIBLE_CARDS_POINTER.height
      + POSSIBLE_CARDS_OUTLINE;
    const below = anchorRect.bottom + offset;
    const roomBelow = window.innerHeight - POSSIBLE_CARDS_WINDOW_MARGIN - below;
    const roomAbove = anchorRect.top - offset - POSSIBLE_CARDS_WINDOW_MARGIN;
    const handElement = getHandOf(anchor);
    const hand = handElement?.getBoundingClientRect();
    const isBelow =
      hand === undefined
        ? height <= roomBelow || (height > roomAbove && roomBelow >= roomAbove)
        : isHandBubbleBelow(hand);
    const side = isBelow ? "below" : "above";
    const room = side === "below" ? roomBelow : roomAbove;
    const roomAcross = window.innerWidth - 2 * POSSIBLE_CARDS_WINDOW_MARGIN;
    const scale = Math.min(
      1,
      room / height,
      roomAcross / width,
      handElement === undefined ? 1 : getHandsRoom(offset) / height,
    );
    // The bubble is hidden when its side has no room, such as for a moment while the window
    // shrinks. Otherwise, a negative scale would draw it mirrored.
    if (scale <= 0) {
      setPosition(undefined);
      return;
    }

    const middle = anchorRect.left + anchorRect.width / 2;
    const left = Math.min(
      Math.max(middle - (width * scale) / 2, POSSIBLE_CARDS_WINDOW_MARGIN),
      window.innerWidth - width * scale - POSSIBLE_CARDS_WINDOW_MARGIN,
    );
    const halfPointer = POSSIBLE_CARDS_POINTER.width / 2 / scale;
    setPosition({
      left,
      // The bubble is scaled from the edge that faces the card, so that edge stays in place.
      top: side === "below" ? below : anchorRect.top - offset - height,
      side,
      pointerX: Math.min(
        Math.max((middle - left) / scale, radius + halfPointer),
        width - radius - halfPointer,
      ),
      scale,
    });
  }, [
    anchor,
    anchorRect.bottom,
    anchorRect.left,
    anchorRect.top,
    anchorRect.width,
    radius,
    // A clue can rule out a suit while the bubble is open. The bubble then has fewer rows, so it
    // takes its place again.
    bubble.suits.length,
  ]);

  // The bubble sits a little away from the card while it is closed, as a tooltip does. It slides in
  // from there when it first shows, and back out when it closes.
  const side = position?.side;
  const closedOffset = `0 ${side === "above" ? -SLIDE_IN_PIXELS : SLIDE_IN_PIXELS}px`;
  const fadedIn = useRef(false);
  useLayoutEffect(() => {
    const element = ref.current;
    // A bubble that closes before it shows, such as on a card that missed the pointer leaving it,
    // stays hidden.
    if (
      closing
      || side === undefined
      || element === null
      || fadedIn.current
      || isReducedMotion()
    ) {
      return;
    }
    fadedIn.current = true;
    // A bubble that takes the place of one that was open, such as on the card that the player picks
    // up, shows at once.
    const removed = removedOpenBubble;
    removedOpenBubble = undefined;
    if (
      removed !== undefined
      && removed.time === document.timeline.currentTime
    ) {
      removed.copy.remove();
      return;
    }
    element.animate(
      [
        {
          opacity: 0,
          translate: closedOffset,
        },
        {
          opacity: 1,
          translate: "0 0",
        },
      ],
      OPEN_FADE,
    );
  }, [side, closedOffset, closing]);

  // A bubble that goes while it shows or fades out, such as with the card that the player lets go
  // of, fades out from where it is (see `fadeOutCopy`).
  const closingRef = useRef(closing);
  closingRef.current = closing;
  const closedOffsetRef = useRef(closedOffset);
  closedOffsetRef.current = closedOffset;
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element === null || isReducedMotion()) {
        return;
      }
      const style = getComputedStyle(element);
      const opacity = Number(style.opacity);
      if (!(opacity > 0) || style.visibility === "hidden") {
        return;
      }
      const copy = fadeOutCopy(
        element,
        [
          {
            opacity,
            translate: style.translate,
          },
          {
            opacity: 0,
            translate: closedOffsetRef.current,
          },
        ],
        {
          duration: CLOSE_DURATION_IN_MILLISECONDS * opacity,
          easing: "ease-in",
        },
      );
      const time = document.timeline.currentTime;
      if (time !== null && copy !== undefined && !closingRef.current) {
        removedOpenBubble = {
          time,
          copy,
        };
      }
    };
  }, []);

  const ranks = rankColumns(variant);

  // The pointer's shape, pointing up from the top edge of the bubble. It starts above the bubble's
  // outline, and reaches into the bubble to cover the outline. It is drawn larger by as much as the
  // bubble is drawn smaller, so that it keeps its size.
  const pointerScale = position?.scale ?? 1;
  const pointerWidth = POSSIBLE_CARDS_POINTER.width / pointerScale;
  const pointerHeight = POSSIBLE_CARDS_POINTER.height / pointerScale;
  const pointerBottom =
    pointerHeight + POSSIBLE_CARDS_OUTLINE + POSSIBLE_CARDS_POINTER_OVERLAP;
  const pointerTip = POSSIBLE_CARDS_OUTLINE / 2;

  return (
    // The shadow is on the wrapper, so that it follows the outline of the bubble and its pointer.
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:fixed tw:z-50"
      ref={ref}
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        ...(position !== undefined
          && position.scale < 1 && {
            transform: `scale(${position.scale})`,
            transformOrigin:
              position.side === "below" ? "left top" : "left bottom",
          }),
        visibility: position === undefined ? "hidden" : undefined,
        filter: POSSIBLE_CARDS_SHADOW,
        opacity: closing ? 0 : 1,
        translate: closing ? closedOffset : "0 0",
        // When the viewer opens it again while it fades out, it fades back in from where it is.
        transition: getFadeTransition(!closing, "opacity", "translate"),
      }}
    >
      <div
        className="tw:flex tw:flex-col tw:items-center tw:bg-card-unknown"
        data-possible-cards
        style={{
          gap: unit * POSSIBLE_CARDS.padding,
          padding: unit * POSSIBLE_CARDS.padding,
          borderRadius: radius,
          boxShadow: `0 0 0 ${POSSIBLE_CARDS_OUTLINE}px ${POSSIBLE_CARDS_OUTLINE_COLOR}`,
        }}
      >
        <div
          className="tw:grid tw:items-center tw:justify-items-center"
          style={{
            gridTemplateColumns: `repeat(${ranks.length + 1}, auto)`,
            gap: unit * POSSIBLE_CARDS.gap,
          }}
        >
          {bubble.suits.map((suit) => [
            <SuitChip
              cell={unit * POSSIBLE_CARDS.pip}
              key={`${suit.suitIndex}-pip`}
              pip={suit}
              variant={variant}
              width={unit / getScreenScale()}
            />,
            ...ranks.map((rank) => {
              const removed = suit.removed.find(
                (removedCard) => removedCard.rank === rank,
              );
              const key = `${suit.suitIndex}-${rank}`;
              if (removed !== undefined) {
                return (
                  <RemovedCard
                    by={removed.by}
                    key={key}
                    rank={rank}
                    suitIndex={suit.suitIndex}
                    unit={unit}
                    variant={variant}
                  />
                );
              }
              if (suit.ranks.includes(rank)) {
                return (
                  <PossibleCard
                    key={key}
                    rank={rank}
                    suitIndex={suit.suitIndex}
                    unit={unit}
                    variant={variant}
                  />
                );
              }
              return <ImpossibleCard key={key} unit={unit} />;
            }),
          ])}
        </div>
      </div>
      {position !== undefined && (
        <svg
          className="tw:absolute tw:overflow-visible"
          height={pointerBottom}
          style={{
            left: position.pointerX - pointerWidth / 2,
            ...(position.side === "below"
              ? {
                  top: -pointerHeight - POSSIBLE_CARDS_OUTLINE,
                }
              : {
                  bottom: -pointerHeight - POSSIBLE_CARDS_OUTLINE,
                  transform: "scaleY(-1)",
                }),
          }}
          width={pointerWidth}
        >
          <path
            className="tw:fill-card-unknown"
            d={`M 0 ${pointerHeight} L ${pointerWidth / 2} ${pointerTip} L ${pointerWidth} ${pointerHeight} V ${pointerBottom} H 0 Z`}
          />
          <path
            d={`M 0 ${pointerHeight + POSSIBLE_CARDS_OUTLINE / 2} L ${pointerWidth / 2} ${pointerTip} L ${pointerWidth} ${pointerHeight + POSSIBLE_CARDS_OUTLINE / 2}`}
            fill="none"
            stroke={POSSIBLE_CARDS_OUTLINE_COLOR}
            strokeLinejoin="round"
            strokeWidth={POSSIBLE_CARDS_OUTLINE}
          />
        </svg>
      )}
    </div>
  );
}
