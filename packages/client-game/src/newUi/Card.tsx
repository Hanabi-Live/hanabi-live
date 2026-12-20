import {
  CARD_HEIGHT_PER_WIDTH,
  CARD_W,
  FACE_BORDER_PERCENT,
  getCardCornerRadius,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import type { Rank, Suit, SuitIndex, Variant, StackDirection } from "@hanabi-live/game";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  UNKNOWN_SUIT_ABBREVIATION,
  getSuitAbbreviationForVariant,
  getSuitAbbreviations,
} from "../abbreviations.ts";
import { getDeceptiveRank } from "../rankLabelColors.ts";
import { showsInvertedSign } from "../variantDrawing.ts";
import type { Card3dArt, Card3dPose } from "./card3d.ts";
import { CARD_3D_EDGE_PER_WIDTH, resolveColor } from "./card3d.ts";
import type { Card3dControl } from "./Card3d.tsx";
import { CARD_RISE_CLASS, CARD_RISE_TIMING_CLASS, Card3d } from "./Card3d.tsx";
import {
  NoteBadge,
  NoteMarkIcons,
  StatusBadge,
  getStatusBadge,
} from "./CardBadges.tsx";
import type { CornerPart } from "./CardCorner.tsx";
import {
  COLORBLIND_LABEL_BOTTOM_PER_WIDTH,
  DirectionArrow,
  DualColorTriangles,
  InvertedSign,
  RANK_BOTTOM_PER_WIDTH,
  RANK_OUTLINE_WIDTH,
  getCornerParts,
  getDirectionArrow,
  getRankInk,
} from "./CardCorner.tsx";
import {
  CORNER_INSET_PER_WIDTH,
  FACE_TINT_PERCENT,
  getFaceColors,
  getRankLabel,
} from "./cardFace.ts";
import { ClueMarker, getClueMarkerLabel } from "./ClueToken.tsx";
import { CLUED_RAISE_PER_WIDTH } from "./layoutSizes.ts";
import { Possibilities, PossibleCardsBubble } from "./PossibleCards.tsx";
import type { CardPipsView, NoteBorder, NoteMark } from "./tableView.ts";
import type { CardClueMarker } from "./viewTypes.ts";

/**
 * How opaque a trash card is. It fades more than on the classic screen (`CARD_FADE`), so that it
 * stands further apart from the cards that still matter.
 */
const TRASH_CARD_OPACITY = 0.4;

/**
 * The size of the suit's pip on a card whose rank does not show, as a fraction of the card's width.
 * It is in the middle of the card.
 */
const SUIT_PIP_SIZE_PER_WIDTH = 0.5;

/**
 * A pip on a card's face, in fractions of the card's width from the middle of the space that the
 * pips fill.
 */
