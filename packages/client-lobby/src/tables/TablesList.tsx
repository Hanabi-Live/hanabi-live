// The lobby area that shows all of the current tables.

import { PATH } from "@hanabi-live/client-core/constants.ts";
import {
  getNameClassName,
  NAME_CLASS_NAMES,
} from "@hanabi-live/client-core/nameClassName.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import type { Table, TableRow } from "@hanabi-live/client-core/tablesSlice.ts";
import {
  selectTableRows,
  selectTables,
  sharedReplayPath,
} from "@hanabi-live/client-core/tablesSlice.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import * as tooltips from "@hanabi-live/client-core/tooltips.ts";
import {
  copyStringToClipboard,
  getUrlFromPath,
  pluralize,
} from "@hanabi-live/client-core/utils.ts";
import { isValidPlayerIndex, MAX_PLAYERS } from "@hanabi-live/game";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { OptionIcon } from "../OptionIcon.tsx";
import {
  FULL_CURSOR,
  JOIN_CURSOR,
  REJOIN_CURSOR,
  SHADOW_NAME,
  SPECTATE_CURSOR,
} from "../cursorClasses.ts";
import { getOptionDescriptions } from "../optionDescriptions.ts";
import { goToTable } from "./goToTable.ts";
import { tableSpectate } from "./tableActions.ts";

/**
 * How long a row ignores clicks after it appears or moves. Tables come, go, and re-sort as the
 * server reports changes, so a player who aims at one row could otherwise click on another table
 * that has just moved under the pointer. This is about the time that a person needs to react.
 */
const MOVED_ROW_CLICK_DELAY_MS = 500;

/** The columns, and the classes that hide the less important ones on narrow screens. */
const COLUMNS = {
  name: {
    title: "Name",
    className: "tw:narrow-736:hidden",
  },
  numPlayers: {
    title: "Seats",
    // The column is only as wide as the seats.
    className: "tw:w-px tw:whitespace-nowrap tw:narrow-840:hidden",
  },
  variant: {
    title: "Variant",
    className: undefined,
  },
  options: {
    title: "Options",
    className: "tw:narrow-530:hidden",
  },
  status: {
    title: "Status",
    className: "tw:narrow-410:hidden",
  },
  players: {
    title: "Players",
    className: undefined,
  },
  spectators: {
    title: "Spectators",
    className: "tw:narrow-640:hidden",
  },
} as const;

/**
 * Each row is filled in the color of its kind. Its status and its taken seats show its kind too, in
 * the color of "--row-mark". Lines separate the cells. The theme sets the rest (see the
 * "--lobby-table-*" colors): in the light theme, each row is pale with dark ink, like the face of a
 * card, and the rows touch, with a line between them. In the dark theme, each row is a faint wash
 * with a line of its color on its left, and the rows stand apart from each other.
 */
const TABLE_CLASS_NAME = [
  "tw:mb-0 tw:border-separate tw:border-spacing-x-0 tw:border-spacing-y-(--lobby-table-row-gap) tw:[&>thead]:border-b-0",
  // The column titles stay in view while the rows scroll under them.
  "tw:[&>thead>tr>th]:sticky tw:[&>thead>tr>th]:top-0 tw:[&>thead>tr>th]:z-1",
  "tw:[&>tbody>tr]:border-0 tw:[&>tbody>tr]:font-normal tw:[&>tbody>tr]:text-(--lobby-table-text) tw:[&>tbody>tr]:shadow-[inset_var(--lobby-table-mark-width)_0_0_var(--row-mark)]",
  "tw:[&>tbody>tr]:[--name-me:var(--pale-name-me)] tw:[&>tbody>tr]:[--friend:var(--pale-friend)] tw:[&>tbody>tr]:[--link:var(--pale-link)]",
  "tw:[&>tbody>tr>td]:border-(--lobby-table-cell-line) tw:[&>tbody>tr>td]:border-r tw:[&>tbody>tr>td:last-child]:border-r-0 tw:[&>tbody>tr:not(:last-child)>td]:border-b-(length:--lobby-table-row-line-width)",
].join(" ");

/** The fill and the mark of each kind of row. */
const ROW_CLASSES = {
  joined: `tw:bg-lobby-table-joined tw:hover:bg-lobby-table-joined-hover tw:[--row-mark:var(--lobby-table-joined-mark)] ${REJOIN_CURSOR}`,
  unstarted:
    "tw:bg-lobby-table-unstarted tw:hover:bg-lobby-table-unstarted-hover tw:[--row-mark:var(--lobby-table-unstarted-mark)]",
  "unstarted-password":
    "tw:bg-lobby-table-unstarted-password tw:hover:bg-lobby-table-unstarted-password-hover tw:[--row-mark:var(--lobby-table-unstarted-password-mark)]",
  started: `tw:bg-lobby-table-started tw:hover:bg-lobby-table-started-hover tw:[--row-mark:var(--lobby-table-started-mark)] ${SPECTATE_CURSOR}`,
  replay: `tw:bg-lobby-table-replay tw:hover:bg-lobby-table-replay-hover tw:text-(--lobby-table-replay-text) tw:[--row-mark:var(--lobby-table-replay-mark)] ${SPECTATE_CURSOR}`,
} as const;

