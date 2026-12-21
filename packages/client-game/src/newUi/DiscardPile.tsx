import {
  CARD_HEIGHT_PER_WIDTH,
  getCardCornerRadius,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  getOpacityFadeStyle,
  getOpacityTransition,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type {
  CardCounts,
  CardOrder,
  Rank,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import { getNumCopiesInDeck } from "@hanabi-live/game";
import { useId, useRef, useState } from "react";
import { getSuitAbbreviationForVariant } from "../abbreviations.ts";
import { getBrushGlyph, RANK_GLYPH_BOX } from "./brushGlyphs.ts";
import { CardFace, describeCard } from "./Card.tsx";
import { RANK_BOTTOM_PER_WIDTH } from "./CardCorner.tsx";
import { CORNER_INSET_PER_WIDTH } from "./cardFace.ts";
import { DISCARD_PLACE_PREFIX } from "./cardMotion.ts";
import type { CardNotes } from "./CardNote.tsx";
import { CardNote } from "./CardNote.tsx";
import type { ZoneState } from "./DropZones.tsx";
import {
  DROP_ZONE_FADE_STYLE,
  getDropZoneFadeClass,
  isRefusing,
  ZoneLabel,
} from "./DropZones.tsx";
import { useElementSize } from "./hooks.ts";
import { useAppeared, useEntrance, useFade } from "./motion.ts";
import type { MovedCard } from "./SharedCards.tsx";
import { SlotTab } from "./SharedCards.tsx";
import { HOVER_CLASS, WELL_CLASS } from "./surfaces.ts";
import { getNoDiscardText } from "./tableView.ts";
import type { DiscardView } from "./viewTypes.ts";

/** How far each discarded card covers the one before it in its row, as a fraction of its width. */
const DISCARD_OVERLAP_PER_WIDTH = 0.4;

/**
 * The space between the bottom of a discarded card's rank and the row below it, as a fraction of
 * the card's width.
 */
const DISCARD_ROW_GAP_PER_WIDTH = 0.04;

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
        className={`tw:pointer-events-none tw:absolute tw:inset-0 tw:rounded-[inherit] ${WELL_CLASS} ${getDropZoneFadeClass(
          reducedMotion,
        )} ${zoneState === "idle" ? "" : "tw:opacity-0"}`}
        style={DROP_ZONE_FADE_STYLE}
      />
      {/* A faint trash can behind the cards names the pile without a heading. At max clues, a
          red sign takes its place, to show that no one can discard. */}
      {showNoDiscard ? (
        <NoDiscardSign
          appeared={noDiscardAppeared}
          covered={zoneState === "blocked"}
          size={cardWidth * NO_DISCARD_SIGN_SIZE_PER_WIDTH}
        />
      ) : (
        <i
          aria-hidden="true"
          className={`fas fa-trash-can tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-1/2 tw:-translate-1/2 tw:text-game-text ${
            isRefusing(zoneState) ? "tw:opacity-10" : "tw:opacity-20"
          } ${getDropZoneFadeClass(reducedMotion)}`}
          data-discard-pile-icon
          style={{
            fontSize: cardWidth * TRASH_ICON_SIZE_PER_WIDTH,
            ...DROP_ZONE_FADE_STYLE,
          }}
        />
      )}
      <div
        className={`tw:relative tw:flex ${
          isRefusing(zoneState) ? "tw:opacity-60" : ""
        } ${getDropZoneFadeClass(reducedMotion)}`}
        style={{
          height: rowsHeight,
          ...DROP_ZONE_FADE_STYLE,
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
                          borderRadius: getCardCornerRadius(cardWidth),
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
                            cornerRadius={getCardCornerRadius(cardWidth)}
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
      style={getOpacityFadeStyle(!hovered, reducedMotion)}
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

/** The size of the sign in the discard pile at max clues, per card width. */
const NO_DISCARD_SIGN_SIZE_PER_WIDTH = 1.5;

/** The size of the faint trash can behind the discarded cards, per card width. */
const TRASH_ICON_SIZE_PER_WIDTH = 1.125;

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