interface FacePip {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** The pips on the face of a 2. */
const RANK_2_PIP = {
  y: 0.2,
  size: 0.36,
} as const;

/** The pips at the top, bottom, and sides of a 3, 4, or 5. */
const OUTER_PIP = {
  offset: 0.29,
  sideOffset: 0.3,
  size: 0.28,
} as const;

/**
 * How much the pips shrink toward the middle of a card that shows its rank in two corners, so that
 * they stay clear of both.
 */
const PIP_SCALE_BETWEEN_RANKS = 0.8;

/** The size of the pip in the middle of a 3 or a 5. */
const CENTER_PIP_SIZE = 0.3;

/**
 * The gap between the rank in the corner and the pips under it, as a fraction of a card's width.
 */
const RANK_PIP_GAP_PER_WIDTH = 0.03;

/** The one large pip in the middle of a 1, or of a card whose rank does not show. */
const SINGLE_PIP = {
  x: 0,
  y: 0,
  size: SUIT_PIP_SIZE_PER_WIDTH,
} as const satisfies FacePip;

/**
 * The pips on a card of each rank: as many pips as the rank, in the pattern of the classic card
 * images, so that players can tell a rank from the pattern at a glance. Another rank, such as a
 * start card, has one pip. Every pip is upright, because a card on the screen is never upside down,
 * and a turned pip of many suits looks like another symbol.
 */
const RANK_PIP_LAYOUTS: ReadonlyMap<number, readonly FacePip[]> = (() => {
  const center: FacePip = {
    x: 0,
    y: 0,
    size: CENTER_PIP_SIZE,
  };
  const top: FacePip = {
    x: 0,
    y: -OUTER_PIP.offset,
    size: OUTER_PIP.size,
  };
  const bottom: FacePip = {
    ...top,
    y: OUTER_PIP.offset,
  };
  const left: FacePip = {
    x: -OUTER_PIP.sideOffset,
    y: 0,
    size: OUTER_PIP.size,
  };
  const right: FacePip = {
    ...left,
    x: OUTER_PIP.sideOffset,
  };

  return new Map([
    [1, [SINGLE_PIP]],
    [
      2,
      [
        {
          x: 0,
          y: -RANK_2_PIP.y,
          size: RANK_2_PIP.size,
        },
        {
          x: 0,
          y: RANK_2_PIP.y,
          size: RANK_2_PIP.size,
        },
      ],
    ],
    [3, [top, center, bottom]],
    [4, [top, left, right, bottom]],
    [5, [top, left, center, right, bottom]],
  ]);
})();

/** The pips on a card's face, from its rank. */
function getFacePips(rank: Rank | undefined): readonly FacePip[] {
  return (
    (rank === undefined ? undefined : RANK_PIP_LAYOUTS.get(rank)) ?? [
      SINGLE_PIP,
    ]
  );
}

export interface CardFaceProps {
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;

  /** The width in CSS pixels. The height follows from it. */
  readonly width: number;

  readonly clued?: boolean;
  readonly critical?: boolean;
  readonly trash?: boolean;

  /** The border that a note gives a card that does not show as clued. */
  readonly noteBorder?: NoteBorder;

  /** The large marks that the viewer's note shows over the card. */
  readonly noteMarks?: readonly NoteMark[];

  readonly trashIcon?: boolean;

  /** Whether the card has a note that the viewer can read. */
  readonly note?: boolean;

  /** Whether someone else changed the note while we spectate, and we have not read it since. */
  readonly noteUnread?: boolean;

  /** Whether the note decides the suit or the rank that the card shows. */
  readonly identityFromNote?: boolean;

  /** Whether a clued card sits higher than the others, as it does in a hand. */
  readonly raiseClued?: boolean;

  /** Marks a card that the clue being chosen would touch. */
  readonly highlighted?: boolean;

  /** What the holder of the card knows about it, when they cannot see it. */
  readonly pips?: CardPipsView;

  /**
   * Whether the bubble of possible cards opens while the pointer is over the card. The hands turn
   * it on while the viewer holds the pointer down on a hand or holds Space.
   */
  readonly showPossibleCards?: boolean;

  /**
   * Whether the bubble of possible cards is open without the pointer over the card. A card that the
   * player holds does not take the pointer, but it shows its bubble until it moves.
   */
  readonly openPossibleCards?: boolean;

  /** Whether a "blank" note makes the card look like the back of a card. */
  readonly blank?: boolean;

  /**
   * Whether the viewer cannot see the card, such as a card drawn in a hypothetical that hides the
   * drawn cards. It shows its back.
   */
  readonly hidden?: boolean;

  /** Whether the card shows the H-Group's question mark for a double discard. */
  readonly doubleDiscard?: boolean;

  /** Whether the card shows the yellow exclamation mark of an inverted card on chop. */
  readonly invertedChop?: boolean;

  /**
   * Whether colorblind mode leaves out the suit's letter beside the rank. The discard pile leaves
   * it out, since its cards cover all of the card before them but a strip that fits only the rank.
   * Each row shows the letter of its suit once, before its cards.
   */
  readonly suitLetterHidden?: boolean;

  /**
   * The direction of the play stack of the card's suit, for the arrow on the cards of a suit that
   * is played backward or in either direction. A reversed suit goes down when it is left out.
   */
  readonly stackDirection?: StackDirection;

  /** The clue that touched the card on the turn that shows, like the classic screen's arrows. */
  readonly clueMarker?: CardClueMarker;

