// What is under a player's name beside their hand: their clock, the pause button, the H-Group
// warning, and the room for the clue button.

import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getButtonTextColorStyle,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { MAX_CLUES } from "@hanabi-live/game";
import { useEffect, useRef } from "react";
import * as clock from "../clock.ts";
import type { PauseAction } from "../pause.ts";
import { useClock } from "./hooks.ts";
import { CLUE_BUTTON_COLUMN_HEIGHT } from "./layoutSizes.ts";
import { RAISED_BUTTON_CLASS } from "./surfaces.ts";
import type { TurnWarning } from "./tableView.ts";
import { getNoDiscardText } from "./tableView.ts";
import type { Seat } from "./viewTypes.ts";

/**
 * The time under a player's name. The current player's clock is the one that runs, so it is
 * brighter.
 */
export function PlayerClock({
  seat,
  underName,
  pauseAction,
  pauseSent,
  onPause,
  reducedMotion,
}: {
  readonly seat: Seat;

  /** Whether the clock is under the name, where it lines up with the name's text. */
  readonly underName: boolean;

  /** What the pause button beside the clock does. Only the viewer's own clock has one. */
  readonly pauseAction: PauseAction | undefined;
  readonly pauseSent: boolean;
  readonly onPause: () => void;
  readonly reducedMotion: boolean;
}): React.JSX.Element | undefined {
  const seatClock = seat.clock;
  const { playerIndex } = seat;
  const time = useClock(() =>
    seatClock === undefined
      ? undefined
      : (seatClock.endTime ?? clock.getPlayerTime(playerIndex)),
  );
  // The clock of the player whose time goes now. In the in-game replay, this is not the player of
  // the turn on screen. The clocks show the game as it stands.
  const running = useClock(
    () =>
      seatClock !== undefined
      && seatClock.endTime === undefined
      && clock.getActivePlayerIndex() === playerIndex,
  );
  // The tooltip of the clock that runs gives the time taken on this turn.
  const turnTime = useClock(() => (running ? clock.getTurnTime() : undefined));
  if (seatClock === undefined || time === undefined) {
    return undefined;
  }

  const lowTime =
    seatClock.timed && running && !seatClock.paused && clock.isLowOnTime(time);
  let clockClass = running
    ? "tw:font-bold tw:text-game-text"
    : "tw:font-medium tw:text-game-muted";
  if (lowTime) {
    clockClass = "tw:font-bold tw:text-card-ink";
  }

  // The clock shows its time, so its tooltip says what the time is.
  let tooltip: string | undefined;
  if (!seatClock.tooltip) {
    tooltip = undefined;
  } else if (turnTime !== undefined) {
    tooltip = `Time taken on this turn: <strong>${millisecondsToClockString(turnTime)}</strong>`;
  } else if (seatClock.endTime === undefined) {
    tooltip = seatClock.timed ? "Time left" : "Time taken in this game";
  } else {
    tooltip = seatClock.timed
      ? "Time left when the game ended"
      : "Time taken in the whole game";
  }

  return (
    <span
      className={`tw:flex tw:items-center tw:gap-2 ${underName ? "tw:pl-3.5" : ""}`}
      data-name-slide
    >
      <span
        className={`tw:relative tw:text-sm tw:tabular-nums ${clockClass}`}
        ref={tooltipRefHtml(tooltip)}
      >
        {lowTime && <LowTimeFlash reducedMotion={reducedMotion} />}
        <span className="tw:relative">{millisecondsToClockString(time)}</span>
      </span>
      {pauseAction !== undefined && (
        <PauseButton
          action={pauseAction}
          // Only a pause waits for the server. A queued pause shows at once.
          disabled={pauseSent && pauseAction === "pause"}
          onPause={onPause}
        />
      )}
    </span>
  );
}

/** How long one flash of a clock that is almost out of time takes, in milliseconds. */
const LOW_TIME_FLASH_MILLISECONDS = 1000;

/**
 * The red behind a clock that is almost out of time. It flashes once a second, with the warning
 * sound, as the classic screen's timer does. With "Reduced motion", it stays lit, so that the
 * player still sees the warning.
 */
function LowTimeFlash({
  reducedMotion,
}: {
  readonly reducedMotion: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const flash = ref.current;
    if (flash === null || reducedMotion) {
      return undefined;
    }

    const animation = flash.animate([{ opacity: 1 }, { opacity: 0.35 }], {
      duration: LOW_TIME_FLASH_MILLISECONDS,
      easing: "ease-in",
      iterations: Infinity,
    });
    return () => {
      animation.cancel();
    };
  }, [reducedMotion]);

  return (
    <span
      aria-hidden="true"
      className="tw:absolute tw:-inset-x-1.5 tw:-inset-y-0.5 tw:rounded-game-control tw:bg-game-error"
      data-low-time
      ref={ref}
    />
  );
}

const PAUSE_BUTTON_TOOLTIP = {
  pause: "Pause the game.",
  queue: "Queue a pause: the game pauses when your turn starts.",
  unqueue:
    "Your pause is queued: the game pauses when your turn starts. Click to cancel it.",
} as const satisfies Record<PauseAction, string>;

/**
 * The button beside the viewer's clock in a timed game. On their turn, it pauses the game. On
 * another player's turn, it queues a pause, and stays lit in the color of the turn until the pause
 * happens or the player cancels it.
 */
