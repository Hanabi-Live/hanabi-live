import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type {
  CardCounts,
  CardOrder,
  Rank,
  Suit,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import { getNumCopiesInDeck, getTotalCardsInDeck } from "@hanabi-live/game";
import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  getSuitAbbreviationForVariant,
  getSuitAbbreviations,
} from "../abbreviations.ts";
import { getSuitDescriptionHtml } from "../suitDescription.ts";
import { shouldShowSuitNames } from "../variantDrawing.ts";
import { getBrushGlyph, RANK_GLYPH_BOX } from "./brushGlyphs.ts";
import {
  CardFace,
  describeCard,
  DualColorTriangles,
  RANK_BOTTOM_PER_WIDTH,
} from "./Card.tsx";
import { CORNER_INSET_PER_WIDTH } from "./cardFace.ts";
import {
  DISCARD_PLACE_PREFIX,
  HOLE_PLACE,
  STACK_PLACE_PREFIX,
} from "./cardMotion.ts";
import type { CardNotes } from "./CardNote.tsx";
import { CardNote } from "./CardNote.tsx";
import { DROP_ZONE_FADE_MILLISECONDS } from "./DropZones.tsx";
import { useElementSize } from "./hooks.ts";
import { useAppeared, useEntrance, useFade } from "./motion.ts";
import { HOVER_CLASS, WELL_CLASS } from "./surfaces.ts";
import type { PossibleCardsView } from "./tableView.ts";
import { getNoDiscardText } from "./tableView.ts";

/** How far each discarded card covers the one before it in its row, as a fraction of its width. */
const DISCARD_OVERLAP_PER_WIDTH = 0.4;

/**
 * The space between the bottom of a discarded card's rank and the row below it, as a fraction of
 * the card's width.
 */
const DISCARD_ROW_GAP_PER_WIDTH = 0.04;

/** The padding inside the play stacks' box, in CSS pixels. */
export const PLAY_STACKS_PADDING = 8;

/** The space between two play stacks side by side, in CSS pixels. */
export const PLAY_STACK_GAP = 6;

/**
 * The space between two play stacks one above the other, in CSS pixels. It holds the edges of the
 * cards under the top card of the stack above (see "card3d.ts").
 */
export const PLAY_STACK_PILE_GAP = 9;

/** The space between the play stacks, the deck, and the tokens, in CSS pixels. */
export const PLAY_AREA_GAP = 8;

/**
 * The width of the label to the left of each play stack that names its suit, in CSS pixels. When
 * the columns stack, the label is under the stack instead, as tall as this.
 */
const SUIT_LABEL_SIZE = 20;

/** The space between a suit label and its play stack, in CSS pixels. */
const SUIT_LABEL_GAP = 4;

/** The variables that place the suit labels (see "SuitLabel"). */
const SUIT_LABEL_VARIABLES = {
  "--suit-label-size": `${SUIT_LABEL_SIZE}px`,
  "--suit-label-gap": `${SUIT_LABEL_GAP}px`,
  "--suit-label-space": `${SUIT_LABEL_SIZE + SUIT_LABEL_GAP}px`,
} as React.CSSProperties;

/**
 * The size of each clue color's swatch in a suit label, in CSS pixels. It holds the color's letter.
 */
const SUIT_LABEL_SWATCH_SIZE = 14;

/**
 * Whether the play stacks have labels that name their suits, as on the classic screen. They show
 * when the suits are hard to tell apart at a glance, such as suits of two colors. The "Up or Down"
 * and "Sudoku" variants have none, as on the classic screen.
 */
function hasSuitLabels(variant: Variant): boolean {
  return shouldShowSuitNames(variant) && !variant.upOrDown && !variant.sudoku;
}

/** Joins color names into a list, such as "Green and Blue". */
const COLOR_LIST_FORMAT = new Intl.ListFormat("en", { type: "conjunction" });

/** The text of a play stack's suit label: the suit, the colors that touch it, and its note. */
function getSuitLabelText(suit: Suit, abbreviation: string): string {
  let text = suit.displayName;
  if (suit.allClueColors) {
    text += ": every color clue touches it.";
  } else if (suit.clueColors.length >= 2) {
    const colors = COLOR_LIST_FORMAT.format(
      suit.clueColors.map((color) => color.name),
    );
    text += `: ${colors} clues touch it.`;
  } else {
    text += ".";
  }
  return `${text} In notes, write "${abbreviation.toLowerCase()}".`;
}

/**
 * The label to the left of a play stack: the letter of the suit in notes and, below it in
 * colorblind mode for a suit that two or more colors touch, a swatch with the letter of each color.
 * Without colorblind mode, the triangles on the stack show the colors. Its tooltip names the suit.
 * When the columns stack, the stacks are a row with no room beside them, so the label is under its
 * stack, with the swatches beside the letter.
 */
function SuitLabel({
  suit,
  abbreviation,
  descriptionHtml,
  colorblindMode,
  showTooltip,
}: {
  readonly suit: Suit;
  readonly abbreviation: string;

  /** The description of the suit, as its play stack's tooltip shows it. */
  readonly descriptionHtml: string;
  readonly colorblindMode: boolean;
  readonly showTooltip: boolean;
}): React.JSX.Element {
  return (
    <div
      aria-label={getSuitLabelText(suit, abbreviation)}
      className="tw:absolute tw:top-1/2 tw:left-0 tw:flex tw:w-(--suit-label-size) tw:-translate-y-1/2 tw:flex-col tw:items-center tw:justify-center tw:gap-[3px] tw:phone:static tw:phone:mt-(--suit-label-gap) tw:phone:h-(--suit-label-size) tw:phone:w-auto tw:phone:translate-y-0 tw:phone:flex-row"
      data-suit-label
      ref={tooltipRefHtml(
        showTooltip
          ? `${descriptionHtml}<div>In notes, write "<strong>${escapeHtml(abbreviation.toLowerCase())}</strong>".</div>`
          : undefined,
      )}
      role="note"
    >
      <span className="tw:text-[19.5px] tw:leading-none tw:font-bold tw:text-game-text">
        {abbreviation}
      </span>
      {colorblindMode
        && suit.clueColors.length >= 2
        && suit.clueColors.map((color) => (
          <span
            className="tw:box-border tw:flex tw:items-center tw:justify-center tw:rounded-[3px] tw:border tw:border-solid tw:border-white/70 tw:text-[9px] tw:leading-none tw:font-extrabold tw:text-white tw:[text-shadow:0_0_2px_black]"
            key={color.name}
            style={{
              width: SUIT_LABEL_SWATCH_SIZE,
              height: SUIT_LABEL_SWATCH_SIZE,
              backgroundColor: color.fillColorblind,
            }}
          >
            {color.abbreviation}
          </span>
        ))}
    </div>
  );
}

