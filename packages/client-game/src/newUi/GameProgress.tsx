// The game's progress, the turn and the score, and the parts of a stat that the bar shares with it.

import { NO_BREAK_SPACE } from "@hanabi-live/client-core/constants.ts";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { useRef } from "react";
import { LOW_SCORE_PHASE_COLOR } from "../constants.ts";
import { LOW_SCORE_PHASE_CARDS_PER_SUIT } from "../efficiency.ts";
import { useColorblindMode } from "./cardFace.ts";
import { STAT_VALUE_HEIGHT, TABLE_PROGRESS_GAP } from "./layoutSizes.ts";
import { useAppeared, useFade } from "./motion.ts";

/**
 * The text that says when the H-Group's "Low Score Phase" ends, such as "It lasts until the score
 * reaches 10 (2 x number of suits).". A no-break space keeps "2 x" on one line.
 */
function getLowScorePhaseEndText(numSuits: number): string {
  const endScore = numSuits * LOW_SCORE_PHASE_CARDS_PER_SUIT;
  return `It lasts until the score reaches ${endScore} (${LOW_SCORE_PHASE_CARDS_PER_SUIT}${NO_BREAK_SPACE}x number of suits).`;
}

/** The paragraph of a help icon's tooltip, which wraps to a narrow column. */
const HELP_PARAGRAPH_CLASS = "tw:m-0 tw:max-w-[19em] tw:phone:max-w-[15em]";

/** The HTML of a tooltip that is one paragraph of help. */
function getHelpTooltip(helpHtml: string): string {
  return `<p class="${HELP_PARAGRAPH_CLASS}">${helpHtml}</p>`;
}

/**
 * The label and the tooltip of a help icon whose tooltip is one paragraph of help (see `HelpIcon`).
 * The label is the text of the paragraph, for screen readers.
 */
export function getHelpIconProps(
  topic: string,
  helpHtml: string,
): { readonly label: string; readonly tooltip: string } {
  return {
    label: `About ${topic}: ${helpHtml.replaceAll(/<[^<>]*>/gu, "")}`,
    tooltip: getHelpTooltip(helpHtml),
  };
}

/** A row of stats, such as the turn and the score, which sit on one baseline. */
export const STAT_ROW_CLASS =
  "tw:flex tw:shrink-0 tw:items-end tw:gap-6 tw:phone:gap-5 tw:narrow-530:gap-4";

/** Explains why the score has another color in the H-Group's "Low Score Phase", as HTML. */
function getLowScorePhaseHelp(numSuits: number): string {
  return `It is the <strong>Low Score Phase</strong> of the H-Group's conventions. ${getLowScorePhaseEndText(numSuits)}`;
}

/** The game's progress: the turn and the score (see `GameProgress`). */
export interface GameProgressValues {
  readonly turn: number;

  /**
   * The HTML of the tooltip of the turn's information icon: the most turns and rounds that are
   * left. The icon is hidden when the game has no such limit.
   */
  readonly turnTooltip: string | undefined;

  /** Asks which turn to go to. */
  readonly onTurnClick: () => void;

  /**
   * The last turn of the game, while the screen shows a replay, so that the turn reads as "5 / 21".
   * It is `undefined` in the game as it stands, in a hypothetical, and in a spoiler-free replay.
   */
  readonly lastTurn: number | undefined;

  /**
   * The score, or in "Throw It in a Hole" variants, where the players cannot see the score, the
   * cards that they played.
   */
  readonly score: number;

  /** The maximum score, or `undefined` when the players cannot see the score. */
  readonly maxScore: number | undefined;

  /** "Score", or "Plays" when the players cannot see the score. */
  readonly scoreLabel: string;

  /**
   * Whether the score is in the H-Group's "Low Score Phase" and the player follows the H-Group's
   * conventions, so that it is in another color, as on the classic screen.
   */
  readonly lowScorePhase: boolean;

  /** The number of suits, which sets the score at which the "Low Score Phase" ends. */
  readonly numSuits: number;
}

/**
 * The text of a stat's label and value. Their line heights are close to their text, so that the
 * space above the labels and below the values looks the same. (A taller line box adds space above
 * the small labels that no one can see is part of the box.)
 */
export const STAT_LABEL_CLASS =
  "tw:block tw:text-[13px] tw:leading-[16px] tw:text-game-muted";

/**
 * The sizes of the values. The score is what players check most, so it is the largest. Pace and
 * efficiency help to plan, so they are smaller and quieter than the game's progress.
 */
const STAT_VALUE_CLASS = {
  large:
    "tw:text-[28px] tw:leading-[30px] tw:font-bold tw:text-game-text tw:phone:text-[20px] tw:phone:leading-[24px]",
  normal:
    "tw:text-[22px] tw:leading-[30px] tw:font-bold tw:text-game-text tw:phone:text-[17px] tw:phone:leading-[24px]",
  small:
    "tw:text-[17px] tw:leading-[30px] tw:font-semibold tw:text-game-text/85 tw:phone:leading-[24px]",
} as const;

