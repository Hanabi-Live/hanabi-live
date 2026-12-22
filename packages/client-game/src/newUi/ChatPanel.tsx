import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getButtonTextColorStyle,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { SpectatorsIcon } from "@hanabi-live/client-core/SpectatorsIcon.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getNameClassName } from "@hanabi-live/client-core/nameClassName.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml, pluralize } from "@hanabi-live/client-core/utils.ts";
import { Fragment, useEffect, useLayoutEffect, useRef } from "react";
import { GAME_CHAT_TEXT_ID } from "../GameChatBox.tsx";
import * as gameChat from "../chat.ts";
import { ALT_HOTKEY, altHotkeyHtml } from "../hotkeys.ts";
import { toggleZen } from "../zen.ts";
import { CHAT_BOX_CLASSES, CHAT_BOX_COLORS } from "./chatBoxStyles.ts";
import { chatWindowClosed, focusChatWindow, popOutChat } from "./chatWindow.ts";
import { CHAT_RAIL_WIDTH } from "./layoutSizes.ts";
import {
  fadeOutCopy,
  SLIDE,
  SLIDE_BACK,
  useAppeared,
  useFade,
} from "./motion.ts";
import { RAISED_BUTTON_CLASS } from "./surfaces.ts";

const HEADER_BUTTON_CLASSES =
  "tw:flex tw:size-9 tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-game-control tw:border-0 tw:bg-transparent tw:text-game-muted tw:hover:bg-game-raised tw:hover:text-game-text";

/**
 * Moves the chat box from the classic chat window into the container. Returns a function that gives
 * it back, or nothing if the page has no chat box.
 */
function borrowChatBox(container: HTMLElement): (() => void) | undefined {
  const box = document.querySelector("#game-chat-modal-white");
  const modal = document.querySelector("#game-chat-modal");
  if (box === null || modal === null) {
    return undefined;
  }

  container.append(box);
  box.classList.add(...CHAT_BOX_CLASSES);
  const text = box.querySelector(`#${GAME_CHAT_TEXT_ID}`);
  if (text !== null) {
    text.scrollTop = text.scrollHeight;
  }

  return () => {
    box.classList.remove(...CHAT_BOX_CLASSES);
    modal.append(box);
  };
}

/** A person watching the game, and the player whom they shadow, if any. */
interface ChatSpectator {
  readonly username: string;
  readonly shadowing: string | undefined;
}

/**
 * The in-game chat, along the right edge of the screen. It shows the same chat box as the classic
 * screen's chat window, which keeps its emoji, commands, typing indicator, and history. When it is
 * collapsed, a thin rail shows the unread messages and the spectators instead. Right-clicking the
 * chat button turns zen mode on or off.
 */
