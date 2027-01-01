// The pager of the lists on the server's public pages: the count of rows, and the controls that
// move between pages.

import {
  Select,
  SMALL_SELECT_CLASS,
} from "@hanabi-live/client-core/Select.tsx";
import { pluralize } from "@hanabi-live/client-core/utils.ts";
import { PAGE_SIZES } from "@hanabi-live/data";
import { capitalizeFirstLetter } from "complete-common";
import { useState } from "react";

/** A small square button, such as an arrow of the pager. Each use adds its colors. */
export const SQUARE_BUTTON =
  "tw:h-8 tw:w-8 tw:cursor-pointer tw:rounded-[var(--radius)] tw:border tw:border-solid tw:p-0 tw:text-inherit";

/** The page size of "All", which only the tables whose rows are all in the page offer. */
const ALL_ROWS = Infinity;

/** The value of the "All" choice of page sizes. */
const ALL_ROWS_VALUE = "all";

/** The number of pages that `rows` rows fill, which is at least one. */
function pageCount(rows: number, size: number): number {
  return Math.max(1, Math.ceil(rows / size));
}

/** The first row of a page. */
function pageStart(page: number, size: number): number {
  return Number.isFinite(size) ? page * size : 0;
}

/** The state of a table's pages, and the pagers that change it. */
export function usePages(): {
  readonly page: number;
  readonly size: number;
  readonly setPage: (page: number) => void;
  readonly setSize: (size: number) => void;
} {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  return {
    page,
    size,
    setPage,
    setSize: (newSize) => {
      setSize(newSize);
      setPage(0);
    },
  };
}

/** What a count calls one row and several, such as "game" and "games". */
export type Noun = readonly [one: string, other: string];

/**
 * The count of rows, and the controls that move between pages when there are more than fit on the
 * smallest page.
 */
export function Pages({
  page,
  size,
  total,
  unfiltered,
  noun,
  allRows = false,
  onPage,
  onSize,
}: {
  /** The current page, counting from 0. */
  readonly page: number;
  readonly size: number;

  /** The number of rows that the filters keep. */
  readonly total: number;

  /** The number of rows before the filters, which shows when the filters leave some out. */
  readonly unfiltered?: number;
  readonly noun: Noun;

  /**
   * Whether the page sizes include "All", which only the tables whose rows are all in the page
   * offer.
   */
  readonly allRows?: boolean;
  readonly onPage: (page: number) => void;
  readonly onSize: (size: number) => void;
}): React.JSX.Element | null {
  // The list says when it has no rows.
  if (total === 0) {
    return null;
  }
  const [one, other] = noun;
  const inAll =
    unfiltered === undefined || unfiltered === total
      ? ""
      : ` (${unfiltered} in all)`;
  if (total <= PAGE_SIZES[0]) {
    return (
      <p className="tw:mt-4 tw:mb-0 tw:text-center tw:text-[0.9em] tw:text-text-label">
        {total} {pluralize(total, one, other)}
        {inAll}
      </p>
    );
  }
  const pages = pageCount(total, size);
  const start = pageStart(page, size);
  const end = Math.min(total, start + size);
  const arrow = `${SQUARE_BUTTON} tw:border-border tw:bg-surface-sunken tw:enabled:hover:border-text-label tw:disabled:cursor-default tw:disabled:opacity-40`;
  return (
    <div className="tw:mt-4 tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-3 tw:text-[0.9em]">
      <button
        aria-label="Previous page"
        className={arrow}
        disabled={page === 0}
        onClick={() => {
          onPage(page - 1);
        }}
        type="button"
      >
        <i className="fas fa-chevron-left" />
      </button>
      <span className="tw:tabular-nums">
        {start + 1}-{end} of {total}
        {inAll}
      </span>
      <button
        aria-label="Next page"
        className={arrow}
        disabled={page >= pages - 1}
        onClick={() => {
          onPage(page + 1);
        }}
        type="button"
      >
        <i className="fas fa-chevron-right" />
      </button>
      <Select
        aria-label={`${capitalizeFirstLetter(other)} per page`}
        className={`tw:ml-4 ${SMALL_SELECT_CLASS}`}
        onChange={(event) => {
          onSize(
            event.target.value === ALL_ROWS_VALUE
              ? ALL_ROWS
              : Number(event.target.value),
          );
        }}
        value={Number.isFinite(size) ? size : ALL_ROWS_VALUE}
      >
        {PAGE_SIZES.map((option) => (
          <option key={option} value={option}>
            {option} per page
          </option>
        ))}
        {allRows && <option value={ALL_ROWS_VALUE}>All</option>}
      </Select>
    </div>
  );
}
