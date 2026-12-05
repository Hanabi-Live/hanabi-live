// The lobby area that shows all of the current logged-in users.

import { DIMMED_OPACITY } from "@hanabi-live/client-core/constants.ts";
import {
  FADE_IN_CLASS,
  getFadeStyle,
  useReducedMotion,
} from "@hanabi-live/client-core/fade.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import { getTabClassName } from "@hanabi-live/client-core/tabClassName.ts";
import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import {
  getAction,
  isPlayer,
  selectTable,
} from "@hanabi-live/client-core/tablesSlice.ts";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { UserRow } from "@hanabi-live/client-core/usersSlice.ts";
import {
  botsShownChanged,
  selectBotRows,
  selectBotsShown,
  selectUserCount,
  selectUserRows,
} from "@hanabi-live/client-core/usersSlice.ts";
import { StatusText } from "@hanabi-live/data";
import { goToTable } from "../tables/goToTable.ts";
import { UserLink } from "./UserMenu.tsx";

const H_GROUP_TOOLTIP =
  "This person is a self-identified member of the H-Group.";

const BOT_TOOLTIP = "This account is a bot.";

const SLEEPING_EMOJI = "\u{1F4A4}";
const ROBOT_EMOJI = "\u{1F916}";

export function UsersList(): React.JSX.Element {
  const botsShown = useAppSelector(selectBotsShown);
  const rows = useAppSelector(botsShown ? selectBotRows : selectUserRows);
  // We cannot go to another table from the pre-game screen.
  const inPregame = useAppSelector(
    (state) => state.session.screen === Screen.PreGame,
  );

  return (
    <table
      // The names and statuses are quiet, so that the list of games stands out. A faint dotted line
      // shows that they are links, and it becomes solid on hover. Names that have their own color,
      // such as our own, keep it.
      className="tw:mb-2 tw:[&_td]:p-1 tw:[&_a]:decoration-dotted tw:[&_a]:decoration-[color-mix(in_srgb,currentColor_50%,transparent)] tw:[&_a]:underline-offset-[0.2em] tw:[&_a:hover]:decoration-solid tw:[&_a:hover]:decoration-current tw:[&_a:not([class])]:text-text"
      id="lobby-users-table"
    >
      <thead>
        <tr>
          <th>Name</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody id="lobby-users-table-tbody">
        {rows.map((row) => (
          <UserRowView inPregame={inPregame} key={row.user.userId} row={row} />
        ))}
      </tbody>
    </table>
  );
}

export function OnlineUserCount(): React.JSX.Element {
  return <>{useAppSelector(selectUserCount)}</>;
}

/**
 * The title of the list. While bots are online, it is also the pair of tabs that switches between
 * the users and the bots.
 */
export function UsersTitle(): React.JSX.Element {
  const userCount = useAppSelector(selectUserCount);
  const botCount = useAppSelector(selectBotRows).length;
  const botsShown = useAppSelector(selectBotsShown);
  const tabClassName = getTabClassName(useReducedMotion());

  const usersLabel = (
    <>
      Online<span className="tw:narrow-640:hidden"> Users</span> ({userCount})
    </>
  );
  if (botCount === 0) {
    return usersLabel;
  }

  return (
    <span className="tw:inline-flex tw:gap-[1.1em]" role="tablist">
      <button
        aria-selected={!botsShown}
        className={tabClassName}
        onClick={() => {
          store.dispatch(botsShownChanged(false));
        }}
        role="tab"
        type="button"
      >
        {usersLabel}
      </button>
      <button
        aria-selected={botsShown}
        className={tabClassName}
        onClick={() => {
          store.dispatch(botsShownChanged(true));
        }}
        role="tab"
        type="button"
      >
        Bots ({botCount})
      </button>
    </span>
  );
}

function UserRowView({
  row,
  inPregame,
}: {
  readonly row: UserRow;
  readonly inPregame: boolean;
}) {
  const { user, kind } = row;
  const nameLink = <UserLink row={row} />;
  const statusText = StatusText[user.activity.type];
  // A player who goes idle fades to dim, and one who comes back fades back.
  const fadeStyle = getFadeStyle(useReducedMotion());

  return (
    <tr>
      <td>
        <UserIcon user={user} />
        <span
          className="tw:transition-opacity"
          style={{
            ...fadeStyle,
            opacity: user.inactive ? DIMMED_OPACITY : undefined,
          }}
        >
          {kind === "self" ? <strong>{nameLink}</strong> : nameLink}
          {user.inactive && (
            <span className={FADE_IN_CLASS} style={fadeStyle}>
              {` \u{A0}${SLEEPING_EMOJI}`}
            </span>
          )}
        </span>
      </td>
      <td>
        {inPregame || !("tableId" in user.activity) ? (
          statusText
        ) : (
          <StatusLink tableId={user.activity.tableId}>{statusText}</StatusLink>
        )}
      </td>
    </tr>
  );
}

/** The status of a user at a table, which goes to the table. */
function StatusLink({
  tableId,
  children,
}: {
  readonly tableId: Table["tableId"];
  readonly children: string;
}) {
  const table = useAppSelector((state) => selectTable(state, tableId));
  const username = useAppSelector((state) => state.session.username);
  const ref = tooltipRef(
    table === undefined ? undefined : getStatusTooltip(table, username),
  );

  return (
    <a
      href="#"
      onClick={(event) => {
        event.preventDefault();
        if (table !== undefined) {
          goToTable(table);
        }
      }}
      ref={ref}
    >
      {children}
    </a>
  );
}

/** Says what a click on the status of a user at a table does. */
function getStatusTooltip(table: Table, username: string): string {
  const tableText = `#${table.tableId}: ${table.settings.name}`;
  switch (getAction(table, isPlayer(table, username))) {
    case "join": {
      return `Click to join game ${tableText}`;
    }

    case "resume": {
      return `Click to go back to game ${tableText}`;
    }

    case "spectate": {
      return table.phase.type === "sharedReplay"
        ? `Click to join shared replay ${tableText}`
        : `Click to spectate game ${tableText}`;
    }
  }
}

function HGroupIcon() {
  const ref = tooltipRef(H_GROUP_TOOLTIP, { instant: true });

  return (
    <span ref={ref}>
      {/* The icon font centers the glyph, which puts it above the baseline of the name. */}
      <i className="fas fa-heading fa-xs tw:relative tw:top-[0.125em]" />
    </span>
  );
}

function UserIcon({ user }: { readonly user: UserRow["user"] }) {
  // Every row has a slot of the same width, so the names line up. The icon is centered in the slot,
  // so that an icon wider than the slot (such as the bot emoji) has about the same gap to the name.
  return (
    <span className="tw:mr-2 tw:inline-flex tw:w-3 tw:justify-center">
      {user.bot ? <BotIcon /> : user.hGroupConventions && <HGroupIcon />}
    </span>
  );
}

function BotIcon() {
  const ref = tooltipRef(BOT_TOOLTIP, { instant: true });

  return (
    <span
      aria-label="Bot"
      className="tw:relative tw:-top-[0.125em] tw:text-[0.7em] tw:leading-none"
      ref={ref}
      role="img"
    >
      {ROBOT_EMOJI}
    </span>
  );
}
