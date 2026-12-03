// The message modals: a warning, an error, the idle warning, a question, and the password of a
// table. "modals.ts" opens and closes the dialog that holds them.

import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import { LOCAL_STORAGE_KEY } from "@hanabi-live/client-core/constants.ts";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import {
  ModalButton as Button,
  MODAL_ACTIONS_CLASS_NAME,
  MODAL_COLUMN_CLASS_NAME,
  MODAL_DESCRIPTION_CLASS_NAME,
  MODAL_TITLE_CLASS_NAME,
  ModalIcon,
} from "@hanabi-live/client-core/ModalParts.tsx";
import {
  closeModals,
  confirm,
  keepPlaying,
} from "@hanabi-live/client-core/modals.ts";
import type {
  ErrorCause,
  MessageModal as Modal,
} from "@hanabi-live/client-core/modalSlice.ts";
import { selectMessageModal } from "@hanabi-live/client-core/modalSlice.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { BREATHE_MILLISECONDS } from "@hanabi-live/client-game/newUi/ReconnectingPanel.tsx";
import { signOut } from "@hanabi-live/client-lobby/signOut.ts";
import { sendTableRequest } from "@hanabi-live/client-lobby/tables/tableActions.ts";
import { IDLE_WARNING_MS, SECONDS_PER_MINUTE } from "@hanabi-live/data";
import { SECOND_IN_MILLISECONDS } from "complete-common";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * The text of a warning or an error. A list in it (such as the versions of an outdated client) has
 * the same space above and below.
 */
const MESSAGE_CLASS_NAME = "tw:[&_ul]:my-[1em]";

/**
 * The text of a warning or an error sits in the middle, and keeps the line breaks of a message from
 * the server. A stack trace keeps its lines on the left and scrolls, and a list loses its bullets,
 * so that it stays in the middle too.
 */
const CENTERED_MESSAGE_CLASS_NAME =
  "tw:w-full tw:text-balance tw:whitespace-pre-line tw:[&_ul]:list-none tw:[&_ul]:p-0 tw:[&_pre]:max-h-[12em] tw:[&_pre]:overflow-auto tw:[&_pre]:text-left";

/** The icon of each cause of an error, in its color. */
const ERROR_ICONS = {
  disconnected: "fa-plug tw:text-game-turn",
  maintenance: "fa-plug tw:text-game-turn",
  failed: "fa-triangle-exclamation tw:text-game-error",
} as const satisfies Record<ErrorCause, string>;

const ERROR_TITLES = {
  disconnected: "You were disconnected.",
  maintenance: "The server is down.",
  failed: "Something went wrong.",
} as const satisfies Record<ErrorCause, string>;

export function MessageModal(): React.JSX.Element | undefined {
  const modal = useAppSelector(selectMessageModal);
  const id = useAppSelector((state) => state.modal.open?.id);
  // Each modal starts again, so that it focuses its button.
  return modal === undefined ? undefined : (
    <ModalContent key={id} modal={modal} />
  );
}

function ModalContent({ modal }: { readonly modal: Modal }) {
  switch (modal.type) {
    case "warning": {
      return (
        <section className={MODAL_COLUMN_CLASS_NAME} id="warning-modal">
          <ModalIcon icon="fa-exclamation tw:text-game-turn" />
          {/* A warning has no title: its text says what happened. It can hold markup from the server
              and the client. */}
          <p
            className={`${MESSAGE_CLASS_NAME} ${CENTERED_MESSAGE_CLASS_NAME} tw:mt-[1em] tw:text-[1.125em]`}
            dangerouslySetInnerHTML={{ __html: modal.html }}
          />
          <ul className={MODAL_ACTIONS_CLASS_NAME}>
            <li>
              <Button autoFocus onClick={closeModals} variant="primary">
                Close
              </Button>
            </li>
          </ul>
        </section>
      );
    }

    case "error": {
      return <ErrorModal modal={modal} />;
    }

    case "idle": {
      return <IdleModal modal={modal} />;
    }

    case "confirm": {
      return (
        <section className={MODAL_COLUMN_CLASS_NAME} id="confirm-modal">
          <ModalIcon icon="fa-triangle-exclamation tw:text-game-error" />
          <h3 className={MODAL_TITLE_CLASS_NAME}>{modal.title}</h3>
          <p className={MODAL_DESCRIPTION_CLASS_NAME}>{modal.description}</p>
          {/* The action can go wrong, such as a play that can misplay, so "Cancel" is the main button
              and Enter does not take the action. */}
          <ul className={MODAL_ACTIONS_CLASS_NAME}>
            <li>
              <Button onClick={confirm} variant="alt">
                {modal.confirmText}
              </Button>
            </li>
            <li>
              <Button autoFocus onClick={closeModals} variant="primary">
                Cancel
              </Button>
            </li>
          </ul>
        </section>
      );
    }

    case "password": {
      return (
        <PasswordModal
          leaveTableId={modal.leaveTableId}
          tableId={modal.tableId}
        />
      );
    }
  }
}