/** How much of the suit's color tints an empty play stack, in percent. */
const EMPTY_STACK_TINT_PERCENT = 20;

/**
 * The look of an empty play stack: a soft fill and an edge in its suit's color, so that the
 * fireworks are in color before anyone plays them.
 */
function getEmptyStackStyle(
  suit: Suit,
  colorblindMode: boolean,
): React.CSSProperties {
  const colors = suit.fillColors ?? [
    colorblindMode ? suit.fillColorblind : suit.fill,
  ];
  const tints = colors.map(
    (color) =>
      `color-mix(in srgb, ${color} ${EMPTY_STACK_TINT_PERCENT}%, transparent)`,
  );
  return {
    background:
      tints.length === 1
        ? tints[0]
        : `linear-gradient(135deg, ${tints.join(", ")})`,
    borderColor: colors.length === 1 ? colors[0] : "white",
  };
}

export interface StackView {
  readonly suitIndex: SuitIndex;

  /** The rank on top of the stack, or `undefined` before the stack starts. */
  readonly topRank: Rank | undefined;

  /** The card on top of the stack, so that a card can move between a hand and the stack. */
  readonly topOrder: CardOrder | undefined;

  /**
   * The rank of the card under the top card, or `undefined` when the top card is the first. It
   * shows while a newly played card moves onto the stack.
   */
  readonly belowRank: Rank | undefined;

  /** The number of cards on the stack. */
  readonly count: number;

  /**
   * The rank that the stack base shows, as on the classic screen. In a hypothetical, it is the rank
   * that the stack base was changed into. Otherwise, it is the rank that the viewer's note gives
   * the stack base, in a game that is still going: in "Throw It in a Hole" variants, players note
   * what they think the hole holds.
   */
  readonly baseRank: Rank | undefined;

  /**
   * The label on the stack, or an empty string: which way it goes in "Up or Down" variants and for
   * a reversed suit, or which ranks it can start with in "Sudoku" variants (see "stackLabels.ts").
   */
  readonly label: string;
}

/**
 * The hole of a "Throw It in a Hole" variant, where the players' played cards go: the card that
 * went into it last, and what the viewer knows of it.
 */
export interface HoleView {
  readonly topOrder: CardOrder;
  readonly topSuitIndex: SuitIndex | undefined;
  readonly topRank: Rank | undefined;
}

/** The suits and ranks that the cards left in the deck can still be. */
export interface DeckEmpathy {
  readonly possibleSuitIndexes: readonly SuitIndex[];
  readonly possibleRanks: readonly Rank[];

  /** The exact cards that the deck can still hold, for the bubble of possible cards. */
  readonly possibleCards: PossibleCardsView;
}