export function Stat({
  label,
  size = "normal",
  truncate = true,
  children,
}: {
  readonly label: React.ReactNode;
  readonly size?: keyof typeof STAT_VALUE_CLASS;

  /** Whether a long value ends with an ellipsis. A value that pops must not be cut off. */
  readonly truncate?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="tw:flex tw:min-w-0 tw:flex-col tw:gap-0.5">
      <span className={STAT_LABEL_CLASS}>{label}</span>
      <span
        className={`tw:block ${truncate ? "tw:truncate" : ""} ${STAT_VALUE_CLASS[size]}`}
      >
        {children}
      </span>
    </div>
  );
}

/** An icon that explains the stat beside it in a tooltip, like those on the lobby screens. */
export function HelpIcon({
  icon = "fa-circle-question",
  label,
  tooltip,
}: {
  /** The Font Awesome icon: a question mark for help, or an "i" for information. */
  readonly icon?: string;
  readonly label: string;
  readonly tooltip: string;
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      className="tw:ml-1.5 tw:cursor-help tw:border-0 tw:bg-transparent tw:p-0 tw:text-game-muted tw:hover:text-game-text"
      ref={tooltipRefHtml(tooltip, { instant: true })}
      type="button"
    >
      <i aria-hidden="true" className={`fas ${icon}`} />
    </button>
  );
}

export function OutOf({
  value,
  max,
  maxStyle,
  fades = false,
  fadesIn = true,
  reserve = false,
}: {
  readonly value: React.ReactNode;
  readonly max: number | string;
  readonly maxStyle?: React.CSSProperties;

  /**
   * Whether the maximum fades in when it appears and out when it goes, such as the last turn when a
   * replay starts and ends.
   */
  readonly fades?: boolean;

  /** Whether the maximum fades in, which it does only when it appears while the screen shows. */
  readonly fadesIn?: boolean;

  /**
   * Whether this is an invisible copy that holds the space of the value. The animations and the
   * arrows do not find its maximum.
   */
  readonly reserve?: boolean;
}): React.JSX.Element {
  const maxRef = useRef<HTMLSpanElement>(null);
  useFade(maxRef, {
    reducedMotion: !fades,
    fadesIn,
  });
  return (
    <>
      {value}{" "}
      {/* The maximum score pops when it drops (see "scoreMotion.ts"). A transform needs a box. */}
      <span
        className="tw:inline-block tw:font-medium tw:text-game-muted"
        data-out-of-max={reserve ? undefined : ""}
        ref={maxRef}
      >
        / <span style={maxStyle}>{max}</span>
      </span>
    </>
  );
}

/**
 * A value that opens a prompt when clicked. It looks like the other values, and a dotted line under
 * it on hover shows that it does something. The line goes under a child with `VALUE_LINE_CLASS`.
 */
export const VALUE_BUTTON_CLASS =
  "tw:group tw:cursor-pointer tw:rounded-sm tw:border-0 tw:bg-transparent tw:p-0 tw:text-left tw:text-inherit tw:[font:inherit] tw:outline-none";

/**
 * The dotted line under the text of a value button. It is a border, not an underline, so it runs on
 * under the parts of a value such as " / 66", which are boxes of their own that an underline skips.
 * It goes on an inline element, where a border takes no space, so the bar does not move.
 */
export const VALUE_LINE_CLASS =
  "tw:border-b-2 tw:border-dotted tw:border-transparent tw:group-hover:border-current tw:group-focus-visible:border-current";

/** The color of a number that a setting or the player's own modifier marks, and its weight. */
export function markedStyle(
  color: string,
  marked: boolean,
  colorblindMode: boolean,
): React.CSSProperties | undefined {
  return marked
    ? {
        color,
        fontWeight: colorblindMode ? "bold" : undefined,
      }
    : undefined;
}

/**
 * The turn and the score hold the space of a two-digit number from the start. With digits of equal
 * width, every two-digit number takes the same space. (A turn of 100 or more is rare.)
 */
const FIRST_TWO_DIGIT_NUMBER = 10;

const TRIM_TO_CAPS_CLASS = "tw:[text-box:trim-both_cap_alphabetic]";

/** The text of a label before its value, beside the deck. */
const TABLE_STAT_LABEL_CLASS = `tw:text-[15px] tw:text-game-muted ${TRIM_TO_CAPS_CLASS}`;

/**
 * The game's progress: the turn and the score. In the bar of the phone layout, each label is above
 * its value. Otherwise, they are on the table, beside the deck, which shows how much of the game is
 * left. There, they are two rows, each with a label before its value.
 */
