// The menu that opens when we click on the name of an online user.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { Tooltip } from "@hanabi-live/client-core/Tooltip.ts";
import {
  CHAT_INPUT_ID,
  chatDraftChanged,
} from "@hanabi-live/client-core/chatDraftsSlice.ts";
import { PATH } from "@hanabi-live/client-core/constants.ts";
import { lobbyPanelChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import type { UserRow } from "@hanabi-live/client-core/usersSlice.ts";
import { getHtmlElement } from "@hanabi-live/client-core/utils.ts";
import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";

const NAME_CLASSES = {
  self: "tw:text-name-me",
  friend: "tw:text-friend",
  other: undefined,
} as const satisfies Record<UserRow["kind"], string | undefined>;

/** The link or button of each item in the menu. */
const ITEM_CLASS_NAME = [
  "tw:flex tw:w-full tw:cursor-pointer tw:items-center tw:gap-[0.6em] tw:rounded-[3px] tw:border-none",
  "tw:bg-transparent tw:px-[0.6em] tw:py-[0.4em] tw:text-left tw:whitespace-nowrap tw:no-underline",
  "tw:[font-family:inherit] tw:[font-size:inherit] tw:[font-weight:inherit] tw:[line-height:inherit] tw:text-(--text)",
  "tw:hover:bg-(--row-hover-bg) tw:hover:text-(--menu-hover-text)",
].join(" ");

const ICON_CLASS_NAME = "tw:w-4 tw:text-center";

/** The name of a user, which opens a menu of the things that we can do with them. */
export function UserLink({
  row: { user, kind },
}: {
  readonly row: UserRow;
}): React.JSX.Element {
  const blocked = useAppSelector((state) =>
    state.session.blocked.includes(user.username),
  );
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const [menu] = useState(() => document.createElement("div"));
  const tooltipRef = useRef<Tooltip>(null);
  useEffect(() => {
    const tooltip = new Tooltip(anchorRef.current!, {
      content: menu,
      interactive: true,
    });
    tooltipRef.current = tooltip;
    return () => {
      tooltip.destroy();
    };
  }, [menu]);

  // The menu keeps its items while it fades out after a click on one. The server can answer the
  // click before then, such as by making the user a friend.
  const [closingItems, setClosingItems] = useState<{
    readonly kind: UserRow["kind"];
    readonly blocked: boolean;
  }>();
  const menuKind = closingItems?.kind ?? kind;
  const menuBlocked = closingItems?.blocked ?? blocked;

  const profileUrl = `${PATH.PROFILE}/${encodeURIComponent(user.username)}`;
  function closeMenu() {
    setClosingItems({
      kind,
      blocked,
    });
    tooltipRef.current?.close();
  }

  return (
    <>
      <a
        className={NAME_CLASSES[kind]}
        href={profileUrl}
        onClick={(event) => {
          // A modified click still opens the profile, like other links.
          if (event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
          }
          event.preventDefault();
          const tooltip = tooltipRef.current!;
          if (tooltip.isOpen) {
            tooltip.close();
          } else {
            // The tooltip measures the menu as it opens, so the menu must show its items first.
            flushSync(() => {
              setClosingItems(undefined);
            });
            tooltip.openUntilClickElsewhere();
          }
        }}
        ref={anchorRef}
        rel="noopener noreferrer"
        target="_blank"
      >
        {user.username}
      </a>
      {createPortal(
        <ul className="tw:m-0 tw:list-none tw:p-0">
          <li>
            <a
              className={ITEM_CLASS_NAME}
              href={profileUrl}
              onClick={closeMenu}
              rel="noopener noreferrer"
              target="_blank"
            >
              <i className={`fas fa-user ${ICON_CLASS_NAME}`} />
              Profile
            </a>
          </li>
          {menuKind !== "self" && (
            <>
              <li>
                <MenuButton
                  icon="fa-envelope"
                  onClick={() => {
                    closeMenu();
                    startPrivateMessage(user.username);
                  }}
                >
                  Private Message
                </MenuButton>
              </li>
              <li>
                {menuKind === "friend" ? (
                  <MenuButton
                    icon="fa-user-minus"
                    onClick={() => {
                      closeMenu();
                      globals.connection.send("friendRemove", {
                        username: user.username,
                      });
                    }}
                  >
                    Remove from Friends
                  </MenuButton>
                ) : (
                  <MenuButton
                    icon="fa-user-plus"
                    onClick={() => {
                      closeMenu();
                      globals.connection.send("friendAdd", {
                        username: user.username,
                      });
                    }}
                  >
                    Add to Friends
                  </MenuButton>
                )}
              </li>
              <li>
                <MenuButton
                  icon={menuBlocked ? "fa-circle-check" : "fa-ban"}
                  onClick={() => {
                    closeMenu();
                    globals.connection.send(
                      menuBlocked ? "blockRemove" : "blockAdd",
                      {
                        username: user.username,
                      },
                    );
                  }}
                >
                  {menuBlocked ? "Unblock" : "Block"}
                </MenuButton>
              </li>
            </>
          )}
        </ul>,
        menu,
      )}
    </>
  );
}

function MenuButton({
  icon,
  onClick,
  children,
}: {
  readonly icon: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <button className={ITEM_CLASS_NAME} onClick={onClick} type="button">
      <i className={`fas ${icon} ${ICON_CLASS_NAME}`} />
      {children}
    </button>
  );
}

/** Starts a private message to a user in the lobby chat, which is also shown in the pre-game. */
function startPrivateMessage(name: string) {
  // Small screens show the online users in place of the lobby chat. Show the chat first, so that it
  // can take the focus.
  const { screen, lobbyPanel } = store.getState().session;
  if (lobbyPanel === "online") {
    flushSync(() => {
      store.dispatch(
        lobbyPanelChanged(screen === Screen.PreGame ? "gameChat" : "chat"),
      );
    });
  }

  store.dispatch(
    chatDraftChanged({
      room: "lobby",
      text: `/pm ${name} `,
    }),
  );
  getHtmlElement(`#${CHAT_INPUT_ID.lobby}`).focus();
}