export interface DiscardView {
  readonly order: CardOrder;
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The edges in a size, with its two ends, in order and without duplicates. */
function getCuts(edges: readonly number[], size: number): readonly number[] {
  const inside = edges.filter((edge) => edge > 0 && edge < size);
  return [...new Set([0, size, ...inside])].toSorted((a, b) => a - b);
}

function isInside(rect: Rect, x: number, y: number): boolean {
  return (
    x > rect.x
    && x < rect.x + rect.width
    && y > rect.y
    && y < rect.y + rect.height
  );
}

/** The runs of cells in a band of a grid that no cover is over, with no height. */
function getVisibleRuns(
  xs: readonly number[],
  top: number,
  bottom: number,
  covers: readonly Rect[],
): readonly Rect[] {
  const runs: Rect[] = [];
  let runStart: number | undefined;
  for (const [xi, left] of xs.slice(0, -1).entries()) {
    const right = xs[xi + 1] ?? left;
    const middleX = (left + right) / 2;
    const middleY = (top + bottom) / 2;
    const visible = covers.every((cover) => !isInside(cover, middleX, middleY));
    if (visible) {
      runStart ??= left;
    }
    const isLast = xi === xs.length - 2;
    if (runStart === undefined || (visible && !isLast)) {
      continue;
    }
    const runEnd = visible ? right : left;
    runs.push({
      x: runStart,
      y: top,
      width: runEnd - runStart,
      height: 0,
    });
    runStart = undefined;
  }
  return runs;
}

function haveSameRuns(a: readonly Rect[], b: readonly Rect[]): boolean {
  return (
    a.length === b.length
    && a.every((run, i) => run.x === b[i]?.x && run.width === b[i].width)
  );
}

/**
 * The parts of a card in the discard pile that the cards after it leave uncovered, as rectangles
 * from its top-left corner, in CSS pixels. The cards after it in its row and the cards in the rows
 * below go over it.
 */
function getVisibleDiscardRects(
  rows: ReadonlyArray<readonly DiscardView[]>,
  columns: ReadonlyMap<CardOrder, number>,
  rowIndex: number,
  index: number,
  sizes: {
    readonly cardWidth: number;
    readonly cardHeight: number;
    readonly cardStep: number;
    readonly rowStep: number;
  },
): readonly Rect[] {
  const { cardWidth, cardHeight, cardStep, rowStep } = sizes;
  const row = rows[rowIndex] ?? [];
  const card = row[index];
  const column = card === undefined ? 0 : (columns.get(card.order) ?? 0);
  const coveringCards = [
    ...row.slice(index + 1).map((other) => ({
      other,
      rowsBelow: 0,
    })),
    ...rows.slice(rowIndex + 1).flatMap((below, i) =>
      below.map((other) => ({
        other,
        rowsBelow: i + 1,
      })),
    ),
  ];
  const covers = coveringCards.map(({ other, rowsBelow }): Rect => ({
    x: ((columns.get(other.order) ?? 0) - column) * cardStep,
    y: rowsBelow * rowStep,
    width: cardWidth,
    height: cardHeight,
  }));

  // Cut the card into a grid at the edges of the cards over it. Join the cells that no card covers
  // into runs in each band, and join a band to the one above it when their runs are the same.
  const xs = getCuts(
    covers.flatMap((cover) => [cover.x, cover.x + cover.width]),
    cardWidth,
  );
  const ys = getCuts(
    covers.flatMap((cover) => [cover.y, cover.y + cover.height]),
    cardHeight,
  );
  const rects: Rect[] = [];
  let previousBand: readonly Rect[] = [];
  for (const [yi, top] of ys.slice(0, -1).entries()) {
    const bottom = ys[yi + 1] ?? top;
    const bandHeight = bottom - top;
    const band = getVisibleRuns(xs, top, bottom, covers);
    if (haveSameRuns(band, previousBand)) {
      previousBand = previousBand.map((run) => ({
        ...run,
        height: run.height + bandHeight,
      }));
    } else {
      rects.push(...previousBand);
      previousBand = band.map((run) => ({
        ...run,
        height: bandHeight,
      }));
    }
  }
  rects.push(...previousBand);

  return rects;
}

/** The width of the outline of the card that moved, and its gap from the card, in CSS pixels. */
const MOVED_OUTLINE_WIDTH = 4;

/**
 * The outline of a card in the discard pile that moved on the turn that shows. It goes around the
 * parts of the card that show, as one shape. It is white, with a clear gap between it and the card,
 * like the outline of a card on a play stack.
 */
function DiscardMovedOutline({
  rects,
  cornerRadius,
}: {
  readonly rects: readonly Rect[];
  readonly cornerRadius: number;
}): React.JSX.Element {
  const maskId = useId();
  const outer = MOVED_OUTLINE_WIDTH * 2;
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  function drawRects(grow: number, fill: string): readonly React.JSX.Element[] {
    return rects.map((rect) => {
      const width = rect.width + grow * 2;
      const height = rect.height + grow * 2;
      const radius = Math.min(cornerRadius + grow, width / 2, height / 2);
      return (
        <rect
          fill={fill}
          height={height}
          key={`${rect.x}-${rect.y}`}
          rx={radius}
          width={width}
          x={rect.x - grow + outer}
          y={rect.y - grow + outer}
        />
      );
    });
  }

  return (
    <svg
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:z-10 tw:overflow-visible"
      data-moved-card-marker
      height={bottom + outer * 2}
      style={{
        top: -outer,
        left: -outer,
      }}
      width={right + outer * 2}
    >
      <mask id={maskId}>
        {drawRects(outer, "white")}
        {drawRects(MOVED_OUTLINE_WIDTH, "black")}
      </mask>
      <rect fill="white" height="100%" mask={`url(#${maskId})`} width="100%" />
    </svg>
  );
}

/**
 * The column of each discarded card, so that cards of the same rank line up in every row. Each rank
 * of the variant gets a column for each copy that a suit of the deck has of it, so that no card
 * moves when another card is discarded. Cards of unknown rank go last. The rows are already in
 * order of rank.
 */
function getDiscardColumns(
  rows: ReadonlyArray<readonly DiscardView[]>,
  variant: Variant,
  cardCounts: CardCounts,
): {
  readonly columns: ReadonlyMap<CardOrder, number>;
  readonly numColumns: number;
} {
  const widths = new Map<Rank | undefined, number>(
    variant.ranks.map((rank) => [
      rank,
      Math.max(
        ...variant.suits.map((_suit, suitIndex) =>
          getNumCopiesInDeck(cardCounts, suitIndex as SuitIndex, rank),
        ),
      ),
    ]),
  );
  // A row can show more cards of a rank than a suit has, such as cards of unknown rank.
  for (const row of rows) {
    const counts = new Map<Rank | undefined, number>();
    for (const card of row) {
      counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
    }
    for (const [rank, count] of counts) {
      widths.set(rank, Math.max(widths.get(rank) ?? 0, count));
    }
  }

  const ranks = [...widths.keys()].toSorted(
    (a, b) => (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER),
  );
  const firstColumns = new Map<Rank | undefined, number>();
  let numColumns = 0;
  for (const rank of ranks) {
    firstColumns.set(rank, numColumns);
    numColumns += widths.get(rank) ?? 0;
  }

  const columns = new Map<CardOrder, number>();
  for (const row of rows) {
    const counts = new Map<Rank | undefined, number>();
    for (const card of row) {
      const count = counts.get(card.rank) ?? 0;
      counts.set(card.rank, count + 1);
      columns.set(card.order, (firstColumns.get(card.rank) ?? 0) + count);
    }
  }

  return {
    columns,
    numColumns,
  };
}

/**
 * The look of a drop target, which changes while the player drags a card. A target that cannot take
 * the card is "unavailable", and "blocked" while the card is over it.
 */
export type ZoneState =
  "idle" | "available" | "hovered" | "unavailable" | "blocked";

function isRefusing(state: ZoneState): boolean {
  return state === "unavailable" || state === "blocked";
}

interface ZoneLabelProps {
  readonly state: ZoneState;
  readonly text: string;
  readonly unavailableText: string;
}

/**
 * The label of a drop target while the player drags a card. It fades in and out with the dark boxes
 * (see "DropZones.tsx"). While the card is over the target, it is in the color of clues, or red
 * when the target cannot take the card.
 */
function ZoneLabel(props: ZoneLabelProps): React.JSX.Element | undefined {
  return props.state === "idle" ? undefined : <ShownZoneLabel {...props} />;
}

function ShownZoneLabel({
  state,
  text,
  unavailableText,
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
        style={{
          opacity: lit ? 1 : 0,
          transition: reducedMotion ? undefined : getOpacityTransition(lit),
        }}
      />
      {isRefusing(state) ? unavailableText : text}
    </span>
  );
}

/**
 * The size of the label on a play stack (see `StackLabel`), as a fraction of the card's width. It
 * shrinks to fit a long label, such as the ranks of a "Sudoku" stack.
 */
const STACK_LABEL_SIZE_PER_WIDTH = 0.22;

/**
 * The label on a play stack that says which way it goes, or which ranks it can start with. It is a
 * dark tag across the bottom of the card, so that it reads on any suit's color, and the stacks keep
 * their size.
 */
function StackLabel({
  text,
  cardWidth,
}: {
  readonly text: string;
  readonly cardWidth: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:pointer-events-none tw:absolute tw:inset-x-[5%] tw:bottom-[5%] tw:z-10 tw:flex tw:justify-center"
      data-stack-label
    >
      <span
        className="tw:flex tw:min-w-0 tw:max-w-full tw:rounded-game-control tw:bg-card-ink/90 tw:px-[0.45em] tw:py-[0.2em] tw:leading-none tw:font-bold tw:text-game-text tw:ring-1 tw:ring-white/30"
        style={{ fontSize: cardWidth * STACK_LABEL_SIZE_PER_WIDTH }}
      >
        <FitText text={text} />
      </span>
    </span>
  );
}

/**
 * The card that a player played or discarded on the last move, with the slot that it left, so that
 * the players see what happened without watching the move again.
 */
export interface MovedCard {
  readonly order: CardOrder;

  /** The card's slot in its holder's hand, where slot 1 is the newest card. */
  readonly slot: number | undefined;

