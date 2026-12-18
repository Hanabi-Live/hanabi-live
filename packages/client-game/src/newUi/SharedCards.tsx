import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { CARD_BACK_STYLE } from "@hanabi-live/client-core/cardBack.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getColorTransition,
  getOpacityTransition,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import {
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
} from "@hanabi-live/client-core/Tooltip.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type {
  CardCounts,
  CardOrder,
  EndCondition,
  Rank,
  Suit,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import {
  getNumCopiesInDeck,
  getTotalCardsInDeck,
  MAX_CLUES,
  MAX_STRIKES,
} from "@hanabi-live/game";
import { eRange } from "complete-common";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  getSuitAbbreviationForVariant,
  getSuitAbbreviations,
} from "../abbreviations.ts";
import type { GameEnd } from "../gameEnd.ts";
import { getGameEndTooltipHtml } from "../gameEnd.ts";
import { PACE_HIGH_RISK_COLOR } from "../paceRiskColor.ts";
import { getSuitDescriptionHtml } from "../suitDescription.ts";
import { shouldShowSuitNames } from "../variantDrawing.ts";
import { getBrushGlyph, RANK_GLYPH_BOX } from "./brushGlyphs.ts";
import {
  CardFace,
  CORNER_INSET_PER_WIDTH,
  describeCard,
  DualColorTriangles,
  PossibleCardsBubble,
  RANK_BOTTOM_PER_WIDTH,
} from "./Card.tsx";
import { isDragClick } from "./cardClicks.ts";
import {
  DISCARD_PLACE_PREFIX,
  HOLE_PLACE,
  STACK_PLACE_PREFIX,
} from "./cardMotion.ts";
import type { CardNotes } from "./CardNote.tsx";
import { CardNote } from "./CardNote.tsx";
import { ClueTokenIcon } from "./ClueTokenIcon.tsx";
import { DROP_ZONE_FADE_MILLISECONDS } from "./DropZones.tsx";
import { useCloseOnOutsideClick, useElementSize } from "./hooks.ts";
import { Menu } from "./Menu.tsx";
import { useAppeared, useEntrance, useFade } from "./motion.ts";
import {
  HOVER_CLASS,
  MENU_ICON_CLASS,
  MENU_ICON_ITEM_CLASS,
  WELL_CLASS,
} from "./surfaces.ts";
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
  readonly reducedMotion: boolean;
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
  reducedMotion,
}: ZoneLabelProps): React.JSX.Element {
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

/** The deck, or the result of the game in its place on the turn on which the game ended. */
export function TableDeck({
  deck,
  cardWidth,
  gameEnd,
}: {
  readonly deck: DeckProps;
  readonly cardWidth: number;

  /** How the game ended, on the turn on which it ended. It takes the place of the deck. */
  readonly gameEnd: GameEnd | undefined;
}): React.JSX.Element {
  // The result turns over only when the game reaches its end on this screen. It does not when the
  // screen opens on the last turn, such as in a replay.
  const resultAppeared = useAppeared(gameEnd !== undefined);

  return gameEnd === undefined ? (
    <Deck {...deck} cardWidth={cardWidth} />
  ) : (
    <DeckResult
      appeared={resultAppeared}
      cardWidth={cardWidth}
      gameEnd={gameEnd}
      reducedMotion={deck.reducedMotion}
    />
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
  reducedMotion,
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
  readonly reducedMotion: boolean;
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
            reducedMotion={reducedMotion}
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
 * How far each card under the top of the deck shows below and to the right of the card above it, in
 * CSS pixels.
 */
const DECK_EDGE_OFFSET = 2;

/** The opacity of the deck's top card while the player holds it. */
const HELD_DECK_OPACITY = 0.3;

/**
 * How many card edges show under the top of the deck, by the cards left: the most at the start,
 * fewer as it runs low, and none for the last card. Each entry is the fewest cards for its edges.
 */
const DECK_EDGES = [
  {
    minCards: 20,
    edges: 3,
  },
  {
    minCards: 8,
    edges: 2,
  },
  {
    minCards: 2,
    edges: 1,
  },
] as const;

/** The most room that the edges under the top of the deck take, below and to the right of it. */
export const DECK_PILE_DEPTH = DECK_EDGES[0].edges * DECK_EDGE_OFFSET;

function getDeckEdges(cardsInDeck: number): number {
  return DECK_EDGES.find((entry) => cardsInDeck >= entry.minCards)?.edges ?? 0;
}

/** The back of one card, such as the last card of the deck while the player holds it. */
export function CardBack({
  width,
}: {
  readonly width: number;
}): React.JSX.Element {
  return (
    <div
      className="tw:box-border tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80"
      style={{
        ...CARD_BACK_STYLE,
        width,
        height: width * CARD_HEIGHT_PER_WIDTH,
        borderRadius: width * CARD_CORNER_PER_WIDTH,
      }}
    />
  );
}

/** The size of the count of cards in the deck, in card widths. */
const CARDS_LEFT_SIZE = 0.5;

/**
 * The size of the empty count of cards and of the turns left on the empty deck, and of their
 * captions, in card widths.
 */
const EMPTY_CARDS_LEFT_SIZE = 0.3;
const TURNS_LEFT_SIZE = 0.4;
const TURNS_LEFT_CAPTION_SIZE = 0.17;

/**
 * A warning pulse: the element grows and shrinks back once. The deck pulses when it gets down to
 * its last card and when it runs out, and the clue count when it reaches a limit (see `ClueLimit`).
 */
const WARNING_PULSE_MILLISECONDS = 600;
const WARNING_PULSE_SCALE = 1.35;

/** Plays the warning pulse on an element (see `WARNING_PULSE_MILLISECONDS`). */
function pulseWarning(element: HTMLElement | null) {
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
 * How the player plays the last card of the deck, when the "Bottom-Deck Blind Plays" option allows
 * it on their turn.
 */
interface DeckPlay {
  /** Whether the player holds the card, so that it is not on the deck. */
  readonly held: boolean;

  /** Whether the menu that plays the card is open. */
  readonly menuOpen: boolean;

  /**
   * Whether the card can be discarded now, or `undefined` when it cannot be discarded at all. Only
   * an inverted suit, which plays when it is discarded, can be.
   */
  readonly canDiscard: boolean | undefined;

  /** Starts to drag the card. A tap opens the menu instead (`onTap`). */
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onTap: () => void;
  readonly onCloseMenu: () => void;
  readonly onPlay: () => void;
  readonly onDiscard: () => void;
}

export interface DeckProps {
  readonly cardsInDeck: number;

  /**
   * The turns left in the game once the deck is empty, or `undefined` if the game has no final
   * round (as in "All or Nothing").
   */
  readonly turnsLeft: number | undefined;

  /** Whether the game has the "Bottom-Deck Blind Plays" option. */
  readonly deckPlays: boolean;

  /** How the player plays the last card of the deck, when they can. */
  readonly play: DeckPlay | undefined;

  /**
   * Which cards can still be in the deck, while the deck shows them, or `undefined` while it shows
   * its back.
   */
  readonly empathy: DeckEmpathy | undefined;

  /**
   * The viewer holds the pointer down on the deck to see which cards can still be in it, or lets
   * go.
   */
  readonly onHoldEmpathy: (held: boolean) => void;

  /** Whether the deck shows its bubble of possible cards while it shows them. */
  readonly showPossibleCards: boolean;

  /** The width of a card in a hand, so that the deck's bubble of possible cards is as large. */
  readonly handCardWidth: number;
  readonly colorblindMode: boolean;
  readonly variant: Variant;
  readonly reducedMotion: boolean;
}

/**
 * The tooltip of the deck, as HTML: the cards or turns left, and what the player can do with it.
 */
function getDeckTooltip(
  cardsInDeck: number,
  turnsLeft: number | undefined,
  deckPlays: boolean,
  play: DeckPlay | undefined,
): string {
  const lines: string[] = [];
  if (cardsInDeck > 0) {
    lines.push(
      `<strong>${cardsInDeck}</strong> ${cardsInDeck === 1 ? "card" : "cards"} left in the deck.`,
    );
  } else if (turnsLeft === undefined) {
    lines.push("The deck is empty.");
  } else {
    lines.push(
      `The deck is empty. <strong>${turnsLeft}</strong> ${turnsLeft === 1 ? "turn" : "turns"} left, then the game ends.`,
    );
  }

  if (deckPlays) {
    lines.push(
      "Bottom-Deck Blind Plays: the player who would draw the last card can play it from the deck instead.",
    );
  }
  if (play !== undefined) {
    lines.push(
      "Drag the deck to the play stacks, or tap it, to play its last card.",
    );
  } else if (cardsInDeck > 0) {
    lines.push(
      "Hold the mouse button down on the deck to see which cards can still be in it.",
    );
  }

  // The tooltip is narrow, so that its lines wrap as in a paragraph.
  return `<div class="tw:max-w-80">${lines.join("<br>")}</div>`;
}

/**
 * The deck: a pile of face-down cards with the number left on top, which gets thinner as it runs
 * low. Once it is empty, it is an empty slot, like an empty play stack, that shows 0 cards and the
 * turns left in the game, as on the classic screen.
 *
 * Held down, it shows which cards can still be in it. When the player can play its last card, it
 * glows in the color of the player's turn, and the player drags it to the play stacks.
 */
function Deck({
  cardsInDeck,
  turnsLeft,
  deckPlays,
  play,
  empathy,
  onHoldEmpathy,
  showPossibleCards,
  handCardWidth,
  colorblindMode,
  variant,
  reducedMotion,
  cardWidth,
}: DeckProps & { readonly cardWidth: number }): React.JSX.Element {
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const edges = getDeckEdges(cardsInDeck);
  const empty = cardsInDeck === 0;
  // Whoever draws the last card starts the final round, so the last card stands out: its count and
  // caption are orange, an orange line runs inside its edge, and they pulse once when the deck gets
  // down to it. The line is inside the card, and the pulse ends, so that they do not look like the
  // glow around the card that the player can play with "Bottom-Deck Blind Plays". When the deck
  // runs out, the turns left pulse once in the same way, since the final round starts. A game
  // without a final round pulses its 0 instead.
  const lastCard = cardsInDeck === 1;
  const faceRef = useRef<HTMLSpanElement>(null);
  const lastCardsInDeck = useRef(cardsInDeck);
  useEffect(() => {
    const before = lastCardsInDeck.current;
    lastCardsInDeck.current = cardsInDeck;
    // The pulse is decoration, so "Reduced motion" leaves it out.
    if (reducedMotion || cardsInDeck >= before || cardsInDeck > 1) {
      return;
    }
    pulseWarning(faceRef.current);
  }, [cardsInDeck, reducedMotion]);
  const finalRound = empty && turnsLeft !== undefined;
  const turns = turnsLeft === 1 ? "turn" : "turns";
  const showEmpathy = empathy !== undefined && !empty;
  // The cards that the deck showed last, so that they can fade out over its back when the viewer
  // lets go, as the hands fade (see "Hands.tsx").
  const [shownEmpathy, setShownEmpathy] = useState(empathy);
  if (empathy !== undefined && empathy !== shownEmpathy) {
    setShownEmpathy(empathy);
  }
  // The top card of the deck, which the bubble of possible cards points at while the pointer is
  // over it. The deck tracks the pointer even without a bubble, so that the bubble opens when the
  // viewer holds Space over it, as over a card in a hand.
  const [top, setTop] = useState<HTMLElement>();
  // The top card becomes a button when the player can play it, and a new element replaces the old
  // one. The bubble must point at the new one.
  const topRef = useCallback(
    (element: HTMLElement | null) => {
      if (element !== null && top !== undefined) {
        setTop(element);
      }
    },
    [top],
  );
  const [hovered, setHovered] = useState(false);
  const held = play?.held === true;
  // The glow that says that the player can play the last card fades out when they no longer can,
  // such as when their turn ends. It stays on the page until it has faded out.
  const glowShown = play !== undefined && !held;
  const [glowMounted, setGlowMounted] = useState(glowShown);
  if (glowShown && !glowMounted) {
    setGlowMounted(true);
  } else if (play === undefined && glowMounted && reducedMotion) {
    setGlowMounted(false);
  }
  const glowGoing = play === undefined && glowMounted;
  useEffect(() => {
    if (!glowGoing) {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setGlowMounted(false);
    }, CLOSE_DURATION_IN_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [glowGoing]);

  // A tap anywhere else closes the menu.
  const menuOpen = play?.menuOpen === true;
  const onCloseMenu = play?.onCloseMenu;
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const setMenuOpen = useCallback(
    (open: boolean) => {
      if (!open) {
        onCloseMenu?.();
      }
    },
    [onCloseMenu],
  );
  useCloseOnOutsideClick(menuOpen, menuContainerRef, setMenuOpen);
  // In the final round, only the border of the empty slot is faint, so that the turns left stand
  // out.
  let emptyStyle = "";
  if (finalRound) {
    emptyStyle = "tw:border-game-line/60";
  } else if (empty) {
    emptyStyle = "tw:border-game-line tw:opacity-60";
  }

  function onPointerEnter(event: React.PointerEvent<HTMLElement>) {
    setTop(event.currentTarget);
    setHovered(true);
  }

  function onPointerLeave() {
    setHovered(false);
    onHoldEmpathy(false);
  }

  const bubble = (
    <PossibleCardsBubble
      anchor={top}
      bubble={empathy?.possibleCards}
      cardWidth={handCardWidth}
      colorblindMode={colorblindMode}
      open={
        showEmpathy
        && showPossibleCards
        && hovered
        && empathy.possibleCards.suits.length > 0
      }
      variant={variant}
    />
  );

  // The face that shows which cards can still be in the deck covers the deck's back and its count.
  // It fades in and out, as fast as a tooltip opens and closes. Only its opacity changes.
  const empathyFace = shownEmpathy !== undefined
    && !empty
    && (showEmpathy || !reducedMotion) && (
      <span
        aria-hidden={showEmpathy ? undefined : true}
        className={`tw:pointer-events-none tw:absolute tw:top-0 tw:left-0 ${showEmpathy ? "tw:opacity-100 tw:starting:opacity-0" : "tw:opacity-0"}`}
        onTransitionEnd={(event) => {
          if (!showEmpathy && event.target === event.currentTarget) {
            setShownEmpathy(undefined);
          }
        }}
        style={{
          transition: reducedMotion
            ? undefined
            : getOpacityTransition(showEmpathy),
        }}
      >
        <CardFace
          colorblindMode={colorblindMode}
          pips={{
            suits: shownEmpathy.possibleSuitIndexes.map((suitIndex) => ({
              suitIndex,
              ruledOutBy: undefined,
              positive: false,
            })),
            ranks: shownEmpathy.possibleRanks.map((rank) => ({
              rank,
              ruledOutBy: undefined,
              positive: false,
            })),
            bubble: undefined,
          }}
          rank={undefined}
          suitIndex={undefined}
          variant={variant}
          width={cardWidth}
        />
      </span>
    );

  let face: React.ReactNode;
  if (finalRound) {
    // The empty count stays on top, so that the turns left below it do not read as cards left. The
    // turns left are smaller than the count of cards, and always have their caption.
    face = (
      <span
        className="tw:flex tw:flex-col tw:items-center tw:leading-none tw:font-extrabold"
        data-deck-count
        style={{ color: PACE_HIGH_RISK_COLOR }}
      >
        <span
          className="tw:flex tw:items-baseline tw:gap-[0.25em] tw:text-game-muted"
          style={{ fontSize: cardWidth * TURNS_LEFT_CAPTION_SIZE }}
        >
          <span style={{ fontSize: cardWidth * EMPTY_CARDS_LEFT_SIZE }}>0</span>
          <span className="tw:font-bold tw:uppercase">cards</span>
        </span>
        <span
          className="tw:mt-[0.25em]"
          ref={faceRef}
          style={{ fontSize: cardWidth * TURNS_LEFT_SIZE }}
        >
          {turnsLeft}
        </span>
        <span
          className="tw:mt-[0.3em] tw:text-center tw:font-bold tw:text-white tw:uppercase"
          style={{ fontSize: cardWidth * TURNS_LEFT_CAPTION_SIZE }}
        >
          {turns}
          <br />
          left
        </span>
      </span>
    );
  } else if (lastCard) {
    face = (
      <span
        className="tw:flex tw:flex-col tw:items-center tw:leading-none tw:font-extrabold"
        ref={faceRef}
        style={{
          color: PACE_HIGH_RISK_COLOR,
          opacity: showEmpathy ? 0 : 1,
          transition: reducedMotion
            ? undefined
            : getOpacityTransition(!showEmpathy),
        }}
      >
        <span data-deck-count style={{ fontSize: cardWidth * CARDS_LEFT_SIZE }}>
          {cardsInDeck}
        </span>
        <span
          className="tw:mt-[0.3em] tw:text-center tw:font-bold tw:uppercase"
          style={{ fontSize: cardWidth * TURNS_LEFT_CAPTION_SIZE }}
        >
          Last
          <br />
          card
        </span>
      </span>
    );
  } else {
    face = (
      <span
        className={`tw:font-extrabold ${empty ? "tw:text-game-muted" : "tw:text-white"}`}
        data-deck-count
        ref={faceRef}
        style={{
          fontSize: cardWidth * CARDS_LEFT_SIZE,
          opacity: showEmpathy ? 0 : 1,
          transition: reducedMotion
            ? undefined
            : getOpacityTransition(!showEmpathy),
        }}
      >
        {cardsInDeck}
      </span>
    );
  }

  const topClass = `tw:absolute tw:top-0 tw:left-0 tw:box-border tw:flex tw:items-center tw:justify-center tw:border-0 tw:p-0 ${
    empty
      ? "tw:border-2 tw:border-dashed"
      : "tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80"
  } ${emptyStyle}`;
  // The top card dims while the player holds it, and comes back if they put it back.
  const topStyle = {
    ...(!empty && CARD_BACK_STYLE),
    ...(lastCard && {
      boxShadow: `inset 0 0 0 3px var(--card-ink), inset 0 0 0 6px ${PACE_HIGH_RISK_COLOR}`,
    }),
    width: cardWidth,
    borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
    height,
    opacity: held ? HELD_DECK_OPACITY : undefined,
    transition: reducedMotion ? undefined : getOpacityTransition(!held),
  };

  return (
    <div
      aria-label={
        finalRound
          ? `0 cards in the deck. ${turnsLeft} ${turns} left. Then the game ends.`
          : `${cardsInDeck} ${cardsInDeck === 1 ? "card" : "cards"} in the deck`
      }
      className="tw:flex tw:flex-col tw:items-center tw:gap-1.5"
      ref={tooltipRefHtml(
        showEmpathy
          ? undefined
          : getDeckTooltip(cardsInDeck, turnsLeft, deckPlays, play),
      )}
      // The tooltip would cover the cards that the deck shows while it is held down.
      role={play === undefined ? "img" : "group"}
    >
      <div
        className="tw:relative"
        ref={menuContainerRef}
        style={{
          width: cardWidth + DECK_PILE_DEPTH,
          height: height + DECK_PILE_DEPTH,
        }}
      >
        {Array.from({ length: edges }, (_, i) => {
          const offset = (edges - i) * DECK_EDGE_OFFSET;
          return (
            <div
              className="tw:absolute tw:ring-1 tw:ring-game-text/80"
              // The cards under the top one only show their edges, so they keep their order.
              key={offset}
              style={{
                ...CARD_BACK_STYLE,
                width: cardWidth,
                borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
                height,
                left: offset,
                top: offset,
              }}
            />
          );
        })}
        {glowMounted && (
          // The glow around the last card says that the player can play it. It pulses, except with
          // "Reduced motion". It fades out while the player holds the card, and back in when they
          // put it back.
          <div
            aria-hidden="true"
            className={`tw:pointer-events-none tw:absolute tw:top-0 tw:left-0 ${glowShown ? "tw:opacity-100 tw:starting:opacity-0" : "tw:opacity-0"}`}
            style={{
              transition: reducedMotion
                ? undefined
                : getOpacityTransition(glowShown),
            }}
          >
            <div
              className={`tw:outline-3 tw:outline-offset-2 tw:outline-game-turn tw:outline-solid tw:shadow-[0_0_14px_4px_var(--game-screen-turn)] ${
                reducedMotion ? "" : "tw:animate-pulse"
              }`}
              style={{
                width: cardWidth,
                height,
                borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
              }}
            />
          </div>
        )}
        {play === undefined ? (
          <div
            className={topClass}
            data-deck
            // Held down, the deck shows which cards can still be in it, as on the classic screen.
            onPointerCancel={() => {
              onHoldEmpathy(false);
            }}
            onPointerDown={(event) => {
              if (
                event.button !== 0
                || event.shiftKey
                || event.altKey
                || event.metaKey
              ) {
                return;
              }
              onHoldEmpathy(true);
            }}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            onPointerUp={() => {
              onHoldEmpathy(false);
            }}
            ref={topRef}
            style={topStyle}
          >
            {face}
            {empathyFace}
            {bubble}
          </div>
        ) : (
          <button
            aria-expanded={play.menuOpen}
            aria-haspopup="menu"
            aria-label="Play the last card of the deck. Drag it to the play stacks, or tap it."
            className={`${topClass} tw:cursor-grab`}
            data-deck
            onClick={(event) => {
              if (!isDragClick(event)) {
                play.onTap();
              }
            }}
            onPointerDown={play.onPointerDown}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            ref={topRef}
            style={{
              ...topStyle,
              // A touch drags the card, so it must not scroll the page.
              touchAction: "none",
            }}
            type="button"
          >
            {face}
            {empathyFace}
            {bubble}
          </button>
        )}
        {play !== undefined && menuOpen && (
          <Menu align="center" className="tw:min-w-40" side="below">
            <button
              className={MENU_ICON_ITEM_CLASS}
              onClick={play.onPlay}
              role="menuitem"
              type="button"
            >
              <i aria-hidden="true" className={`${MENU_ICON_CLASS} fa-play`} />
              Play
            </button>
            {play.canDiscard !== undefined && (
              <button
                className={MENU_ICON_ITEM_CLASS}
                disabled={!play.canDiscard}
                onClick={play.onDiscard}
                role="menuitem"
                type="button"
              >
                <i
                  aria-hidden="true"
                  className={`${MENU_ICON_CLASS} fa-trash-can`}
                />
                Discard
              </button>
            )}
          </Menu>
        )}
      </div>
    </div>
  );
}

/**
 * The icon and the short caption of each way that a game can end. The caption has one or two lines,
 * so that it fits on a card. The tooltip says the rest.
 */
const RESULT_FACES = {
  normal: {
    icon: "fa-flag-checkered",
    caption: ["Finished"],
  },
  strikeout: {
    icon: "fa-bomb",
    caption: ["Strike", "out"],
  },
  timeout: {
    icon: "fa-hourglass-end",
    caption: ["Out of", "time"],
  },
  terminatedByPlayer: {
    icon: "fa-circle-stop",
    caption: ["Ended", "early"],
  },
  terminatedByVote: {
    icon: "fa-check-to-slot",
    caption: ["Ended", "by vote"],
  },
  idleTimeout: {
    icon: "fa-bed",
    caption: ["Idle"],
  },
  allOrNothingFail: {
    icon: "fa-circle-xmark",
    caption: ["Not", "perfect"],
  },
  allOrNothingSoftlock: {
    icon: "fa-lock",
    caption: ["Stuck"],
  },
} as const satisfies Record<
  EndCondition,
  { readonly icon: string; readonly caption: readonly string[] }
>;

/** The size of the icon, in card widths. */
const ICON_SIZE = 0.36;

/** The largest size of the caption, in card widths. */
const CAPTION_MAX_SIZE = 0.2;

/** The widest that the caption can be, in card widths. */
const CAPTION_MAX_WIDTH = 0.86;

/** About how wide a letter of the caption is, in its font size. */
const CAPTION_LETTER_WIDTH = 0.62;

/** How long the card takes to turn over, in milliseconds. */
const FLIP_MILLISECONDS = 400;

/**
 * How the game ended, in the place of the deck, on the turn on which the game ended. It is a card
 * with an icon and a few words, and its tooltip says the rest. It is red when the players lost or
 * did not finish the game, and white when they finished it. It can turn over when it appears, so
 * that the players see that the game is over. It takes the same room as the deck, so that nothing
 * around it moves.
 */
function DeckResult({
  gameEnd,
  cardWidth,
  appeared,
  reducedMotion,
}: {
  readonly gameEnd: GameEnd;
  readonly cardWidth: number;

  /** Whether the game ended while the screen showed, so that the card turns over. */
  readonly appeared: boolean;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const face = RESULT_FACES[gameEnd.endCondition];
  const longestLine = Math.max(...face.caption.map((line) => line.length));
  const captionSize = Math.min(
    cardWidth * CAPTION_MAX_SIZE,
    (cardWidth * CAPTION_MAX_WIDTH) / (longestLine * CAPTION_LETTER_WIDTH),
  );

  const cardRef = useRef<HTMLDivElement>(null);
  useEntrance(cardRef, {
    appeared,
    reducedMotion,
    play: (card) => [
      card.animate(
        [
          { transform: "perspective(600px) rotateY(90deg)" },
          {
            transform: "perspective(600px) rotateY(-8deg) scale(1.08)",
            offset: 0.7,
          },
          { transform: "none" },
        ],
        {
          duration: FLIP_MILLISECONDS,
          easing: "ease-out",
        },
      ),
    ],
  });

  return (
    <div
      aria-label={`Game over: ${gameEnd.summary}`}
      className="tw:flex tw:flex-col tw:items-center tw:gap-1.5"
      ref={tooltipRefHtml(
        `<div class="tw:max-w-80">${getGameEndTooltipHtml(gameEnd)}</div>`,
      )}
      role="img"
    >
      <div
        className="tw:relative"
        style={{
          width: cardWidth + DECK_PILE_DEPTH,
          height: height + DECK_PILE_DEPTH,
        }}
      >
        <div
          className={`tw:absolute tw:top-0 tw:left-0 tw:box-border tw:flex tw:flex-col tw:items-center tw:justify-center tw:leading-none tw:font-extrabold tw:text-card-ink tw:uppercase tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80 ${
            gameEnd.endCondition === "normal"
              ? "tw:bg-game-text"
              : "tw:bg-game-error"
          }`}
          data-deck
          data-result={gameEnd.endCondition}
          ref={cardRef}
          style={{
            width: cardWidth,
            height,
            borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
          }}
        >
          <i
            aria-hidden="true"
            className={`fas ${face.icon}`}
            style={{ fontSize: cardWidth * ICON_SIZE }}
          />
          <span
            className="tw:mt-[0.5em] tw:text-center tw:whitespace-nowrap"
            style={{ fontSize: captionSize }}
          >
            {face.caption.map((line) => (
              <span className="tw:block" key={line}>
                {line}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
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
  reducedMotion,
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
  readonly reducedMotion: boolean;

  /** The card discarded or misplayed on the last move, if there was one. */
  readonly movedCard: MovedCard | undefined;

  /** Whether a card dropped here is queued, since it is another player's turn. */
  readonly queueing: boolean;
}): React.JSX.Element {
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
          reducedMotion={reducedMotion}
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
      {zoneState === "blocked" && <NoEntrySign reducedMotion={reducedMotion} />}
      <ZoneLabel
        reducedMotion={reducedMotion}
        state={zoneState}
        text={queueing ? "Queue Discard" : "Discard"}
        unavailableText="No discarding at max clues"
      />
      {/* At max clues, a red border shows that no one can discard, before anyone picks up a
          card and while they drag one. It is last, so that the well does not darken it. */}
      {showNoDiscard && (
        <NoDiscardOutline
          appeared={noDiscardAppeared}
          reducedMotion={reducedMotion}
        />
      )}
      {showDoubleDiscard && (
        <DoubleDiscardOutline
          appeared={doubleDiscardAppeared}
          hovered={zoneState === "hovered"}
          reducedMotion={reducedMotion}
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
  reducedMotion,
}: {
  /** Whether the situation started while the screen showed (see `useAppeared`). */
  readonly appeared: boolean;
  readonly hovered: boolean;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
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
  reducedMotion,
}: {
  /** Whether the team got to max clues while the screen showed (see `useAppeared`). */
  readonly appeared: boolean;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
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
  reducedMotion,
}: {
  /** Whether the team got to max clues while the screen showed (see `useAppeared`). */
  readonly appeared: boolean;
  /**
   * Whether the large sign shows over the pile (see `NoEntrySign`). Then this sign fades out, so
   * that the pile does not show two circles.
   */
  readonly covered: boolean;
  readonly size: number;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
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
function NoEntrySign({
  reducedMotion,
}: {
  readonly reducedMotion: boolean;
}): React.JSX.Element {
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

/**
 * A box on the table: the box of the clue tokens and the strikes, and in the wide layout, the box
 * of the turn and the score. Beside the deck in the wide layout, the clue count is above the
 * strikes, so that the box is no taller than the deck. In the phone layout, they are side by side.
 */
export const TABLE_BOX_CLASS = `tw:relative tw:box-border tw:flex tw:flex-col tw:items-center tw:justify-center tw:rounded-game-panel ${WELL_CLASS}`;

/**
 * The sizes of the tokens, in pixels. The clue count is the number that players check most, so it
 * is the largest number on the table. In the phone layout, the tokens sit in the row of the play
 * stacks and the deck, so that they show at the top of the screen, and they are smaller.
 */
const TOKEN_SIZES = {
  WIDE: {
    padding: 8,
    count: 48,
    iconClass: "tw:size-[34px]",
    strike: 28,
    strikeMarkClass: "tw:size-[21px]",
    strikeMark: 17,
  },
  PHONE: {
    padding: 4,
    count: 26,
    iconClass: "tw:size-[18px]",
    strike: 14,
    strikeMarkClass: "tw:size-[11px]",
    strikeMark: 10,
  },
} as const;

/** The gap between the strike boxes, in pixels. */
const STRIKE_GAP = 4;

/** The width of the tokens in the row of the play stacks in the phone layout. */
export const PHONE_TOKENS_WIDTH =
  2 * TOKEN_SIZES.PHONE.padding
  + MAX_STRIKES * TOKEN_SIZES.PHONE.strike
  + (MAX_STRIKES - 1) * STRIKE_GAP;

/** The padding of the tokens' box in the wide layout, in pixels. */
export const TABLE_TOKENS_PADDING = TOKEN_SIZES.WIDE.padding;

/**
 * The height of the tokens' box in the wide layout, without the turn and the score. It is the sum
 * of the box's classes, which are in pixels, not "rem", so that this sum stays right: 8 pixels of
 * padding above and below, the clue count (48 pixels), a gap of 8 pixels, and the strike boxes (28
 * pixels).
 */
export const TABLE_TOKENS_HEIGHT =
  3 * TABLE_TOKENS_PADDING + TOKEN_SIZES.WIDE.count + TOKEN_SIZES.WIDE.strike;

/** The states of the clue count that change what the team can do, or warn before they do. */
type ClueLimit = "max" | "one" | "none";

function getClueLimit(
  atMaxClues: boolean,
  outOfClues: boolean,
  oneClueLeft: boolean,
): ClueLimit | undefined {
  if (atMaxClues) {
    return "max";
  }
  if (outOfClues) {
    return "none";
  }
  if (oneClueLeft) {
    return "one";
  }
  return undefined;
}

/**
 * The badge behind the clue count. It is filled only at a limit, so that a limit shows as a solid
 * shape and not only as a color of the number: the color of clues at the maximum, yellow with one
 * clue left, and red with none.
 */
const CLUE_BADGE_CLASSES = {
  max: {
    background: "tw:bg-clue",
    text: "tw:text-card-ink",
  },
  one: {
    background: "tw:bg-game-caution",
    text: "tw:text-card-ink",
  },
  none: {
    background: "tw:bg-critical",
    text: "tw:text-white",
  },
} as const satisfies Record<
  ClueLimit,
  { readonly background: string; readonly text: string }
>;

/** The limits of the clue count, each with a color of the badge (see `CLUE_BADGE_CLASSES`). */
const CLUE_LIMITS = [
  "max",
  "one",
  "none",
] as const satisfies readonly ClueLimit[];

/**
 * The tooltip of the clue tokens, in HTML. It gives the count out of the maximum. Under it, a
 * second line explains the color of the count. The count is in the tokens that the players see, not
 * in the half tokens of "Clue Starved" variants, so its maximum is the same in every variant.
 */
function getClueTokensTooltipHtml(
  clues: number,
  atMaxClues: boolean,
  outOfClues: boolean,
  oneClueLeft: boolean,
  // When the game is over, it is no one's turn.
  turnPlayerName = "no one",
): string {
  const lines = [`Clue tokens: <strong>${clues}</strong> / ${MAX_CLUES}`];
  if (outOfClues) {
    lines.push("No one can give a clue.");
  } else if (oneClueLeft) {
    lines.push("The team has one clue left.");
  } else if (atMaxClues) {
    lines.push(getNoDiscardText(turnPlayerName));
  }
  return lines.join("<br>");
}

/** The sign for half a clue token. */
const HALF_SIGN = "\u{BD}";

/**
 * The size of the half of a clue count, such as "7 1/2", as a part of the size of the whole number.
 */
const HALF_CLUE_SCALE = 0.6;

/**
 * A clue count, such as "5" or "7 1/2". In "Clue Starved" variants, a discard gives half a clue
 * token. The half is a small half sign, so that the count stays about as narrow as one digit.
 */
function ClueCount({ clues }: { readonly clues: number }): React.JSX.Element {
  const whole = Math.trunc(clues);
  const hasHalf = clues !== whole;
  return (
    <>
      {/* Half a clue shows as a half sign alone, not after a 0. */}
      {hasHalf && whole === 0 ? "" : whole}
      {hasHalf && (
        <span style={{ fontSize: `${HALF_CLUE_SCALE}em` }}>{HALF_SIGN}</span>
      )}
    </>
  );
}

/**
 * The X drawn inside a box for each strike. A shape, not only a color, so that players who cannot
 * tell red from other colors still see the strikes.
 */
function StrikeMark({
  sizeClass,
  upcoming = false,
}: {
  readonly sizeClass: string;

  /** A strike that happens later in the game, which shows faded. */
  readonly upcoming?: boolean;
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className={`${sizeClass} ${upcoming ? "tw:text-game-muted tw:opacity-35" : "tw:text-critical"}`}
      viewBox="0 0 24 24"
    >
      <path
        d="M6 6 18 18M18 6 6 18"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth={3.4}
      />
    </svg>
  );
}

/**
 * The clue tokens and the strikes, beside the deck. They are real tokens in the physical game, so
 * they sit on the table instead of with the numbers along the bottom.
 */
export function TableTokens({
  clues,
  clueStarved,
  atMaxClues,
  outOfClues,
  oneClueLeft,
  reducedMotion,
  strikes,
  strikesHidden,
  strikeSegments,
  onShowStrike,
  phoneLayout,
  placementClass,
  turnPlayerName,
}: {
  readonly clues: number;

  /**
   * Whether the variant is "Clue Starved", whose clue count can have a half. The count then keeps
   * the width of the widest count, so that the layout does not move when a half comes and goes.
   */
  readonly clueStarved: boolean;

  /** Whether the team has every clue token, so that no one can discard. */
  readonly atMaxClues: boolean;

  /** Whether the team has too few clue tokens to give a clue. */
  readonly outOfClues: boolean;

  /** Whether the team has the clue tokens for exactly one clue. */
  readonly oneClueLeft: boolean;

  /** Whether the "Reduced motion" setting is on, which leaves out the pulse of the clue count. */
  readonly reducedMotion: boolean;
  readonly strikes: number;

  /**
   * Whether the viewer cannot see the strikes, as in "Throw It in a Hole" variants. Each box then
   * shows a question mark.
   */
  readonly strikesHidden: boolean;

  /**
   * For each strike box, the segment of the strike that it stands for, or `undefined` when it does
   * not stand for one that the viewer may see. Clicking a box with a strike shows its turn.
   */
  readonly strikeSegments: ReadonlyArray<number | undefined>;
  readonly onShowStrike: (segment: number) => void;

  /** Whether the tokens are in the row of the play stacks, in the phone layout. */
  readonly phoneLayout: boolean;

  /** Where the box sits in its column or row. */
  readonly placementClass: string;

  /** The name of the player whose turn it is, or undefined when the game is over. */
  readonly turnPlayerName: string | undefined;
}): React.JSX.Element {
  const sizes = phoneLayout ? TOKEN_SIZES.PHONE : TOKEN_SIZES.WIDE;
  const limit = getClueLimit(atMaxClues, outOfClues, oneClueLeft);

  // The badge pulses as a warning when the count reaches a limit, as the deck does at its last
  // card. It does not move when the screen opens.
  const badgeRef = useRef<HTMLSpanElement>(null);
  const shownLimit = useRef(limit);
  useEffect(() => {
    if (limit === shownLimit.current) {
      return;
    }
    shownLimit.current = limit;
    if (limit === undefined || reducedMotion) {
      return;
    }
    pulseWarning(badgeRef.current);
  }, [limit, reducedMotion]);

  const tokens = (
    <>
      <section
        aria-label="Clue tokens"
        className="tw:flex tw:items-center tw:gap-1"
        ref={tooltipRefHtml(
          getClueTokensTooltipHtml(
            clues,
            atMaxClues,
            outOfClues,
            oneClueLeft,
            turnPlayerName,
          ),
          // The arrow points at the count, even when the pointer is over the icon.
          { target: "[data-clue-badge]" },
        )}
        style={{ height: sizes.count }}
      >
        {/* One large number: the count that players check most. It stands out only at the
            limits, where the rules change what the team can do, and with one clue left, as a
            warning before the limit (see "CLUE_BADGE_CLASSES"). */}
        <ClueTokenIcon className={sizes.iconClass} empty={limit === "none"} />
        <span
          className={`tw:flex tw:items-center tw:justify-center tw:rounded-game-control tw:px-1 ${FADE_LAYER_PARENT_CLASS} ${limit === undefined ? "tw:text-game-text" : CLUE_BADGE_CLASSES[limit].text}`}
          data-clue-badge
          ref={badgeRef}
          style={{
            height: sizes.count,
            minWidth: sizes.count,
            transition: reducedMotion
              ? undefined
              : getColorTransition(limit !== undefined),
          }}
        >
          {/* Each limit's color is a layer that fades in and out (see `FadeLayer`). */}
          {CLUE_LIMITS.map((layer) => (
            <FadeLayer
              className={CLUE_BADGE_CLASSES[layer].background}
              key={layer}
              reducedMotion={reducedMotion}
              shown={limit === layer}
            />
          ))}
          <span
            className="tw:grid tw:justify-items-center tw:leading-none tw:font-extrabold tw:tabular-nums"
            // A spark flies to the count when a completed stack gives a clue back (see
            // "scoreMotion.ts").
            data-clue-count
            style={{ fontSize: sizes.count }}
          >
            {/* The widest count, which is invisible, keeps the width. With tabular digits, each
                count with a half is as wide as this one. */}
            {clueStarved && (
              <span
                aria-hidden="true"
                className="tw:invisible tw:col-start-1 tw:row-start-1"
              >
                <ClueCount clues={MAX_CLUES - 0.5} />
              </span>
            )}
            <span className="tw:col-start-1 tw:row-start-1">
              <ClueCount clues={clues} />
            </span>
          </span>
        </span>
      </section>
      <section aria-label="Strikes">
        <div
          aria-label={
            strikesHidden
              ? "The strikes are hidden."
              : `${strikes} of ${MAX_STRIKES} strikes`
          }
          className="tw:group tw:relative tw:isolate tw:flex tw:items-center"
          ref={tooltipRefHtml(
            strikesHidden
              ? "Strikes<br>In this variant, the players cannot see them."
              : `Strikes: <strong>${strikes}</strong> / ${MAX_STRIKES}<br>The game ends at ${MAX_STRIKES} strikes.`,
          )}
          role="group"
          style={{
            height: sizes.strike,
            gap: STRIKE_GAP,
          }}
        >
          {/* The row has one tooltip. While it is open, a frame around the whole row shows what
              it explains. A box with a strike to show has its own tooltip, which shows instead. The
              frame fades in and out with the tooltip. */}
          <span
            aria-hidden="true"
            className={`tw:pointer-events-none tw:absolute tw:-inset-[4px] tw:-z-1 tw:rounded-game-control tw:bg-game-text/8 tw:opacity-0 tw:outline-2 tw:outline-game-line tw:outline-solid tw:group-data-tooltip-open:opacity-100 ${
              reducedMotion
                ? ""
                : "tw:transition-opacity tw:duration-(--close) tw:ease-in tw:group-data-tooltip-open:duration-(--open) tw:group-data-tooltip-open:ease-out"
            }`}
            style={
              {
                "--open": `${OPEN_DURATION_IN_MILLISECONDS}ms`,
                "--close": `${CLOSE_DURATION_IN_MILLISECONDS}ms`,
              } as React.CSSProperties
            }
          />
          {[...eRange(MAX_STRIKES)].map((i) => {
            const segment = strikeSegments[i];
            const struck = !strikesHidden && i < strikes;
            // In a replay, a strike that happens later in the game shows faded, as on the classic
            // screen. Clicking it goes to its turn.
            const upcoming = !struck && segment !== undefined;
            const className = `tw:box-border tw:flex tw:items-center tw:justify-center tw:rounded-game-control ${phoneLayout ? "tw:border" : "tw:border-2"} tw:border-solid tw:p-0 ${
              struck
                ? "tw:border-critical tw:bg-critical/15"
                : "tw:border-game-line tw:bg-transparent"
            } tw:data-strike-pending:border-game-line tw:data-strike-pending:bg-transparent`;
            let mark: React.ReactNode;
            if (strikesHidden) {
              mark = (
                <span
                  className="tw:leading-none tw:font-bold tw:text-game-muted"
                  style={{ fontSize: sizes.strikeMark }}
                >
                  ?
                </span>
              );
            } else if (struck) {
              mark = <StrikeMark sizeClass={sizes.strikeMarkClass} />;
            } else if (upcoming) {
              mark = <StrikeMark sizeClass={sizes.strikeMarkClass} upcoming />;
            }
            return segment === undefined ? (
              <span
                className={className}
                data-strike-box={i}
                key={i}
                style={{
                  width: sizes.strike,
                  height: sizes.strike,
                }}
              >
                {mark}
              </span>
            ) : (
              <button
                aria-label={`Show the turn of strike ${i + 1}`}
                className={`${className} tw:cursor-pointer tw:hover:brightness-125`}
                data-strike-box={i}
                key={i}
                onClick={() => {
                  onShowStrike(segment);
                }}
                ref={tooltipRefHtml(
                  // A turn is one more than its segment, as in the clue log.
                  upcoming
                    ? `A strike happens later in the game, on turn <strong>${segment + 1}</strong>. Click to go to it.`
                    : `This strike happened on turn <strong>${segment + 1}</strong>. Click to go to it.`,
                )}
                style={{
                  width: sizes.strike,
                  height: sizes.strike,
                }}
                type="button"
              >
                {mark}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );

  return (
    <div
      className={`tw:shrink-0 ${placementClass} ${TABLE_BOX_CLASS}`}
      style={{
        padding: sizes.padding,
        gap: sizes.padding,
        width: phoneLayout ? PHONE_TOKENS_WIDTH : undefined,
      }}
    >
      {tokens}
    </div>
  );
}