/**
 * An error, after which the page must load again. While the client waits for the server to come
 * back from maintenance, the icon breathes, like the icon of the panel that shows while the game
 * reconnects. The breath only decorates.
 */
function ErrorModal({
  modal,
}: {
  readonly modal: Extract<Modal, { type: "error" }>;
}) {
  const reducedMotion = useReducedMotion();
  const iconRef = useRef<HTMLElement>(null);
  const waiting = modal.cause === "maintenance";

  useLayoutEffect(() => {
    const icon = iconRef.current;
    if (!waiting || icon === null || reducedMotion) {
      return undefined;
    }

    const breathe = icon.animate(
      [{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }],
      {
        duration: BREATHE_MILLISECONDS,
        easing: "ease-in-out",
        iterations: Infinity,
      },
    );
    return () => {
      breathe.cancel();
    };
  }, [waiting, reducedMotion]);

  return (
    <section className={MODAL_COLUMN_CLASS_NAME} id="error-modal">
      <ModalIcon icon={ERROR_ICONS[modal.cause]} iconRef={iconRef} />
      <h3 className={MODAL_TITLE_CLASS_NAME}>{ERROR_TITLES[modal.cause]}</h3>
      {/* Errors can hold the formatted stack trace from "errors.ts". */}
      <p
        className={`${MESSAGE_CLASS_NAME} ${CENTERED_MESSAGE_CLASS_NAME} tw:text-game-muted`}
        dangerouslySetInnerHTML={{ __html: modal.html }}
      />
      <ul className={MODAL_ACTIONS_CLASS_NAME}>
        <li>
          <Button
            autoFocus
            onClick={() => {
              globalThis.location.reload();
            }}
            variant="primary"
          >
            Reload
          </Button>
        </li>
        <li>
          <Button onClick={signOut} variant="alt">
            Sign out
          </Button>
        </li>
      </ul>
    </section>
  );
}

/** How long the ring of the idle warning takes to fill up again after "Keep playing". */
const IDLE_REFILL_MILLISECONDS = 250;

/** The radius of the ring of the idle warning, in the units of its view box (0 to 100). */
const IDLE_RING_RADIUS = 45;