  /** The name of the player who held the card, which the tab shows before the slot. */
  readonly playerName: string | undefined;

  /** What the tab adds after the slot (see `MovedCardLabel`). */
  readonly label: MovedCardLabel | undefined;
}

/**
 * The note after the slot on a moved card's tab: "misplayed" for a misplayed card, "blind" for a
 * card that was played without a clue, and "clued" for a discarded card that had a clue.
 */
export type MovedCardLabel = "misplayed" | "blind" | "clued";

/** The height of the tab on a moved card, for each CSS pixel of the card's width. */
const SLOT_TAB_HEIGHT_PER_WIDTH = 0.3;

/** The smallest height of the tab, in CSS pixels, so that its text stays readable on a phone. */
const SLOT_TAB_MIN_HEIGHT = 17;

/** The dot between the player's name and the slot on a moved card's tab. */
const MIDDLE_DOT = "\u{B7}";

/** The smallest space between the tab and the side of the window, in CSS pixels. */
const SLOT_TAB_WINDOW_MARGIN = 2;

/**
 * The tab on the top edge of a moved card's outline, which names the player who moved the card and
 * the slot that it left, and says "(misplayed)", "(blind)", or "(clued)" when the move was unusual.
 * It is white like the outline, so that the two read as one shape. The note has its own color, so
 * that it stands out from the slot.
 */
function SlotTab({
  playerName,
  slot,
  label,
  cardWidth,
}: {
  readonly playerName: string | undefined;
  readonly slot: number;
  readonly label: MovedCardLabel | undefined;
  readonly cardWidth: number;
}): React.JSX.Element {
  const height = Math.max(
    cardWidth * SLOT_TAB_HEIGHT_PER_WIDTH,
    SLOT_TAB_MIN_HEIGHT,
  );

  // The tab can be wider than the card. On a card at the side of the window, such as the first play
  // stack on a phone, it moves sideways so that it stays in the window.
  const tabRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const tab = tabRef.current;
    if (tab === null) {
      return;
    }
    tab.style.marginLeft = "";
    const rect = tab.getBoundingClientRect();
    // The game screen can be scaled, so the shift is in the tab's own pixels.
    const scale = tab.offsetWidth === 0 ? 1 : rect.width / tab.offsetWidth;
    const windowWidth = document.documentElement.clientWidth;
    const overLeft = SLOT_TAB_WINDOW_MARGIN - rect.left;
    const overRight = rect.right - (windowWidth - SLOT_TAB_WINDOW_MARGIN);
    let shift = 0;
    if (overLeft > 0) {
      shift = overLeft;
    } else if (overRight > 0) {
      shift = -overRight;
    }
    if (shift !== 0) {
      tab.style.marginLeft = `${shift / scale}px`;
    }
  });

  return (
    <span
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:left-1/2 tw:z-10 tw:flex tw:-translate-x-1/2 tw:items-center tw:gap-[0.3em] tw:rounded-full tw:bg-white tw:leading-none tw:font-extrabold tw:whitespace-nowrap tw:text-card-ink"
      data-moved-card-marker
      ref={tabRef}
      style={{
        // The tab sits on the outline, which is 4 pixels wide and 4 pixels outside the card.
        top: -6 - height / 2,
        height,
        paddingInline: height * 0.45,
        fontSize: height * 0.62,
      }}
    >
      {playerName !== undefined && (
        <>
          {/* A long name is cut short, so that the tab does not cover much of the cards around it. */}
          <span className="tw:max-w-[7em] tw:truncate tw:py-[0.15em]">
            {playerName}
          </span>
          <span aria-hidden="true" className="tw:opacity-50">
            {MIDDLE_DOT}
          </span>
        </>
      )}
      <span>Slot {slot}</span>
      {label !== undefined && (
        <span
          className={
            label === "misplayed"
              ? "tw:text-moved-card-misplayed"
              : "tw:text-moved-card-notable"
          }
        >
          ({label})
        </span>
      )}
    </span>
  );
}

/**
 * The hole of a "Throw It in a Hole" variant. It does not show: a played card moves to the middle
 * of the play stacks and fades out (see "cardMotion.ts"). It is not drawn over the stacks, since
 * the players write notes on the stacks to track what the hole holds.
 */
function Hole({
  hole,
  variant,
  colorblindMode,
  cardWidth,
}: {
  readonly hole: HoleView;
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly cardWidth: number;
}): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:flex tw:items-center tw:justify-center"
    >
      <div
        className="tw:opacity-0"
        data-card-order={hole.topOrder}
        data-card-place={HOLE_PLACE}
        data-play-stack
      >
        <CardFace
          colorblindMode={colorblindMode}
          rank={hole.topRank}
          suitIndex={hole.topSuitIndex}
          variant={variant}
          width={cardWidth}
        />
      </div>
    </div>
  );
}

/**
 * The play stacks, where the player drops a card to play it. In the phone layout, the deck and the
 * table's tokens are in the same row, to the right of the stacks. In the wide layout, the stacks
 * have the full height of the table, and the deck and the tokens are in the right column.
 */