export function ChatPanel({
  open,
  railHidden,
  zen,
  zenAvailable,
  poppedOut,
  overlay,
  spectators,
  ourUsername,
  spectatorsTooltip,
}: {
  readonly open: boolean;

  /**
   * Whether the collapsed chat has no rail, because its button is in the panel of the right column
   * (see "StatusStrip.tsx").
   */
  readonly railHidden: boolean;

  /**
   * Whether zen mode is on. The chat button then shows a yin-yang and no unread messages, and the
   * screen passes no spectators.
   */
  readonly zen: boolean;

  /**
   * Whether the player can turn zen mode on. A finished game has no players to distract, so zen
   * mode is off, and the tooltips do not offer it (see "zen.ts").
   */
  readonly zenAvailable: boolean;

  /**
   * Whether the chat is in its own window (see "client/src/ChatWindow.tsx"). The panel then stays
   * collapsed.
   */
  readonly poppedOut: boolean;

  /** Whether the open panel covers the table, on windows too narrow to fit both side by side. */
  readonly overlay: boolean;

  /**
   * The people watching the game. In an ongoing game, a spectator who shadows a player has the
   * player's name.
   */
  readonly spectators: readonly ChatSpectator[];

  /** Our own name, which the list of spectators shows in our color. */
  readonly ourUsername: string;

  /** The tooltip of the rail's spectator count, which lists the people watching, one per line. */
  readonly spectatorsTooltip: string;
}): React.JSX.Element {
  // Our friends' names, which the list of spectators shows in the friend color.
  const friends = useAppSelector((root) => root.session.friends);
  const boxRef = useRef<HTMLDivElement>(null);

  // Borrow the chat box from the classic chat window while the panel is open, and give it back when
  // the panel closes, so that the classic screen can show it again.
  useLayoutEffect(() => {
    const container = boxRef.current;
    return !open || poppedOut || container === null
      ? undefined
      : borrowChatBox(container);
  }, [open, poppedOut]);

  // Zen mode hides the chat when it turns on (see "zen.ts"). That collapses the panel, but it does
  // not close a chat that is in its own window, so the panel closes the window.
  const zenBeforeRef = useRef(zen);
  useEffect(() => {
    const turnedOn = zen && !zenBeforeRef.current;
    zenBeforeRef.current = zen;
    if (turnedOn && poppedOut) {
      chatWindowClosed();
    }
  }, [zen, poppedOut]);

  const spectatorsLabel = `${spectators.length} watching`;

  if (!open || poppedOut) {
    // In the phone layout, the chat button is on the bottom bar instead (see "StatusStrip.tsx"),
    // and the rail is hidden, so that the table gets its width. The same happens when the bar is a
    // panel in the right column. The open panel's header still names the people watching.
    return (
      <aside
        aria-label="Chat, collapsed"
        className={`tw:shrink-0 tw:flex-col tw:items-center tw:gap-2.5 tw:border-l tw:border-game-raised tw:bg-game-panel tw:py-3.5 ${railHidden ? "tw:hidden" : "tw:flex tw:phone:hidden"}`}
        style={{ width: CHAT_RAIL_WIDTH }}
      >
        <ChatButton
          className={`tw:size-11 tw:bg-game-raised tw:text-game-text tw:hover:bg-game-line ${RAISED_BUTTON_CLASS}`}
          open={false}
          poppedOut={poppedOut}
          zen={zen}
          zenAvailable={zenAvailable}
        />
        {/* Only a count: the open panel's header names the people watching. */}
        {spectators.length > 0 && (
          <div
            aria-label={spectatorsLabel}
            className="tw:flex tw:flex-col tw:items-center tw:gap-0.5 tw:px-2 tw:py-1 tw:text-[13px] tw:text-game-muted"
            ref={tooltipRefHtml(spectatorsTooltip, { instant: true })}
            role="img"
          >
            <SpectatorsIcon />
            {spectators.length}
          </div>
        )}
      </aside>
    );
  }

  return (
    <OpenChat overlay={overlay}>
      <header className="tw:flex tw:items-start tw:gap-2 tw:border-b tw:border-game-zone tw:py-3.5 tw:pr-2 tw:pl-5 tw:text-sm tw:text-game-muted">
        {/* With no one watching, the header stays blank. It names everyone and whom each person
            shadows, and wraps when the names need more than one line. */}
        <div className="tw:min-w-0 tw:flex-1 tw:leading-relaxed">
          {spectators.length > 0 && (
            <>
              <SpectatorsIcon className="tw:mr-1.5" />
              Watching ({spectators.length}):{" "}
              <span className="tw:text-game-text">
                {spectators.map(({ username, shadowing }, i) => (
                  <Fragment key={username}>
                    {i > 0 && ", "}
                    {/* Our own name and our friends' names have their colors, as in the lobby. */}
                    <span
                      className={getNameClassName(
                        username,
                        ourUsername,
                        friends,
                      )}
                    >
                      {username}
                    </span>
                    {shadowing !== undefined && (
                      <>
                        {" ("}
                        <SpectatorsIcon /> <em>{shadowing}</em>)
                      </>
                    )}
                  </Fragment>
                ))}
              </span>
            </>
          )}
        </div>
        <button
          aria-label="Open chat in a new window"
          className={HEADER_BUTTON_CLASSES}
          onClick={popOutChat}
          ref={tooltipRef("Open chat in a new window")}
          type="button"
        >
          <i aria-hidden="true" className="fas fa-up-right-from-square" />
        </button>
        <button
          aria-label="Collapse chat"
          className={HEADER_BUTTON_CLASSES}
          onClick={() => {
            gameChat.hide();
          }}
          onContextMenu={toggleZenOnRightClick}
          ref={tooltipRefHtml(
            getZenTooltipHtml("Collapse chat", zen, zenAvailable),
          )}
          type="button"
        >
          <i aria-hidden="true" className="fas fa-angles-right" />
        </button>
      </header>
      <div
        className="tw:min-h-0 tw:flex-1"
        ref={boxRef}
        style={CHAT_BOX_COLORS}
      />
    </OpenChat>
  );
}

/**
 * The open chat. When it covers the table, it slides in from the right edge of the screen, and a
 * copy of it slides back out when it closes (see `fadeOutCopy`). Beside the table, it opens and
 * closes at once, since the cards change size to make room for it.
 */