function IdleModal({
  modal,
}: {
  readonly modal: Extract<Modal, { type: "idle" }>;
}) {
  const reducedMotion = useReducedMotion();
  const [now, setNow] = useState(Date.now);
  // "Keep playing" fills the ring up again before the modal closes, so that the player sees the
  // time go back to the start.
  const [refilling, setRefilling] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, SECOND_IN_MILLISECONDS);
    return () => {
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!refilling) {
      return undefined;
    }

    const timeout = setTimeout(keepPlaying, IDLE_REFILL_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [refilling]);

  const remaining = refilling
    ? IDLE_WARNING_MS
    : Math.max(0, modal.deadline - now);
  const fraction = Math.min(1, remaining / IDLE_WARNING_MS);
  const lastMinute = remaining < SECONDS_PER_MINUTE * SECOND_IN_MILLISECONDS;
  const colorClass = lastMinute ? "tw:text-game-error" : "tw:text-game-turn";

  return (
    <section className={MODAL_COLUMN_CLASS_NAME} id="idle-modal">
      <div className="tw:relative tw:size-[8.5em]">
        <svg
          aria-hidden
          className="tw:size-full tw:-rotate-90"
          viewBox="0 0 100 100"
        >
          <circle
            className="tw:stroke-game-line/30"
            cx="50"
            cy="50"
            fill="none"
            r={IDLE_RING_RADIUS}
            strokeWidth="6"
          />
          <circle
            className={`tw:stroke-current ${colorClass}`}
            cx="50"
            cy="50"
            fill="none"
            pathLength={1}
            r={IDLE_RING_RADIUS}
            strokeDasharray="1 1"
            // The spent time grows clockwise from the top, like the hand of a clock.
            strokeDashoffset={fraction - 1}
            strokeLinecap="round"
            strokeWidth="6"
            style={
              refilling
                ? {
                    transition: `stroke-dashoffset ${IDLE_REFILL_MILLISECONDS}ms ease-out`,
                  }
                : undefined
            }
          />
        </svg>
        <span
          className={`tw:absolute tw:inset-0 tw:flex tw:items-center tw:justify-center tw:text-[2.25em] tw:font-semibold tw:tabular-nums ${colorClass}`}
          role="timer"
        >
          {millisecondsToClockString(remaining)}
        </span>
      </div>
      <h3 className="tw:mt-[0.5em] tw:mb-[0.25em]">This game ends soon.</h3>
      <p className="tw:text-game-muted">
        No one has taken a turn for a while.
        {!modal.canKeepPlaying && " Only a player can keep it going."}
      </p>
      <ul className={MODAL_ACTIONS_CLASS_NAME}>
        {modal.canKeepPlaying && (
          <li>
            <Button
              autoFocus
              onClick={() => {
                if (reducedMotion) {
                  keepPlaying();
                } else {
                  setRefilling(true);
                }
              }}
              variant="primary"
            >
              Keep playing
            </Button>
          </li>
        )}
        <li>
          <Button
            autoFocus={!modal.canKeepPlaying}
            onClick={closeModals}
            variant={modal.canKeepPlaying ? "alt" : undefined}
          >
            Dismiss
          </Button>
        </li>
      </ul>
    </section>
  );
}

function PasswordModal({
  tableId,
  leaveTableId,
}: {
  readonly tableId: number;
  readonly leaveTableId: number | undefined;
}) {
  // It starts with the password that we typed last.
  const [password, setPassword] = useState(
    () => localStorage.getItem(LOCAL_STORAGE_KEY.JOIN_TABLE_PASSWORD) ?? "",
  );

  function submit() {
    // A second join before the server answers sends nothing, like a second click on a row.
    sendTableRequest((onReply) => {
      // The server refuses a join while we sit at another table.
      if (leaveTableId !== undefined) {
        globals.connection.send("tableLeave", { tableId: leaveTableId });
      }
      globals.connection.send(
        "tableJoin",
        {
          tableId,
          ...(password !== "" && { password }),
        },
        onReply,
      );
    });
    localStorage.setItem(LOCAL_STORAGE_KEY.JOIN_TABLE_PASSWORD, password);
    closeModals();
  }

  return (
    <section className={MODAL_COLUMN_CLASS_NAME} id="password-modal">
      <ModalIcon icon="fa-lock tw:text-game-turn" />
      <h3 className={MODAL_TITLE_CLASS_NAME}>This game has a password.</h3>
      {/* The modal only asks for the password. */}
      <input
        aria-label="Password"
        autoFocus
        className="tw:mt-[0.75em] tw:mb-[1.25em] tw:w-full"
        id="password-modal-password"
        onChange={(event) => {
          setPassword(event.target.value);
        }}
        onFocus={(event) => {
          event.target.select();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") {
            return;
          }

          event.preventDefault();
          submit();
        }}
        placeholder="Password"
        type="text"
        value={password}
      />
      <ul className={MODAL_ACTIONS_CLASS_NAME}>
        <li>
          <Button onClick={submit} variant="primary">
            Join
          </Button>
        </li>
        <li>
          <Button onClick={closeModals} variant="alt">
            Cancel
          </Button>
        </li>
      </ul>
    </section>
  );
}