export function PlayArea({
  stacks,
  hole,
  variant,
  colorblindMode,
  cardWidth,
  deck,
  zoneState,
  notes,
  movedCard,
  queueing,
}: {
  readonly stacks: readonly StackView[];

  /** The hole of a "Throw It in a Hole" variant, once a card went into it. */
  readonly hole: HoleView | undefined;
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly cardWidth: number;

  /** The deck and the tokens, in the phone layout (see `TableDeck` and `TableTokens`). */
  readonly deck: React.ReactNode;
  readonly zoneState: ZoneState;
  readonly notes: CardNotes;

  /** The card played on the last move, if it was a play. */
  readonly movedCard: MovedCard | undefined;

  /** Whether a card dropped here is queued, since it is another player's turn. */
  readonly queueing: boolean;
}): React.JSX.Element {
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const suitLabels = hasSuitLabels(variant);
  const dragging = zoneState !== "idle";

  return (
    // In the wide layout, one column of stacks. In the phone layout, the stacks, the deck, and the
    // tokens are one row.
    <div
      className="tw:flex tw:shrink-0 tw:flex-col tw:items-center"
      style={{ gap: PLAY_AREA_GAP }}
    >
      <div
        className="tw:contents tw:phone:flex tw:phone:items-start"
        style={
          {
            gap: PLAY_AREA_GAP,
            "--play-stacks-padding": `${PLAY_STACKS_PADDING}px`,
          } as React.CSSProperties
        }
      >
        <section
          aria-label="Play stacks"
          className="tw:relative tw:flex tw:flex-col tw:items-center tw:self-stretch"
          // The clue rail runs halfway between this box and the hands (see "Hands.tsx").
          data-play-stacks
          ref={tooltipRef(dragging ? undefined : "Play stacks")}
          style={{ padding: PLAY_STACKS_PADDING }}
        >
          <div
            className="tw:relative tw:flex tw:flex-col tw:phone:flex-row tw:phone:flex-wrap"
            style={{
              columnGap: PLAY_STACK_GAP,
              rowGap: PLAY_STACK_PILE_GAP,
            }}
          >
            {stacks.map((stack) => {
              const suit = variant.suits[stack.suitIndex];
              const name = suit?.displayName ?? "";
              // As on the classic screen, a play stack describes its suit: its name, and the rules
              // that make it special.
              const descriptionHtml =
                getSuitDescriptionHtml(variant, stack.suitIndex) ?? "";

              // What lies under the top card: the card below it, or else the empty stack. It stays
              // in place while a newly played card moves on top of it.
              const belowRank = stack.belowRank ?? stack.baseRank;
              const below =
                belowRank === undefined ? (
                  <div
                    // The border cuts the triangles of a suit that several colors touch.
                    className="tw:relative tw:box-border tw:flex tw:items-center tw:justify-center tw:overflow-hidden tw:border-2 tw:border-solid tw:border-game-line"
                    style={{
                      width: cardWidth,
                      height,
                      borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
                      ...(suit !== undefined
                        && getEmptyStackStyle(suit, colorblindMode)),
                    }}
                  >
                    {suit !== undefined && suit.clueColors.length > 1 && (
                      <DualColorTriangles
                        colorblindMode={colorblindMode}
                        colors={suit.clueColors}
                        width={cardWidth}
                      />
                    )}
                    {suit !== undefined && (
                      <Pip
                        shadow
                        size={cardWidth * 0.6}
                        suit={suit}
                        variant={variant}
                      />
                    )}
                  </div>
                ) : (
                  <CardFace
                    colorblindMode={colorblindMode}
                    // The card under the top card lies on the rest of the stack.
                    pile={Math.max(stack.count - 2, 0)}
                    rank={belowRank}
                    suitIndex={stack.suitIndex}
                    variant={variant}
                    width={cardWidth}
                  />
                );

              const abbreviation =
                getSuitAbbreviations(variant)[stack.suitIndex];
              const topNotesHtml =
                stack.topOrder === undefined
                  ? undefined
                  : notes.notesHtml.get(stack.topOrder);
              const stackBaseOrder = getNotedStackBase(
                variant,
                stack.suitIndex,
              );

              return (
                <div
                  // In a column, the labels have the same space on the right, so that the stacks
                  // stay in line with the deck below them.
                  className={
                    suitLabels
                      ? "tw:relative tw:px-(--suit-label-space) tw:phone:px-0"
                      : undefined
                  }
                  key={stack.suitIndex}
                  style={suitLabels ? SUIT_LABEL_VARIABLES : undefined}
                >
                  <div
                    aria-label={
                      stack.topRank === undefined
                        ? `${name}: nothing played`
                        : describeCard(variant, stack.suitIndex, stack.topRank)
                    }
                    className="tw:relative"
                    // A right-click on an empty stack draws an arrow on its stack base, as on the
                    // classic screen (see "arrowAnchor.ts").
                    data-stack-base-arrow={getStackBase(
                      variant,
                      stack.suitIndex,
                    )}
                    // A misplayed card launches over its stack (see "playMotion.ts").
                    data-stack-slot={stack.suitIndex}
                    ref={tooltipRefHtml(dragging ? undefined : descriptionHtml)}
                    role="img"
                  >
                    {stackBaseOrder === undefined ? (
                      // Alt + right-click changes the stack base in a hypothetical (see
                      // "cardClicks.ts").
                      <div
                        data-stack-base={getStackBase(variant, stack.suitIndex)}
                      >
                        {below}
                      </div>
                    ) : (
                      <CardNote notes={notes} order={stackBaseOrder}>
                        <div data-stack-base={stackBaseOrder}>{below}</div>
                      </CardNote>
                    )}
                    {stack.topRank !== undefined && (
                      <div
                        // A click on the card shows the turn on which it was played (see
                        // "cardClicks.ts").
                        className="tw:absolute tw:inset-0 tw:cursor-pointer"
                        data-card-order={stack.topOrder}
                        data-card-place={`${STACK_PLACE_PREFIX}${stack.suitIndex}`}
                        data-play-stack
                      >
                        {stack.topOrder === undefined ? undefined : (
                          <CardNote
                            // The note of the top card comes first, and then the description of its
                            // suit, as on the classic screen. The notes are a block, so one line
                            // break leaves a blank line after them.
                            notes={
                              topNotesHtml === undefined
                                ? notes
                                : {
                                    ...notes,
                                    notesHtml: new Map(notes.notesHtml).set(
                                      stack.topOrder,
                                      `${topNotesHtml}<br>${descriptionHtml}`,
                                    ),
                                  }
                            }
                            order={stack.topOrder}
                          >
                            <CardFace
                              colorblindMode={colorblindMode}
                              note={topNotesHtml !== undefined}
                              noteUnread={notes.unreadNotes.has(stack.topOrder)}
                              pile={stack.count - 1}
                              rank={stack.topRank}
                              suitIndex={stack.suitIndex}
                              variant={variant}
                              width={cardWidth}
                            />
                          </CardNote>
                        )}
                        {movedCard !== undefined
                          && movedCard.order === stack.topOrder && (
                            <span
                              aria-hidden="true"
                              // The outline goes over the stacks next to it.
                              className="tw:pointer-events-none tw:absolute tw:inset-0 tw:z-10 tw:outline-4 tw:outline-offset-4 tw:outline-white tw:outline-solid"
                              data-moved-card-marker
                              style={{
                                borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
                              }}
                            />
                          )}
                        {movedCard !== undefined
                          && movedCard.order === stack.topOrder
                          && movedCard.slot !== undefined && (
                            <SlotTab
                              cardWidth={cardWidth}
                              label={movedCard.label}
                              playerName={movedCard.playerName}
                              slot={movedCard.slot}
                            />
                          )}
                      </div>
                    )}
                    {stack.label !== "" && (
                      <StackLabel cardWidth={cardWidth} text={stack.label} />
                    )}
                  </div>
                  {suitLabels
                    && suit !== undefined
                    && abbreviation !== undefined && (
                      <SuitLabel
                        abbreviation={abbreviation}
                        colorblindMode={colorblindMode}
                        descriptionHtml={descriptionHtml}
                        showTooltip={!dragging}
                        suit={suit}
                      />
                    )}
                </div>
              );
            })}
            {hole !== undefined && (
              <Hole
                cardWidth={cardWidth}
                colorblindMode={colorblindMode}
                hole={hole}
                variant={variant}
              />
            )}
          </div>
          <ZoneLabel
            state={zoneState}
            text={queueing ? "Queue Play" : "Play"}
            unavailableText={queueing ? "Queue Play" : "Play"}
          />
        </section>
        {deck}
      </div>
    </div>
  );
}