export function TablesList(): React.JSX.Element {
  const rows = useAppSelector(selectTableRows);
  const [scrolled, setScrolled] = useState(false);

  if (rows.length === 0) {
    return (
      <div className="tw:flex tw:h-full tw:items-center tw:justify-center">
        <h3 id="lobby-games-no">No one is playing right now.</h3>
      </div>
    );
  }

  return (
    <div
      className="tw:h-full tw:overflow-y-auto"
      id="lobby-games-table-container"
      onScroll={(event) => {
        setScrolled(event.currentTarget.scrollTop > 0);
      }}
    >
      <h3 className="tw:text-[1.3em]">List of games</h3>
      <table className={TABLE_CLASS_NAME} id="lobby-games-table">
        <thead>
          <tr>
            {Object.values(COLUMNS).map(({ title, className }) => (
              <th
                // In the dark theme, the box is glass, and no fill matches it. Thus, the titles
                // have a fill only while rows scroll under them.
                className={
                  scrolled ? `${className ?? ""} tw:bg-surface` : className
                }
                key={title}
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody id="lobby-games-table-tbody">
          {rows.map((row) => (
            <TableRowView key={row.table.tableId} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableRowView({
  row: { table, joined, action, hasFriends },
}: {
  readonly row: TableRow;
}) {
  const ref = useRef<HTMLTableRowElement>(null);
  const username = useAppSelector((state) => state.session.username);
  const friends = useAppSelector((state) => state.session.friends);
  const movedTime = useMovedTime(ref);

  const kind = getKind(table, joined);
  const classNames: string[] = [ROW_CLASSES[kind]];
  if (kind === "unstarted" || kind === "unstarted-password") {
    const full =
      table.playerNames.length === table.settings.maxPlayers
      || (action === "join" && table.playerNames.length >= MAX_PLAYERS);
    classNames.push(full ? FULL_CURSOR : JOIN_CURSOR);
  }

  const status = getStatus(table);
  const canSpectateFromCells = !joined;
  const canShadow = !joined && table.phase.type !== "sharedReplay";

  return (
    <tr
      className={classNames.join(" ")}
      id={`${action}-${table.tableId}`}
      onClick={(event) => {
        if (event.ctrlKey) {
          // Copy the URL that clicking on this row would go to.
          const row = event.currentTarget;
          copyStringToClipboard(getUrlFromPath(getPath(table, action)))
            .then(() => {
              tooltips.showCopied(row);
            })
            .catch((error: unknown) => {
              tooltips.showCopyFailed(row, error);
            });
          return;
        }
        goToTable(table);
      }}
      onClickCapture={(event) => {
        // This blocks the clicks on the cells that spectate as well as the click on the row.
        if (performance.now() - movedTime.current < MOVED_ROW_CLICK_DELAY_MS) {
          event.stopPropagation();
        }
      }}
      ref={ref}
    >
      <td className={COLUMNS.name.className}>
        {table.passwordProtected && table.phase.type === "pregame" && (
          // The key's solid head is on its right, so it needs more room than other icons.
          <i className="fas fa-key fa-sm tw:mr-2.5" />
        )}
        {table.settings.name}
      </td>
      <td className={COLUMNS.numPlayers.className}>
        <SeatPips
          numSeats={
            table.phase.type === "pregame"
              ? table.settings.maxPlayers
              : table.playerNames.length
          }
          numTaken={table.playerNames.length}
        />
      </td>
      <td className={COLUMNS.variant.className}>{table.variantName}</td>
      {/* The icons stay on one line when the table is narrow. */}
      <td className={`tw:whitespace-nowrap ${COLUMNS.options.className}`}>
        {getOptionDescriptions(table.settings).map((description) => (
          // The space separates the icons like the spaces between words. In the crowded row,
          // brackets keep a label, such as the clock of a timed game, apart from the next icon.
          <Fragment key={description.name}>
            <OptionIcon
              description={{
                ...description,
                label:
                  description.label === undefined
                    ? undefined
                    : `(${description.label})`,
              }}
            />{" "}
          </Fragment>
        ))}
      </td>
      <td className={`tw:text-(--row-mark) ${COLUMNS.status.className}`}>
        {status}
        {table.phase.type !== "pregame"
          && hasFriends
          && ` (${table.phase.progress}%)`}
      </td>
      <td>
        {table.playerNames.map((player, playerIndex) => {
          let className = getNameClassName(
            player,
            username,
            table.phase.type === "sharedReplay" ? [] : friends,
          );
          if (canShadow) {
            className =
              className === undefined
                ? SHADOW_NAME
                : `${className} ${SHADOW_NAME}`;
          }
          return (
            <Fragment key={player}>
              {playerIndex > 0 && ", "}
              <span
                className={className}
                onClick={
                  canShadow && isValidPlayerIndex(playerIndex)
                    ? (event) => {
                        event.stopPropagation();
                        tableSpectate(table.tableId, playerIndex);
                      }
                    : undefined
                }
              >
                {player}
              </span>
            </Fragment>
          );
        })}
      </td>
      <td
        className={
          canSpectateFromCells
            ? `${COLUMNS.spectators.className} ${SPECTATE_CURSOR}`
            : COLUMNS.spectators.className
        }
        onClick={
          canSpectateFromCells
            ? (event) => {
                event.stopPropagation();
                tableSpectate(table.tableId);
              }
            : undefined
        }
      >
        {table.spectators.map(({ username: name }, i) => (
          <Fragment key={name}>
            {i > 0 && ", "}
            {friends.includes(name) ? (
              <span className={NAME_CLASS_NAMES.friend}>{name}</span>
            ) : (
              name
            )}
          </Fragment>
        ))}
      </td>
    </tr>
  );
}

/**
 * A dot for each seat at the table: filled for a seat that a player has taken, and a ring for an
 * open one. A game that has started has no open seats.
 */
function SeatPips({
  numSeats,
  numTaken,
}: {
  readonly numSeats: number;
  readonly numTaken: number;
}) {
  const verb = pluralize(numTaken, "is", "are");
  const label = `${numTaken} of ${numSeats} seats ${verb} taken.`;
  const tooltip = `<strong>${numTaken}</strong> of <strong>${numSeats}</strong> seats ${verb} taken.`;

  return (
    <span
      aria-label={label}
      className="tw:inline-flex tw:items-center tw:gap-[0.35em] tw:align-middle tw:text-(--row-mark)"
      ref={tooltipRefHtml(tooltip)}
      role="img"
    >
      {Array.from({ length: numSeats }, (_, i) => (
        <span
          className={`tw:size-[0.8em] tw:rounded-full tw:border-[0.13em] tw:border-solid tw:border-current ${i < numTaken ? "tw:bg-current" : "tw:opacity-55"}`}
          key={i}
        />
      ))}
    </span>
  );
}

/**
 * Records when the row last appeared, moved, or changed its height. A change in height can move the
 * edge of the row under the pointer.
 */
function useMovedTime(ref: React.RefObject<HTMLTableRowElement | null>) {
  const movedTime = useRef(performance.now());
  const position = useRef<{ top: number; height: number } | undefined>(
    undefined,
  );

  useLayoutEffect(() => {
    const { offsetHeight: height, offsetTop: top } = ref.current!;

    // A hidden row has no position, such as when we are in a game. When the lobby is shown again,
    // the row has not moved under the pointer.
    if (height === 0) {
      position.current = undefined;
      return;
    }

    const previous = position.current;
    if (
      previous !== undefined
      && (previous.top !== top || previous.height !== height)
    ) {
      movedTime.current = performance.now();
    }
    position.current = {
      top,
      height,
    };
  });

  return movedTime;
}

/** Decides the background color of the row. */
function getKind(table: Table, joined: boolean) {
  if (table.phase.type === "sharedReplay") {
    return "replay";
  }
  if (joined) {
    return "joined";
  }
  if (table.phase.type !== "pregame") {
    return "started";
  }
  return table.passwordProtected ? "unstarted-password" : "unstarted";
}

function getStatus(table: Table) {
  if (table.phase.type === "sharedReplay") {
    return "Reviewing";
  }
  return table.phase.type === "pregame" ? "Not Started" : "Running";
}

function getPath(table: Table, action: TableRow["action"]): string {
  switch (action) {
    case "join": {
      return `${PATH.PRE_GAME}/${table.tableId}`;
    }

    case "resume": {
      // The link of our own table that has not started lets other players join it.
      return table.phase.type === "pregame"
        ? `${PATH.PRE_GAME}/${table.tableId}`
        : `${PATH.GAME}/${table.tableId}`;
    }

    case "spectate": {
      return table.phase.type === "sharedReplay"
        && table.phase.gameId !== undefined
        ? sharedReplayPath(
            selectTables(store.getState()),
            table.tableId,
            table.phase.gameId,
          )
        : `${PATH.GAME}/${table.tableId}`;
    }
  }
}