export function GameProgress({
  turn,
  turnTooltip,
  onTurnClick,
  lastTurn,
  score,
  maxScore,
  scoreLabel,
  lowScorePhase,
  numSuits,
  rows = false,
}: GameProgressValues & {
  /** Whether the turn and the score are two rows beside the deck, instead of in the bar. */
  readonly rows?: boolean;
}): React.JSX.Element {
  const colorblindMode = useColorblindMode();
  const reducedMotion = useReducedMotion();
  const reservedTurn = Math.max(lastTurn ?? turn, FIRST_TWO_DIGIT_NUMBER);
  const lastTurnAppeared = useAppeared(lastTurn !== undefined);
  const reservedScore = Math.max(score, FIRST_TWO_DIGIT_NUMBER);

  const turnHelp = turnTooltip !== undefined && (
    <HelpIcon
      icon="fa-circle-info"
      label="About the turns: how many turns and rounds are left at most."
      tooltip={turnTooltip}
    />
  );
  const scoreHelp = lowScorePhase && (
    <HelpIcon
      {...getHelpIconProps("the score's color", getLowScorePhaseHelp(numSuits))}
    />
  );

  // An invisible "10 / 10" holds the space (or the real turn, if it is wider). Then the bar does
  // not move when a replay adds " / 21" to the turn, or when the turn reaches 10.
  const turnValue = (
    <button
      aria-label={`Turn ${turn}. Go to another turn.`}
      className={`${VALUE_BUTTON_CLASS} tw:inline-grid tw:tabular-nums`}
      onClick={onTurnClick}
      type="button"
    >
      <span
        aria-hidden="true"
        className="tw:invisible tw:col-start-1 tw:row-start-1"
      >
        <OutOf max={reservedTurn} reserve value={reservedTurn} />
      </span>
      <span className="tw:col-start-1 tw:row-start-1" data-turn>
        <span className={VALUE_LINE_CLASS}>
          {lastTurn === undefined ? (
            turn
          ) : (
            <OutOf
              fades={!reducedMotion}
              fadesIn={lastTurnAppeared}
              max={lastTurn}
              value={turn}
            />
          )}
        </span>
      </span>
    </button>
  );

  // Beside the deck, there is no help icon. In the low-score phase, the score itself shows the
  // phase's help when the mouse rests on it. Unlike a help icon's, the tooltip waits, so that it
  // does not open each time the mouse passes over the score. It points at the score, not at its
  // maximum.
  const shownScore =
    rows && lowScorePhase ? (
      <span
        className="tw:cursor-help"
        ref={tooltipRefHtml(getHelpTooltip(getLowScorePhaseHelp(numSuits)))}
      >
        {score}
      </span>
    ) : (
      score
    );

  // The score glows red when the last strike ends the game (see "playMotion.ts"). Like the turn, an
  // invisible "10 / 25" holds the space, so that nothing moves when the score reaches 10.
  const scoreValue = (
    <span
      className="tw:inline-block tw:whitespace-nowrap"
      data-score
      style={markedStyle(LOW_SCORE_PHASE_COLOR, lowScorePhase, colorblindMode)}
    >
      <span className="tw:inline-grid tw:tabular-nums">
        <span
          aria-hidden="true"
          className="tw:invisible tw:col-start-1 tw:row-start-1"
        >
          {maxScore === undefined ? (
            reservedScore
          ) : (
            <OutOf max={maxScore} reserve value={reservedScore} />
          )}
        </span>
        <span className="tw:col-start-1 tw:row-start-1">
          {maxScore === undefined ? (
            shownScore
          ) : (
            <OutOf max={maxScore} value={shownScore} />
          )}
        </span>
      </span>
    </span>
  );

  if (rows) {
    // The labels are one column and the values another, so that the values line up. The help icons
    // of the bar are left out here (see `shownScore`). Each label is centered on its value. The
    // text of each cell is trimmed to the height of its capital letters and digits, so that the
    // letters are centered, not the space that the font leaves above and below them, which is not
    // the same.
    return (
      <div
        className="tw:grid tw:shrink-0 tw:grid-cols-[auto_auto] tw:items-center tw:gap-x-2.5"
        style={{
          gridAutoRows: STAT_VALUE_HEIGHT,
          rowGap: TABLE_PROGRESS_GAP,
        }}
      >
        <span className={TABLE_STAT_LABEL_CLASS}>Turn:</span>
        <span
          className={`tw:whitespace-nowrap ${STAT_VALUE_CLASS.normal} ${TRIM_TO_CAPS_CLASS}`}
        >
          {turnValue}
        </span>
        <span className={TABLE_STAT_LABEL_CLASS}>{scoreLabel}:</span>
        <span
          className={`tw:whitespace-nowrap ${STAT_VALUE_CLASS.large} ${TRIM_TO_CAPS_CLASS}`}
        >
          {scoreValue}
        </span>
      </div>
    );
  }

  return (
    <div className={STAT_ROW_CLASS}>
      <Stat
        label={
          <>
            Turn
            {turnHelp}
          </>
        }
      >
        {turnValue}
      </Stat>
      <Stat
        label={
          <>
            {scoreLabel}
            {scoreHelp}
          </>
        }
        size="large"
        truncate={false}
      >
        {scoreValue}
      </Stat>
    </div>
  );
}