/**
 * The order of the stack base of a suit. Stack bases use the orders after the final card in the
 * deck.
 */
export function getStackBase(
  variant: Variant,
  suitIndex: SuitIndex,
): CardOrder {
  return (getTotalCardsInDeck(variant) + suitIndex) as CardOrder;
}

/**
 * The order of the stack base of a suit, when it takes notes: only in "Throw It in a Hole"
 * variants, as on the classic screen.
 */
export function getNotedStackBase(
  variant: Variant,
  suitIndex: SuitIndex,
): CardOrder | undefined {
  return variant.throwItInAHole ? getStackBase(variant, suitIndex) : undefined;
}

/**
 * A key for a row of the discard pile that stays the same while the row has cards. The first card
 * of the row does not work: the row is in order of rank, so a lower card that joins the row would
 * change the key. Then React would make every card of the row again, which ends its animation and
 * loses a note that the viewer is typing.
 */
function getDiscardRowKey(row: readonly DiscardView[]): number {
  return Math.min(...row.map((card) => card.order));
}

/**
 * The discarded cards, one row for each suit, where the player drops a card to discard it. Each
 * card is a button that shows the turn on which it was discarded. The pile keeps room for a row of
 * every suit, so that it stays the same size as cards are discarded. A row that would be wider than
 * the pile overlaps its cards more, so that it still fits.
 */