function PauseButton({
  action,
  disabled,
  onPause,
}: {
  readonly action: PauseAction;
  readonly disabled: boolean;
  readonly onPause: () => void;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const queued = action === "unqueue";
  return (
    <button
      aria-label={queued ? "Cancel the queued pause" : "Pause the game"}
      aria-pressed={action === "pause" ? undefined : queued}
      className={`tw:flex tw:size-6 tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-full tw:border-0 tw:bg-white/15 tw:text-[10px] tw:hover:bg-white/25 tw:disabled:cursor-default tw:disabled:opacity-40 tw:disabled:hover:bg-white/15 ${FADE_LAYER_PARENT_CLASS} ${RAISED_BUTTON_CLASS} ${
        queued ? "tw:text-card-ink" : "tw:text-game-text"
      }`}
      data-pause-button
      disabled={disabled}
      onClick={onPause}
      ref={tooltipRef(PAUSE_BUTTON_TOOLTIP[action])}
      style={getButtonTextColorStyle(queued, reducedMotion)}
      type="button"
    >
      {/* The color of the turn fades in while the pause is queued. */}
      <FadeLayer
        className="tw:bg-game-turn tw:group-hover/layer:brightness-110"
        reducedMotion={reducedMotion}
        shown={queued}
      />
      <i aria-hidden="true" className="fas fa-pause" />
    </button>
  );
}

const TURN_WARNING = {
  maxClues: {
    label: `${MAX_CLUES} Clues`,
    icon: "fa-ban",
    // The color of the clue count at the maximum.
    colorClass: "tw:text-clue",
    badgeClass: "tw:border-clue tw:bg-clue/30 tw:text-game-text",
    tooltip: getNoDiscardText,
  },
  locked: {
    label: "Locked",
    icon: "fa-lock",
    colorClass: "tw:text-game-text",
    badgeClass: "tw:border-game-text/70 tw:bg-game-text/20 tw:text-game-text",
    tooltip: (name: string) =>
      `Every card in this hand is clued, so ${name} may not be able to discard.`,
  },
  doubleDiscard: {
    label: "Double Discard",
    icon: "fa-triangle-exclamation",
    colorClass: "tw:text-game-turn",
    badgeClass: "tw:border-game-turn tw:bg-game-turn/30 tw:text-game-text",
    // The warning shows only when there is a text.
    tooltip: (_name: string, doubleDiscardText = "") => doubleDiscardText,
  },
} as const satisfies Record<
  TurnWarning,
  {
    readonly label: string;
    readonly icon: string;

    /** The color of the warning after the clock, with the name above the cards. */
    readonly colorClass: string;

    /**
     * The colors of the badge under the name, with the name beside the cards. It is a tinted box
     * with a border, and not a solid shape with a shadow, so that it does not look like a button.
     */
    readonly badgeClass: string;

    /**
     * The tooltip, with the name of the player whose hand shows the warning, and the text of a
     * "Double Discard" situation.
     */
    readonly tooltip: (
      name: string,
      doubleDiscardText: string | undefined,
    ) => string;
  }
>;

/** Every H-Group warning, so that a hand can keep room for the widest. */
const TURN_WARNINGS = Object.keys(TURN_WARNING) as readonly TurnWarning[];

/**
 * The H-Group warning for the current player, under their clock. The player turns on "Enable
 * H-Group features" to see it. Every hand keeps room for the widest warning, with all of the
 * warnings drawn in one cell and only the current one visible. A warning that comes or goes then
 * does not change the size of the hand, which would move the cards.
 */
export function TurnWarningTag({
  doubleDiscardText,
  name,
  warning,
  underName,
}: {
  readonly doubleDiscardText?: string;
  readonly name: string;
  readonly warning: TurnWarning | undefined;
  readonly underName: boolean;
}): React.JSX.Element {
  return (
    <span
      className={`tw:grid tw:text-[13px] tw:leading-tight ${underName ? "tw:self-stretch tw:font-bold" : "tw:font-semibold"}`}
      data-turn-warnings={underName ? true : undefined}
    >
      {TURN_WARNINGS.map((key) => {
        const { label, icon, colorClass, badgeClass, tooltip } =
          TURN_WARNING[key];
        const shown = key === warning;
        return (
          <span
            aria-hidden={shown ? undefined : true}
            // Under the name, the warning is a badge in the name column below the clock.
            className={`tw:col-start-1 tw:row-start-1 tw:flex ${
              underName
                ? `tw:items-center tw:justify-center tw:gap-2 tw:self-center tw:text-center tw:rounded-game-control tw:border-2 tw:border-solid tw:px-2.5 tw:py-1 ${badgeClass}`
                : `tw:items-baseline tw:gap-1.5 ${colorClass}`
            } ${shown ? "" : "tw:invisible"}`}
            data-turn-warning={shown ? key : undefined}
            key={key}
            ref={
              shown ? tooltipRef(tooltip(name, doubleDiscardText)) : undefined
            }
          >
            <i
              aria-hidden="true"
              className={`fas ${icon} ${underName ? colorClass : ""}`}
            />
            <span>{label}</span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * The room below a player's name for their clue button, in the phone layout with the names beside
 * the cards. It also holds the H-Group warning. The two never show at the same time: the warning is
 * on the current player's hand, and the buttons are on the other hands. The negative margin cancels
 * the column's gap, which the button's height includes.
 */
export function ClueButtonSlot({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className="tw:relative tw:-mt-1 tw:self-stretch tw:pt-1"
      style={{ minHeight: CLUE_BUTTON_COLUMN_HEIGHT }}
    >
      {children}
    </div>
  );
}
