// The geometry of the New UI's discard pile: the column of each card, and the parts of each card
// that the cards over it leave uncovered.

import type {
  CardCounts,
  CardOrder,
  Rank,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import { getNumCopiesInDeck } from "@hanabi-live/game";
import type { DiscardView } from "./viewTypes.ts";

export interface Rect {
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
export function getVisibleDiscardRects(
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

/**
 * The column of each discarded card, so that cards of the same rank line up in every row. Each rank
 * of the variant gets a column for each copy that a suit of the deck has of it, so that no card
 * moves when another card is discarded. Cards of unknown rank go last. The rows are already in
 * order of rank.
 */
export function getDiscardColumns(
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