export function DiscardPile({
  rows,
  variant,
  cardCounts,
  colorblindMode,
  cardWidth,
  zoneState,
  atMaxClues,
  turnPlayerName,
  doubleDiscardText,
  onShowDiscard,
  notes,
  movedCard,
  queueing,
}: {
  readonly rows: ReadonlyArray<readonly DiscardView[]>;
  readonly variant: Variant;
  readonly cardCounts: CardCounts;
  readonly colorblindMode: boolean;
  readonly cardWidth: number;
  readonly zoneState: ZoneState;

  /** Whether the team has every clue token, so that no one can discard. */
  readonly atMaxClues: boolean;

  /** The name of the player whose turn it is, or undefined when the game is over. */
  readonly turnPlayerName: string | undefined;

  /**
   * The warning, if the last discard makes a "Double Discard" situation, which the pile shows with
   * the "Enable H-Group features" setting, as on the classic screen.
   */
  readonly doubleDiscardText: string | undefined;
  readonly onShowDiscard: (order: CardOrder) => void;
  readonly notes: CardNotes;

  /** The card discarded or misplayed on the last move, if there was one. */
  readonly movedCard: MovedCard | undefined;

  /** Whether a card dropped here is queued, since it is another player's turn. */
  readonly queueing: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const showNoDiscard = atMaxClues;
  const showDoubleDiscard = doubleDiscardText !== undefined && !atMaxClues;
  const noDiscardAppeared = useAppeared(showNoDiscard);
  const doubleDiscardAppeared = useAppeared(showDoubleDiscard);

  // As on the classic screen, each row covers all of the row above but its ranks.
  const rowStep =
    cardWidth * (RANK_BOTTOM_PER_WIDTH + DISCARD_ROW_GAP_PER_WIDTH);
  const rowsHeight = height + (variant.suits.length - 1) * rowStep;
  const [rowsElement, setRowsElement] = useState<HTMLDivElement | null>(null);
  const rowsWidth = useElementSize(rowsElement).width;
  const { columns, numColumns } = getDiscardColumns(rows, variant, cardCounts);
  const maxCardStep = cardWidth * (1 - DISCARD_OVERLAP_PER_WIDTH);
  // Before the rows are measured, their width is 0.
  const cardStep =
    rowsWidth === 0 || numColumns <= 1
      ? maxCardStep
      : Math.min(maxCardStep, (rowsWidth - cardWidth) / (numColumns - 1));

  return (
    <section
      aria-label="Discards"
      className="tw:relative tw:box-border tw:flex tw:flex-col tw:gap-3 tw:rounded-game-panel tw:px-4.5 tw:py-4"
      // A right-click beside the cards points the arrow at the pile (see "arrowAnchor.ts").
      data-discard-pile
      ref={tooltipRefHtml(
        getDiscardPileTooltipHtml(
          zoneState,
          showNoDiscard,
          showDoubleDiscard ? doubleDiscardText : undefined,
          turnPlayerName,
        ),
      )}
    >
      {/* While the player drags a card, the well of the pile fades out, so that the pile is part of
          the dark box of the discard column behind it (see "DropZones.tsx"). */}
      <div
        aria-hidden="true"
        className={`tw:pointer-events-none tw:absolute tw:inset-0 tw:rounded-[inherit] ${WELL_CLASS} ${
          reducedMotion ? "" : "tw:transition-opacity tw:ease-out"
        } ${zoneState === "idle" ? "" : "tw:opacity-0"}`}
        style={{ transitionDuration: `${DROP_ZONE_FADE_MILLISECONDS}ms` }}
      />
      {/* A faint trash can behind the cards names the pile without a heading. At max clues, a
          red sign takes its place, to show that no one can discard. */}
      {showNoDiscard ? (
        <NoDiscardSign
          appeared={noDiscardAppeared}
          covered={zoneState === "blocked"}
          size={cardWidth * 1.5}
        />
      ) : (
        <i
          aria-hidden="true"
          className={`fas fa-trash-can tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-1/2 tw:-translate-1/2 tw:text-game-text ${
            isRefusing(zoneState) ? "tw:opacity-10" : "tw:opacity-20"
          } ${reducedMotion ? "" : "tw:transition-opacity tw:ease-out"}`}
          data-discard-pile-icon
          style={{
            fontSize: cardWidth * 1.125,
            transitionDuration: `${DROP_ZONE_FADE_MILLISECONDS}ms`,
          }}
        />
      )}
      <div
        className={`tw:relative tw:flex ${
          isRefusing(zoneState) ? "tw:opacity-60" : ""
        } ${reducedMotion ? "" : "tw:transition-opacity tw:ease-out"}`}
        style={{
          height: rowsHeight,
          transitionDuration: `${DROP_ZONE_FADE_MILLISECONDS}ms`,
        }}
      >
        {colorblindMode && (
          <DiscardRowLetters
            cardWidth={cardWidth}
            rows={rows}
            rowStep={rowStep}
            variant={variant}
          />
        )}
        <div
          className="tw:relative tw:flex tw:min-w-0 tw:flex-1 tw:flex-col"
          ref={setRowsElement}
        >
          {rows.map((row, rowIndex) => (
            <div
              className="tw:flex"
              key={getDiscardRowKey(row)}
              style={{
                marginTop: rowIndex === 0 ? 0 : rowStep - height,
              }}
            >
              {row.map((card, i) => {
                const column = columns.get(card.order) ?? 0;
                const previousCard = row[i - 1];
                const previousColumn =
                  previousCard === undefined
                    ? undefined
                    : (columns.get(previousCard.order) ?? 0);
                const moved = movedCard?.order === card.order;
                return (
                  <CardNote
                    className="tw:shrink-0"
                    key={card.order}
                    notes={notes}
                    order={card.order}
                    style={{
                      marginLeft:
                        previousColumn === undefined
                          ? column * cardStep
                          : (column - previousColumn) * cardStep - cardWidth,
                    }}
                  >
                    {/* The card moves on this element, and the button inside it rises under the
                        mouse. The move must be on an element without a transition: Firefox
                        starts a transition from the moving card each time the card is measured
                        (see "holdStill" in "cardMotion.ts"), and the card jumps. */}
                    <div
                      className="tw:relative"
                      data-card-order={card.order}
                      data-card-place={`${DISCARD_PLACE_PREFIX}${rowIndex}-${i}`}
                    >
                      <button
                        aria-label={`${describeCard(variant, card.suitIndex, card.rank)}. Show the turn it was discarded.`}
                        className={`tw:relative tw:block tw:cursor-pointer tw:border-0 tw:bg-transparent tw:p-0 tw:transition-transform ${HOVER_CLASS} tw:hover:-translate-y-1.5 tw:focus-visible:-translate-y-1.5`}
                        onClick={() => {
                          onShowDiscard(card.order);
                        }}
                        style={{
                          borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
                        }}
                        type="button"
                      >
                        <CardFace
                          colorblindMode={colorblindMode}
                          note={notes.notesHtml.has(card.order)}
                          noteUnread={notes.unreadNotes.has(card.order)}
                          rank={card.rank}
                          suitIndex={card.suitIndex}
                          suitLetterHidden
                          variant={variant}
                          width={cardWidth}
                        />
                        {moved && colorblindMode && (
                          // While the card moves to the pile, it still shows its suit's letter, as
                          // it did in the hand. The letter goes when the card lands.
                          <div
                            aria-hidden
                            className="tw:pointer-events-none tw:absolute tw:inset-0 tw:opacity-0"
                            data-moving-card-face
                          >
                            <CardFace
                              colorblindMode
                              note={notes.notesHtml.has(card.order)}
                              noteUnread={notes.unreadNotes.has(card.order)}
                              rank={card.rank}
                              suitIndex={card.suitIndex}
                              variant={variant}
                              width={cardWidth}
                            />
                          </div>
                        )}
                        {moved && (
                          // The moved card stays under the cards that cover it, so that their ranks
                          // still show. Its outline goes around the part of it that shows, over the
                          // cards around it.
                          <DiscardMovedOutline
                            cornerRadius={cardWidth * CARD_CORNER_PER_WIDTH}
                            rects={getVisibleDiscardRects(
                              rows,
                              columns,
                              rowIndex,
                              i,
                              {
                                cardWidth,
                                cardHeight: height,
                                cardStep,
                                rowStep,
                              },
                            )}
                          />
                        )}
                        {moved && movedCard.slot !== undefined && (
                          <SlotTab
                            cardWidth={cardWidth}
                            label={movedCard.label}
                            playerName={movedCard.playerName}
                            slot={movedCard.slot}
                          />
                        )}
                      </button>
                    </div>
                  </CardNote>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {zoneState === "blocked" && <NoEntrySign />}
      <ZoneLabel
        state={zoneState}
        text={queueing ? "Queue Discard" : "Discard"}
        unavailableText="No discarding at max clues"
      />
      {/* At max clues, a red border shows that no one can discard, before anyone picks up a
          card and while they drag one. It is last, so that the well does not darken it. */}
      {showNoDiscard && <NoDiscardOutline appeared={noDiscardAppeared} />}
      {showDoubleDiscard && (
        <DoubleDiscardOutline
          appeared={doubleDiscardAppeared}
          hovered={zoneState === "hovered"}
        />
      )}
    </section>
  );
}

/**
 * A suit's letter, painted with the brush of the ranks on the cards, as tall as their paint (see
 * `RANK_GLYPH_BOX`).
 */
function SuitLetterGlyph({
  letter,
  height,
}: {
  readonly letter: string;
  readonly height: number;
}): React.JSX.Element | null {
  const glyph = getBrushGlyph(letter);
  if (glyph === undefined) {
    return null;
  }
  const boxHeight = RANK_GLYPH_BOX.bottom - RANK_GLYPH_BOX.top;
  const width = glyph.right - glyph.left;
  return (
    <svg
      className="tw:overflow-visible tw:fill-game-text"
      data-suit-letter={letter}
      height={height}
      viewBox={`${glyph.left} ${RANK_GLYPH_BOX.top} ${width} ${boxHeight}`}
      width={(height * width) / boxHeight}
    >
      <path d={glyph.path} />
    </svg>
  );
}

/**
 * In colorblind mode, the letter of each row's suit, level with the ranks of its cards. The cards
 * leave out the letter, since each card covers all of the card before it but its rank.
 */
function DiscardRowLetters({
  rows,
  variant,
  cardWidth,
  rowStep,
}: {
  readonly rows: ReadonlyArray<readonly DiscardView[]>;
  readonly variant: Variant;
  readonly cardWidth: number;
  readonly rowStep: number;
}): React.JSX.Element {
  const rankTop = cardWidth * CORNER_INSET_PER_WIDTH;
  const rankHeight = cardWidth * RANK_BOTTOM_PER_WIDTH - rankTop;
  return (
    <div
      aria-hidden="true"
      className="tw:flex tw:shrink-0 tw:flex-col tw:pr-1.5"
    >
      {rows.map((row) => {
        const suitIndex = row[0]?.suitIndex;
        const suit =
          suitIndex === undefined ? undefined : variant.suits[suitIndex];
        return (
          <div
            className="tw:flex tw:shrink-0 tw:items-center tw:justify-center"
            key={getDiscardRowKey(row)}
            style={{
              height: rankHeight,
              marginTop: rankTop,
              marginBottom: rowStep - rankTop - rankHeight,
            }}
          >
            {suit !== undefined && (
              <SuitLetterGlyph
                height={rankHeight}
                letter={getSuitAbbreviationForVariant(suit, variant)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The tooltip of the discard pile, in HTML. It has none while the player drags a card. A second
 * line explains why the player whose turn it is cannot discard or warns of a Double Discard, like
 * the tooltip of the clue tokens.
 */
function getDiscardPileTooltipHtml(
  zoneState: ZoneState,
  noDiscard: boolean,
  doubleDiscardText: string | undefined,
  // When the game is over, it is no one's turn.
  turnPlayerName = "no one",
): string | undefined {
  if (zoneState !== "idle") {
    return undefined;
  }
  const lines = ["Discard pile"];
  if (noDiscard) {
    lines.push(getNoDiscardText(turnPlayerName));
  } else if (doubleDiscardText !== undefined) {
    lines.push(escapeHtml(doubleDiscardText));
  }
  // The tooltip is narrow, so that the long Double Discard warning wraps as in a paragraph.
  return `<div class="tw:max-w-80">${lines.join("<br>")}</div>`;
}

/** How long the discard pile pulses when the team gets to max clues, in milliseconds. */
const NO_DISCARD_PULSE_MILLISECONDS = 900;

/**
 * In a "Double Discard" situation, a yellow border warns the next player before they discard. It
 * fades in and out. It also fades out while the held card is over the discard box, so that only the
 * ring of the box shows where the card drops.
 */
function DoubleDiscardOutline({
  appeared,
  hovered,
}: {
  /** Whether the situation started while the screen showed (see `useAppeared`). */
  readonly appeared: boolean;
  readonly hovered: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  useFade(ref, {
    reducedMotion,
    fadesIn: appeared,
  });
  return (
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:rounded-[inherit] tw:outline-2 tw:-outline-offset-2 tw:outline-game-caution/80 tw:outline-solid"
      data-double-discard
      ref={ref}
      style={{
        opacity: hovered ? 0 : 1,
        transition: reducedMotion ? undefined : getOpacityTransition(!hovered),
      }}
    />
  );
}

/**
 * The border and tint of the discard pile at max clues. They are red and solid, so that they look
 * stronger than the yellow border of a Double Discard, which only warns. When they show, the border
 * pulses once, so that the players notice that no one can discard. "Reduced motion" leaves out the
 * pulse.
 */
function NoDiscardOutline({
  appeared,
}: {
  /** Whether the team got to max clues while the screen showed (see `useAppeared`). */
  readonly appeared: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  // It fades out when the team can discard again.
  useFade(ref, {
    reducedMotion,
    fadesIn: appeared,
  });
  useEntrance(ref, {
    appeared,
    reducedMotion,
    play: (outline) => [
      outline.animate(
        [
          { boxShadow: "inset 0 0 0 12px var(--critical)" },
          { boxShadow: "inset 0 0 0 0 transparent" },
        ],
        {
          duration: NO_DISCARD_PULSE_MILLISECONDS,
          easing: "ease-out",
        },
      ),
    ],
  });

  return (
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:rounded-[inherit] tw:bg-critical/8 tw:outline-3 tw:-outline-offset-3 tw:outline-critical tw:outline-solid"
      data-no-discard
      ref={ref}
    />
  );
}

/** The opacity of the small sign in the discard pile at max clues, so that it stays faint. */
const NO_DISCARD_SIGN_OPACITY = 0.6;

/**
 * The faint sign behind the cards of the discard pile at max clues. It is the sign that shows over
 * the pile when a player tries to discard then. When it shows, it pops in, except with "Reduced
 * motion".
 */
function NoDiscardSign({
  appeared,
  covered,
  size,
}: {
  /** Whether the team got to max clues while the screen showed (see `useAppeared`). */
  readonly appeared: boolean;
  /**
   * Whether the large sign shows over the pile (see `NoEntrySign`). Then this sign fades out, so
   * that the pile does not show two circles.
   */
  readonly covered: boolean;
  readonly size: number;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ref = useRef<SVGSVGElement>(null);
  useEntrance(ref, {
    appeared,
    reducedMotion,
    play: (sign) => [
      sign.animate(
        [
          {
            opacity: 0,
            scale: 0.6,
          },
          {
            opacity: 1,
            scale: 1.12,
            offset: 0.6,
          },
          {
            opacity: 1,
            scale: 1,
          },
        ],
        {
          duration: NO_DISCARD_PULSE_MILLISECONDS / 2,
          easing: "ease-out",
        },
      ),
    ],
  });

  return (
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-1/2 tw:-translate-1/2"
      data-discard-pile-icon
      style={{
        width: size,
        height: size,
        opacity: covered ? 0 : NO_DISCARD_SIGN_OPACITY,
        transition: reducedMotion ? undefined : getOpacityTransition(!covered),
      }}
    >
      <NoEntrySvg className="tw:size-full tw:text-critical" ref={ref} />
    </div>
  );
}

/** A circle with a slash. */
function NoEntrySvg({
  className,
  ref,
}: {
  readonly className: string;
  readonly ref?: React.Ref<SVGSVGElement>;
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className={className}
      ref={ref}
      viewBox="0 0 100 100"
    >
      <circle
        cx={50}
        cy={50}
        fill="none"
        r={45}
        stroke="currentColor"
        strokeWidth={8}
      />
      <path d="M18.2 18.2 81.8 81.8" stroke="currentColor" strokeWidth={8} />
    </svg>
  );
}

/**
 * The sign over the discard pile while the player holds a card over it and the team cannot discard.
 * It is a circle with a slash, not an X, because an X on this screen is a strike. It is red, like
 * the border of the pile at max clues. It is larger than the held card, so that the card does not
 * cover it. It is in the middle of the pile, around the label.
 */
function NoEntrySign(): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  // It fades in and out as the card moves over the pile and away.
  const ref = useRef<HTMLDivElement>(null);
  // The sign shows only while the viewer holds a card over the pile.
  useFade(ref, {
    reducedMotion,
    fadesIn: true,
  });
  return (
    <div
      className="tw:pointer-events-none tw:absolute tw:inset-3 tw:z-10"
      ref={ref}
    >
      <NoEntrySvg className="tw:size-full tw:text-critical tw:drop-shadow-[0_2px_6px_rgb(0_0_0/60%)]" />
    </div>
  );
}