  /**
   * Whether `clueMarker` fades out, such as while the viewer chooses a clue in the menu. It fades
   * back in after.
   */
  readonly clueMarkerHidden?: boolean;

  /** The clue that the viewer chooses in the menu, if it would touch the card. */
  readonly previewMarker?: CardClueMarker;

  /** Whether the "Reduced motion" setting leaves out the fades of the clue being chosen. */
  readonly reducedMotion?: boolean;

  /** Whether the card is in a hand. A card drawn in 3D then tips back a little at rest. */
  readonly inHand?: boolean;

  /**
   * Whether the card lifts and leans toward the pointer over it, as a card in a hand that the
   * viewer can drag. The "Reduced motion" setting leaves it out.
   */
  readonly tilts?: boolean;

  /**
   * The number of cards under the card, such as on a play stack. A card drawn in 3D shows them as a
   * pile under it.
   */
  readonly pile?: number;
}

/** Describes a card for screen readers. */
export function describeCard(
  variant: Variant,
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
): string {
  const suitName =
    suitIndex === undefined ? undefined : variant.suits[suitIndex]?.displayName;
  const rankLabel = rank === undefined ? undefined : getRankLabel(rank);
  return suitName === undefined && rankLabel === undefined
    ? "Unknown card"
    : [suitName ?? "Unknown suit", rankLabel ?? "of unknown rank"].join(" ");
}

/**
 * The border of a card whose note marks it as finessed, chop moved, or allowed to be discarded. It
 * is drawn like the border of a clued card, in the colors of the classic screen.
 */
const NOTE_BORDER_CLASSES = {
  finessed: "tw:ring-4 tw:ring-finesse tw:inset-ring-2 tw:inset-ring-card-ink",
  chopMoved:
    "tw:ring-4 tw:ring-chop-move tw:inset-ring-2 tw:inset-ring-card-ink",
  discardPermission:
    "tw:ring-4 tw:ring-discard-permission tw:inset-ring-2 tw:inset-ring-card-ink",
} as const satisfies Record<NoteBorder, string>;

/** What a card drawn in 3D prints on its face, from what the flat card shows (see "card3d.ts"). */
function getCard3dArt({
  variant,
  suit,
  rank,
  colorblindMode,
  width,
  showsBack,
  pipScale,
  pipsCenterY,
  cornerParts,
  ink,
}: {
  readonly variant: Variant;
  readonly suit: Suit | undefined;
  readonly rank: Rank | undefined;
  readonly colorblindMode: boolean;
  readonly width: number;
  readonly showsBack: boolean;
  readonly pipScale: number;
  readonly pipsCenterY: number;
  readonly cornerParts: readonly CornerPart[];
  readonly ink: string | undefined;
}): Card3dArt {
  let background: readonly string[];
  if (suit === undefined) {
    background = [resolveColor("var(--card-face-unknown)")];
  } else if (suit.fillColors === undefined) {
    background = [
      resolveColor(
        getFaceColors(variant, suit, rank, colorblindMode).background
          ?? "white",
      ),
    ];
  } else {
    background = suit.fillColors.map((color) =>
      resolveColor(`color-mix(in srgb, ${color} ${FACE_TINT_PERCENT}%, white)`),
    );
  }

  const border = getFaceBorderColors(suit, colorblindMode).map(resolveColor);

  const unitsPerPixel = CARD_W / width;
  const pips =
    suit === undefined
      ? []
      : getFacePips(rank).map((pip) => ({
          x: CARD_W / 2 + CARD_W * pipScale * pip.x,
          y: pipsCenterY * unitsPerPixel + CARD_W * pipScale * pip.y,
          size: CARD_W * pipScale * pip.size,
        }));

  const outlineColor = resolveColor("var(--card-ink)");
  const labelInk = (
    getRankInk(variant, suit, rank) ?? [ink ?? outlineColor]
  ).map(resolveColor);
  const label =
    cornerParts.length === 0
      ? undefined
      : {
          parts: cornerParts.map((part) => ({
            path: part.glyph.path,
            x: part.x,
            y: part.y,
            scale: part.scale,
            turnedOver: part.turnedOver,
            inkTop: part.glyph.top,
            inkBottom: part.glyph.bottom,
          })),
          ink: labelInk,
          outlineWidth: RANK_OUTLINE_WIDTH,
          outlineColor,
        };

  const key = [
    showsBack ? "back" : "face",
    variant.name,
    suit?.name,
    background.join(" "),
    border.join(" "),
    pips
      .map(
        (pip) =>
          `${pip.x.toFixed(1)},${pip.y.toFixed(1)},${pip.size.toFixed(1)}`,
      )
      .join(" "),
    label === undefined
      ? ""
      : `${cornerParts.map((part) => `${part.character} ${part.x.toFixed(1)},${part.y.toFixed(1)},${part.scale} ${part.turnedOver}`).join(" ")} ${label.ink.join(" ")}`,
  ].join("|");
  return {
    key,
    back: showsBack,
    background,
    border,
    edge: border.at(-1),
    suit,
    variant,
    pips,
    label,
  };
}

/** The distance in which the perspective of a leaning card works, in CSS pixels. */
export const CARD_PERSPECTIVE_PIXELS = 700;

/** How far a card under the pointer leans at its edges, in degrees. */
const TILT_DEGREES = {
  x: 11,
  y: 13,
} as const;

/** How far a card under the pointer lifts toward the viewer, as a fraction of its width. */
const TILT_LIFT_PER_WIDTH = 0.2;

/**
 * How far a 3D card in a hand tips its top back at rest, in degrees, as if it stood a little up
 * from the table toward the player.
 */
const REST_LEAN_DEGREES = 14;

const FLAT_POSE = {
  rotateX: 0,
  rotateY: 0,
  lift: 0,
} as const satisfies Card3dPose;

/** The CSS transform of a card that leans in a pose. */
function getLeanTransform({ rotateX, rotateY, lift }: Card3dPose): string {
  return `perspective(${CARD_PERSPECTIVE_PIXELS}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(${lift}px)`;
}

/** The colors of the border around a card face of a suit, as on a classic card. */
function getFaceBorderColors(
  suit: Suit | undefined,
  colorblindMode: boolean,
): readonly string[] {
  if (suit === undefined) {
    return [];
  }
  const colors = suit.fillColors ?? [
    colorblindMode ? suit.fillColorblind : suit.fill,
  ];
  return colors.map(
    (color) => `color-mix(in srgb, ${color} ${FACE_BORDER_PERCENT}%, white)`,
  );
}

/** The front of a card, as it shows in a hand, on a play stack, or in the discard pile. */
export function CardFace({
  variant,
  colorblindMode,
  suitIndex,
  rank,
  width,
  clued = false,
  critical = false,
  trash = false,
  noteBorder,
  noteMarks = [],
  trashIcon = false,
  note = false,
  noteUnread = false,
  identityFromNote = false,
  raiseClued = false,
  highlighted = false,
  pips,
  showPossibleCards = false,
  openPossibleCards = false,
  blank = false,
  hidden = false,
  doubleDiscard = false,
  invertedChop = false,
  suitLetterHidden = false,
  stackDirection,
  clueMarker,
  clueMarkerHidden = false,
  previewMarker,
  reducedMotion = false,
  inHand = false,
  tilts = false,
  pile = 0,
}: CardFaceProps): React.JSX.Element {
  const suit = suitIndex === undefined ? undefined : variant.suits[suitIndex];
  const faceColors = getFaceColors(variant, suit, rank, colorblindMode);
  // A card of known rank and unknown suit shows a question mark for its suit, as on the classic
  // screen.
  let suitLetter: string | undefined;
  if (colorblindMode && !suitLetterHidden) {
    if (suit !== undefined) {
      suitLetter = getSuitAbbreviationForVariant(suit, variant);
    } else if (rank !== undefined) {
      suitLetter = UNKNOWN_SUIT_ABBREVIATION;
    }
  }
  const height = width * CARD_HEIGHT_PER_WIDTH;
  const bubble = pips?.bubble;
  const [hovered, setHovered] = useState(false);
  // A callback ref keeps the bubble on the face that is on the page.
  const [faceElement, setFaceElement] = useState<HTMLDivElement | null>(null);
  // The browser can miss a "pointerleave", such as when the pointer moves fast while the spacebar
  // goes up and down. Then the card would open its bubble on every press of the spacebar. So, when
  // the bubble can open, the card checks that the pointer is still over it.
  useLayoutEffect(() => {
    if (
      showPossibleCards
      && faceElement !== null
      && !faceElement.matches(":hover")
    ) {
      setHovered(false);
    }
  }, [showPossibleCards, faceElement]);
  const raise = clued && raiseClued ? width * CLUED_RAISE_PER_WIDTH : 0;

  // A card in a hand leans toward the pointer. The pointer moves often, so the card changes its
  // styles directly, without a render.
  const canTilt = tilts && !reducedMotion;
  const tiltRef = useRef<HTMLDivElement>(null);

  // A card drawn in 3D leans in its own animation. Its badges and borders lean the same way.
  const control3d = useRef<Card3dControl>(null);
  // A card in a hand tips back a little at rest.
  const rest: Card3dPose = inHand
    ? {
        rotateX: REST_LEAN_DEGREES,
        rotateY: 0,
        lift: 0,
      }
    : FLAT_POSE;
  const restRef = useRef(rest);
  restRef.current = rest;

  function tilt(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const rotateX = (0.5 - y) * 2 * TILT_DEGREES.x;
    const rotateY = (x - 0.5) * 2 * TILT_DEGREES.y;
    const lift = width * TILT_LIFT_PER_WIDTH;
    const pose = {
      rotateX,
      rotateY,
      lift,
    };
    // The 3D card leans in its own animation, which also leans its badges and borders.
    control3d.current?.lean(pose);
  }

  function resetTilt() {
    control3d.current?.lean(restRef.current);
  }
  // A card that stops tilting, such as when the viewer turns on "Reduced motion", goes back to
  // rest.
  useEffect(() => {
    if (!canTilt) {
      resetTilt();
    }
  }, [canTilt]);

  const statusBadge = getStatusBadge(
    critical,
    invertedChop,
    trashIcon,
    doubleDiscard,
  );
  const arrow =
    suit === undefined || blank
      ? undefined
      : getDirectionArrow(variant, suit, stackDirection);
  const invertedSign =
    suit !== undefined && !blank && showsInvertedSign(suit, variant);

  // The rank shows again, turned over, in the bottom-right corner, as on a playing card, unless
  // something else is there. The pips are then in the middle of the card, smaller, so that they
  // stay clear of both ranks. Otherwise they are in the middle of the space under the rank.
  const showTurnedOver =
    pips === undefined && arrow === undefined && !invertedSign;
  // In colorblind mode, the label is wide enough to reach over the pips in the middle column, so
  // the pips shrink further to fit between the two labels.
  const labelBottom =
    width
    * ((suitLetter === undefined
      ? RANK_BOTTOM_PER_WIDTH
      : COLORBLIND_LABEL_BOTTOM_PER_WIDTH)
      + RANK_PIP_GAP_PER_WIDTH);
  const pipsTop = rank === undefined || showTurnedOver ? 0 : labelBottom;
  const pipsBottom =
    rank === undefined || showTurnedOver
      ? height
      : height - width * CORNER_INSET_PER_WIDTH;
  const pipsCenterY = (pipsTop + pipsBottom) / 2;
  let pipScale = 1;
  if (rank !== undefined && showTurnedOver) {
    pipScale = PIP_SCALE_BETWEEN_RANKS;
    if (suitLetter !== undefined) {
      const pipsHeightPerScale =
        width
        * Math.max(
          ...getFacePips(rank).map((pip) => 2 * Math.abs(pip.y) + pip.size),
        );
      pipScale = Math.min(
        pipScale,
        (height - 2 * labelBottom) / pipsHeightPerScale,
      );
    }
  }

  // Clued cards get a thick border in the clue color, with a dark line inside it so that it stands
  // out against faces of a similar color. Other cards get a dark line and a shadow, so that they
  // stand out against the green felt. Cards that a chosen clue would touch get a white outline
  // outside of it (see the outline's layer below).
  let border = "tw:ring-1 tw:ring-black/45";
  if (clued) {
    border = "tw:ring-4 tw:ring-clue tw:inset-ring-2 tw:inset-ring-card-ink";
  } else if (noteBorder !== undefined) {
    border = NOTE_BORDER_CLASSES[noteBorder];
  }
  // A card with a "blank" note, and a card that the viewer cannot see, show their back, as on the
  // classic screen.
  const showsBack = blank || hidden;

  // The label in the corner is printed on the 3D card, so that it fades with the card.
  const cornerParts = getCornerParts({
    rank,
    deceptiveRank:
      suitIndex === undefined
        ? undefined
        : getDeceptiveRank(variant, suitIndex, rank),
    suitLetter,
    variantSuitLetters: getSuitAbbreviations(variant),
    showTurnedOver,
  });
  const art3d = getCard3dArt({
    variant,
    suit,
    rank,
    colorblindMode,
    width,
    showsBack,
    pipScale,
    pipsCenterY,
    cornerParts,
    ink: faceColors.ink,
  });
  // The 3D card paints the face, so the face's element has no paint.
  const flatStyle: React.CSSProperties = { color: faceColors.ink };
  // The card's own lean also moves its badges and borders. A card drawn in 3D leans its badges and
  // borders in the same frame as the card, with one animation (see "Card3d.tsx"), so that they
  // never come apart. Only its rise, which is the same for the card and its layers, is a CSS
  // transition.
  const leanStyle: React.CSSProperties = {
    transform: `var(--card-tilt, ${getLeanTransform(rest)})`,
    translate: `0 ${-raise}px`,
  };
  // A card drawn in 3D shows its edge as a strip under its face (see "card3d.ts"). Its borders go
  // around the face and the strip, so that they do not cover the strip.
  const edgeHeight = width * CARD_3D_EDGE_PER_WIDTH;

  const face = (
    <div
      className={`tw:relative tw:shrink-0 ${CARD_RISE_CLASS}`}
      data-card-blank={blank ? true : undefined}
      // A played card that its holder did not know turns over on its way to the stack (see
      // "playMotion.ts").
      data-card-face
      data-card-unknown={
        suitIndex === undefined || rank === undefined ? true : undefined
      }
      // The label is printed on the 3D card, so the page names it here.
      data-corner-label={cornerParts
        .filter((part) => !part.turnedOver)
        .map((part) => part.character)
        .join("")}
      // The card tracks the pointer even without a bubble, so that the bubble opens when the card
      // gets one under the pointer, such as when the viewer holds the pointer down on a hand to see
      // its holder's view. A touch has no hover. The hand opens the bubble of the card under a
      // finger that holds it (`openPossibleCards`). A finger that taps a card can also leave
      // without a "pointerleave", and the card would then open its bubble on the next press
      // anywhere.
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") {
          setHovered(true);
        }
      }}
      onPointerLeave={() => {
        setHovered(false);
        resetTilt();
      }}
      onPointerMove={
        canTilt
          ? (event) => {
              // A card that the viewer drags passes over the other cards, which stay still.
              if (event.buttons !== 0) {
                resetTilt();
              } else if (event.pointerType !== "touch") {
                tilt(event);
              }
            }
          : undefined
      }
      ref={setFaceElement}
      style={{
        width,
        height,
        borderRadius: getCardCornerRadius(width),
        ...flatStyle,
        ...leanStyle,
        opacity: trash ? TRASH_CARD_OPACITY : 1,
      }}
    >
      {/* The border and its dark inner line go around the strip too, so that they touch. */}
      <div
        aria-hidden="true"
        className={`tw:pointer-events-none tw:absolute tw:inset-x-0 tw:top-0 ${border}`}
        style={{
          bottom: -edgeHeight,
          borderRadius: getCardCornerRadius(width),
        }}
      />
      {suit !== undefined && suit.clueColors.length > 1 && (
        <DualColorTriangles
          colorblindMode={colorblindMode}
          colors={suit.clueColors}
          width={width}
        />
      )}

      {arrow !== undefined && suit !== undefined && (
        <DirectionArrow
          colorblindMode={colorblindMode}
          direction={arrow}
          suit={suit}
        />
      )}

      {invertedSign && (
        <InvertedSign
          besideArrow={arrow !== undefined}
          colorblindMode={colorblindMode}
          suit={suit}
        />
      )}

      {statusBadge !== undefined && (
        <StatusBadge badge={statusBadge} width={width} />
      )}

      {note && (
        <NoteBadge
          pencil={identityFromNote}
          reducedMotion={reducedMotion}
          unread={noteUnread}
          width={width}
        />
      )}

      {pips !== undefined && (
        <Possibilities
          badgeShown={
            statusBadge !== undefined || arrow !== undefined || invertedSign
          }
          pips={pips}
          rankShown={rank !== undefined}
          variant={variant}
          width={width}
        />
      )}

      {noteMarks.length > 0 && (
        <NoteMarkIcons marks={noteMarks} width={width} />
      )}

      <PossibleCardsBubble
        anchor={faceElement}
        bubble={bubble}
        // A held card is drawn larger as it lifts, but its bubble stays the size of a card.
        cardWidth={width}
        colorblindMode={colorblindMode}
        open={(showPossibleCards && hovered) || openPossibleCards}
        variant={variant}
      />
    </div>
  );

  // A faded card lets the felt show through it. A blurred copy of the felt sits behind it, so that
  // the card blends into smooth green rather than into the texture. The wrapper is there for every
  // card, so that the face stays the same element when a card starts or stops being trash. A new
  // element would never get the "pointerleave" of the old one, and its bubble would stay open.
  return (
    <div className="tw:relative tw:shrink-0" ref={tiltRef}>
      {trash && (
        <div
          aria-hidden="true"
          className={`tw:pointer-events-none tw:absolute tw:inset-0 tw:backdrop-blur-lg tw:transition-transform ${CARD_RISE_TIMING_CLASS}`}
          style={{
            borderRadius: getCardCornerRadius(width),
            transform: `translateY(${-raise}px)`,
          }}
        />
      )}
      {/* A faded card blurs the felt behind it, but not its own art. */}
      <Card3d
        art={art3d}
        controlRef={control3d}
        onPose={(pose) => {
          tiltRef.current?.style.setProperty(
            "--card-tilt",
            getLeanTransform(pose),
          );
        }}
        opacity={trash ? TRASH_CARD_OPACITY : 1}
        perspective={CARD_PERSPECTIVE_PIXELS}
        pile={pile}
        raise={raise}
        rest={rest}
        width={width}
      />
      {face}
      {/* The white outline and the clue tokens are outside of the face, so that they do not fade
          with a trash card. They move with the face as it rises. The layer is there for every card,
          so that a token that goes away can fade out in it. */}
      <div
        aria-hidden="true"
        className={`tw:pointer-events-none tw:absolute tw:inset-0 ${CARD_RISE_CLASS}`}
        style={leanStyle}
      >
        {/* The outline is a layer of its own, so that it can fade in and out while the viewer
            changes the clue in the menu, as fast as a tooltip opens and closes. Only its opacity
            changes. */}
        <span
          className="tw:absolute tw:inset-x-0 tw:top-0 tw:outline-4 tw:outline-offset-4 tw:outline-white"
          style={{
            bottom: -edgeHeight,
            borderRadius: getCardCornerRadius(width),
            opacity: highlighted ? 1 : 0,
            transition: reducedMotion
              ? undefined
              : getOpacityTransition(highlighted),
          }}
        />
        {clueMarker !== undefined && (
          <ClueMarker
            hidden={clueMarkerHidden}
            marker={clueMarker}
            reducedMotion={reducedMotion}
            width={width}
          />
        )}
        {previewMarker !== undefined && (
          // The token of another clue is a new element, so that it fades in and the old one fades
          // out.
          <ClueMarker
            key={getClueMarkerLabel(previewMarker.marker)}
            marker={previewMarker}
            preview
            reducedMotion={reducedMotion}
            width={width}
          />
        )}
      </div>
    </div>
  );
}