function OpenChat({
  overlay,
  children,
}: {
  readonly overlay: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const asideRef = useRef<HTMLElement>(null);

  // A chat that starts or stops covering the table while it is open, such as when the window
  // changes size, does not slide. Only opening and closing it does.
  const slidesRef = useRef(false);
  useLayoutEffect(() => {
    slidesRef.current = overlay && !reducedMotion;
  }, [overlay, reducedMotion]);

  useLayoutEffect(() => {
    const aside = asideRef.current;
    if (aside === null) {
      return undefined;
    }
    const outside = { transform: "translateX(100%)" };
    if (slidesRef.current) {
      aside.animate([outside, { transform: "none" }], SLIDE);
    }

    // The chat is still on the page when the cleanup runs: React removes it after that.
    return () => {
      if (slidesRef.current) {
        fadeOutCopy(
          aside,
          [{ transform: getComputedStyle(aside).transform }, outside],
          SLIDE_BACK,
        );
      }
    };
  }, []);

  return (
    <aside
      aria-label="Chat"
      className={`tw:flex tw:w-[320px] tw:max-w-full tw:shrink-0 tw:flex-col tw:border-l tw:border-game-raised tw:bg-game-panel ${
        overlay
          ? "tw:absolute tw:inset-y-0 tw:right-0 tw:z-20 tw:shadow-2xl"
          : ""
      }`}
      ref={asideRef}
    >
      {children}
    </aside>
  );
}

/**
 * The button that opens the chat, or shows the chat window when the chat is popped out. While the
 * chat panel is open, it collapses the chat. It shows how many messages are unread. A right-click
 * turns zen mode on or off.
 */
export function ChatButton({
  zen,
  zenAvailable,
  open,
  poppedOut,
  className,
  pressedClassName,
}: {
  readonly zen: boolean;

  /** Whether the player can turn zen mode on (see `ChatPanel`). */
  readonly zenAvailable: boolean;

  /** Whether the chat panel is open. */
  readonly open: boolean;
  readonly poppedOut: boolean;

  /** The button's size and colors. */
  readonly className: string;

  /**
   * The color that lights the button while it collapses the chat, as a pressed toggle, such as
   * `tw:bg-game-text`. It fades in and out (see `FadeLayer`).
   */
  readonly pressedClassName?: string;
}): React.JSX.Element {
  // The button reads the count itself, so that a new message draws only the button again. Zen mode
  // hides the unread messages, as on the classic screen.
  const unreadMessages = useAppSelector((root) => root.gameChat.unread);
  const unread = zen ? 0 : unreadMessages;
  const collapses = open && !poppedOut;
  const showsUnread = unread > 0 && !collapses;
  const unreadAppeared = useAppeared(showsUnread);
  const reducedMotion = useReducedMotion();
  let action = "Open chat";
  if (poppedOut) {
    action = "Show chat window";
  } else if (collapses) {
    action = "Collapse chat";
  }
  let label = action;
  if (zen) {
    label = `${action}, in zen mode`;
  } else if (!poppedOut && !collapses && unread > 0) {
    label = `Open chat, ${unread} unread ${pluralize(unread, "message")}`;
  }
  let icon = "fa-comment";
  if (zen) {
    icon = "fa-yin-yang";
  } else if (poppedOut) {
    icon = "fa-up-right-from-square";
  }

  return (
    <button
      aria-label={label}
      aria-pressed={collapses ? true : undefined}
      className={`tw:flex tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-game-control tw:border-0 ${FADE_LAYER_PARENT_CLASS} ${className}`}
      onClick={() => {
        if (poppedOut) {
          focusChatWindow(true);
        } else if (collapses) {
          gameChat.hide();
        } else {
          gameChat.show();
        }
      }}
      onContextMenu={toggleZenOnRightClick}
      ref={tooltipRefHtml(getZenTooltipHtml(action, zen, zenAvailable))}
      style={getButtonTextColorStyle(collapses, reducedMotion)}
      type="button"
    >
      {pressedClassName !== undefined && (
        <FadeLayer
          className={pressedClassName}
          reducedMotion={reducedMotion}
          shown={collapses}
        />
      )}
      <i aria-hidden="true" className={`fas ${icon}`} />
      {showsUnread && <UnreadBadge fadesIn={unreadAppeared} unread={unread} />}
    </button>
  );
}

/** The count of unread messages on the chat button. It fades in and out. */
function UnreadBadge({
  unread,
  fadesIn,
}: {
  readonly unread: number;

  /** Whether the badge fades in, which it does only when it appears while the screen shows. */
  readonly fadesIn: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  useFade(ref, {
    reducedMotion,
    fadesIn,
  });
  return (
    <span
      className="tw:absolute tw:-top-1 tw:-right-1 tw:flex tw:h-5 tw:min-w-5 tw:items-center tw:justify-center tw:rounded-full tw:bg-clue tw:px-1.5 tw:text-xs tw:font-bold tw:text-card-ink"
      ref={ref}
    >
      {unread}
    </span>
  );
}

/** A right-click on a button that opens or collapses the chat turns zen mode on or off. */
function toggleZenOnRightClick(event: React.MouseEvent) {
  event.preventDefault();
  toggleZen();
}

/**
 * The tooltip of a button that opens or collapses the chat, as HTML. A right-click turns zen mode
 * on or off, but only in a game that is not finished.
 */
function getZenTooltipHtml(
  action: string,
  zen: boolean,
  zenAvailable: boolean,
): string {
  let text = action;
  if (zen) {
    text = `Zen mode hides the chat and who is watching. Click to ${action.toLowerCase()}. Right-click to leave zen mode.`;
  } else if (zenAvailable) {
    text = `${action}. Right-click for zen mode, which hides the chat and who is watching.`;
  }
  return `${escapeHtml(text)}${altHotkeyHtml(ALT_HOTKEY.chat)}`;
}
