// The clue tokens and the strikes on the table.

import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getColorTransition,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import {
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
} from "@hanabi-live/client-core/Tooltip.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { MAX_CLUES, MAX_STRIKES } from "@hanabi-live/game";
import { eRange } from "complete-common";
import { useEffect, useRef } from "react";
import { ClueTokenIcon } from "./ClueTokenIcon.tsx";
import { pulseWarning } from "./motion.ts";
import { WELL_CLASS } from "./surfaces.ts";
import { getNoDiscardText } from "./tableView.ts";

/**
 * A box on the table: the box of the clue tokens and the strikes, and in the wide layout, the box
 * of the turn and the score. Beside the deck in the wide layout, the clue count is above the
 * strikes, so that the box is no taller than the deck. In the phone layout, they are side by side.
 */
export const TABLE_BOX_CLASS = `tw:relative tw:box-border tw:flex tw:flex-col tw:items-center tw:justify-center tw:rounded-game-panel ${WELL_CLASS}`;

/**
 * The sizes of the tokens, in pixels. The clue count is the number that players check most, so it
 * is the largest number on the table. In the phone layout, the tokens sit in the row of the play
 * stacks and the deck, so that they show at the top of the screen, and they are smaller.
 */
const TOKEN_SIZES = {
  WIDE: {
    padding: 8,
    count: 48,
    iconClass: "tw:size-[34px]",
    strike: 28,
    strikeMarkClass: "tw:size-[21px]",
    strikeMark: 17,
  },
  PHONE: {
    padding: 4,
    count: 26,
    iconClass: "tw:size-[18px]",
    strike: 14,
    strikeMarkClass: "tw:size-[11px]",
    strikeMark: 10,
  },
} as const;

/** The gap between the strike boxes, in pixels. */
const STRIKE_GAP = 4;

/** The width of the tokens in the row of the play stacks in the phone layout. */
export const PHONE_TOKENS_WIDTH =
  2 * TOKEN_SIZES.PHONE.padding
  + MAX_STRIKES * TOKEN_SIZES.PHONE.strike
  + (MAX_STRIKES - 1) * STRIKE_GAP;

/** The padding of the tokens' box in the wide layout, in pixels. */
export const TABLE_TOKENS_PADDING = TOKEN_SIZES.WIDE.padding;

/**
 * The height of the tokens' box in the wide layout, without the turn and the score. It is the sum
 * of the box's classes, which are in pixels, not "rem", so that this sum stays right: 8 pixels of
 * padding above and below, the clue count (48 pixels), a gap of 8 pixels, and the strike boxes (28
 * pixels).
 */
export const TABLE_TOKENS_HEIGHT =
  3 * TABLE_TOKENS_PADDING + TOKEN_SIZES.WIDE.count + TOKEN_SIZES.WIDE.strike;

/** The states of the clue count that change what the team can do, or warn before they do. */
type ClueLimit = "max" | "one" | "none";

function getClueLimit(
  atMaxClues: boolean,
  outOfClues: boolean,
  oneClueLeft: boolean,
): ClueLimit | undefined {
  if (atMaxClues) {
    return "max";
  }
  if (outOfClues) {
    return "none";
  }
  if (oneClueLeft) {
    return "one";
  }
  return undefined;
}

/**
 * The badge behind the clue count. It is filled only at a limit, so that a limit shows as a solid
 * shape and not only as a color of the number: the color of clues at the maximum, yellow with one
 * clue left, and red with none.
 */
const CLUE_BADGE_CLASSES = {
  max: {
    background: "tw:bg-clue",
    text: "tw:text-card-ink",
  },
  one: {
    background: "tw:bg-game-caution",
    text: "tw:text-card-ink",
  },
  none: {
    background: "tw:bg-critical",
    text: "tw:text-white",
  },
} as const satisfies Record<
  ClueLimit,
  { readonly background: string; readonly text: string }
>;

/** The limits of the clue count, each with a color of the badge (see `CLUE_BADGE_CLASSES`). */
const CLUE_LIMITS = [
  "max",
  "one",
  "none",
] as const satisfies readonly ClueLimit[];

/**
 * The tooltip of the clue tokens, in HTML. It gives the count out of the maximum. Under it, a
 * second line explains the color of the count. The count is in the tokens that the players see, not
 * in the half tokens of "Clue Starved" variants, so its maximum is the same in every variant.
 */
function getClueTokensTooltipHtml(
  clues: number,
  atMaxClues: boolean,
  outOfClues: boolean,
  oneClueLeft: boolean,
  // When the game is over, it is no one's turn.
  turnPlayerName = "no one",
): string {
  const lines = [`Clue tokens: <strong>${clues}</strong> / ${MAX_CLUES}`];
  if (outOfClues) {
    lines.push("No one can give a clue.");
  } else if (oneClueLeft) {
    lines.push("The team has one clue left.");
  } else if (atMaxClues) {
    lines.push(getNoDiscardText(turnPlayerName));
  }
  return lines.join("<br>");
}

/** The sign for half a clue token. */
const HALF_SIGN = "\u{BD}";

/**
 * The size of the half of a clue count, such as "7 1/2", as a part of the size of the whole number.
 */
const HALF_CLUE_SCALE = 0.6;

/**
 * A clue count, such as "5" or "7 1/2". In "Clue Starved" variants, a discard gives half a clue
 * token. The half is a small half sign, so that the count stays about as narrow as one digit.
 */
function ClueCount({ clues }: { readonly clues: number }): React.JSX.Element {
  const whole = Math.trunc(clues);
  const hasHalf = clues !== whole;
  return (
    <>
      {/* Half a clue shows as a half sign alone, not after a 0. */}
      {hasHalf && whole === 0 ? "" : whole}
      {hasHalf && (
        <span style={{ fontSize: `${HALF_CLUE_SCALE}em` }}>{HALF_SIGN}</span>
      )}
    </>
  );
}

/**
 * The X drawn inside a box for each strike. A shape, not only a color, so that players who cannot
 * tell red from other colors still see the strikes.
 */
function StrikeMark({
  sizeClass,
  upcoming = false,
}: {
  readonly sizeClass: string;

  /** A strike that happens later in the game, which shows faded. */
  readonly upcoming?: boolean;
}): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      className={`${sizeClass} ${upcoming ? "tw:text-game-muted tw:opacity-35" : "tw:text-critical"}`}
      viewBox="0 0 24 24"
    >
      <path
        d="M6 6 18 18M18 6 6 18"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth={3.4}
      />
    </svg>
  );
}

/**
 * The clue tokens and the strikes, beside the deck. They are real tokens in the physical game, so
 * they sit on the table instead of with the numbers along the bottom.
 */
export function TableTokens({
  clues,
  clueStarved,
  atMaxClues,
  outOfClues,
  oneClueLeft,
  strikes,
  strikesHidden,
  strikeSegments,
  onShowStrike,
  phoneLayout,
  placementClass,
  turnPlayerName,
}: {
  readonly clues: number;

  /**
   * Whether the variant is "Clue Starved", whose clue count can have a half. The count then keeps
   * the width of the widest count, so that the layout does not move when a half comes and goes.
   */
  readonly clueStarved: boolean;

  /** Whether the team has every clue token, so that no one can discard. */
  readonly atMaxClues: boolean;

  /** Whether the team has too few clue tokens to give a clue. */
  readonly outOfClues: boolean;

  /** Whether the team has the clue tokens for exactly one clue. */
  readonly oneClueLeft: boolean;

  /** Whether the "Reduced motion" setting is on, which leaves out the pulse of the clue count. */
  readonly strikes: number;

  /**
   * Whether the viewer cannot see the strikes, as in "Throw It in a Hole" variants. Each box then
   * shows a question mark.
   */
  readonly strikesHidden: boolean;

  /**
   * For each strike box, the segment of the strike that it stands for, or `undefined` when it does
   * not stand for one that the viewer may see. Clicking a box with a strike shows its turn.
   */
  readonly strikeSegments: ReadonlyArray<number | undefined>;
  readonly onShowStrike: (segment: number) => void;

  /** Whether the tokens are in the row of the play stacks, in the phone layout. */
  readonly phoneLayout: boolean;

  /** Where the box sits in its column or row. */
  readonly placementClass: string;

  /** The name of the player whose turn it is, or undefined when the game is over. */
  readonly turnPlayerName: string | undefined;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const sizes = phoneLayout ? TOKEN_SIZES.PHONE : TOKEN_SIZES.WIDE;
  const limit = getClueLimit(atMaxClues, outOfClues, oneClueLeft);

  // The badge pulses as a warning when the count reaches a limit, as the deck does at its last
  // card. It does not move when the screen opens.
  const badgeRef = useRef<HTMLSpanElement>(null);
  const shownLimit = useRef(limit);
  useEffect(() => {
    if (limit === shownLimit.current) {
      return;
    }
    shownLimit.current = limit;
    if (limit === undefined || reducedMotion) {
      return;
    }
    pulseWarning(badgeRef.current);
  }, [limit, reducedMotion]);

  const tokens = (
    <>
      <section
        aria-label="Clue tokens"
        className="tw:flex tw:items-center tw:gap-1"
        ref={tooltipRefHtml(
          getClueTokensTooltipHtml(
            clues,
            atMaxClues,
            outOfClues,
            oneClueLeft,
            turnPlayerName,
          ),
          // The arrow points at the count, even when the pointer is over the icon.
          { target: "[data-clue-badge]" },
        )}
        style={{ height: sizes.count }}
      >
        {/* One large number: the count that players check most. It stands out only at the
            limits, where the rules change what the team can do, and with one clue left, as a
            warning before the limit (see "CLUE_BADGE_CLASSES"). */}
        <ClueTokenIcon className={sizes.iconClass} empty={limit === "none"} />
        <span
          className={`tw:flex tw:items-center tw:justify-center tw:rounded-game-control tw:px-1 ${FADE_LAYER_PARENT_CLASS} ${limit === undefined ? "tw:text-game-text" : CLUE_BADGE_CLASSES[limit].text}`}
          data-clue-badge
          ref={badgeRef}
          style={{
            height: sizes.count,
            minWidth: sizes.count,
            transition: reducedMotion
              ? undefined
              : getColorTransition(limit !== undefined),
          }}
        >
          {/* Each limit's color is a layer that fades in and out (see `FadeLayer`). */}
          {CLUE_LIMITS.map((layer) => (
            <FadeLayer
              className={CLUE_BADGE_CLASSES[layer].background}
              key={layer}
              reducedMotion={reducedMotion}
              shown={limit === layer}
            />
          ))}
          <span
            className="tw:grid tw:justify-items-center tw:leading-none tw:font-extrabold tw:tabular-nums"
            // A spark flies to the count when a completed stack gives a clue back (see
            // "scoreMotion.ts").
            data-clue-count
            style={{ fontSize: sizes.count }}
          >
            {/* The widest count, which is invisible, keeps the width. With tabular digits, each
                count with a half is as wide as this one. */}
            {clueStarved && (
              <span
                aria-hidden="true"
                className="tw:invisible tw:col-start-1 tw:row-start-1"
              >
                <ClueCount clues={MAX_CLUES - 0.5} />
              </span>
            )}
            <span className="tw:col-start-1 tw:row-start-1">
              <ClueCount clues={clues} />
            </span>
          </span>
        </span>
      </section>
      <section aria-label="Strikes">
        <div
          aria-label={
            strikesHidden
              ? "The strikes are hidden."
              : `${strikes} of ${MAX_STRIKES} strikes`
          }
          className="tw:group tw:relative tw:isolate tw:flex tw:items-center"
          ref={tooltipRefHtml(
            strikesHidden
              ? "Strikes<br>In this variant, the players cannot see them."
              : `Strikes: <strong>${strikes}</strong> / ${MAX_STRIKES}<br>The game ends at ${MAX_STRIKES} strikes.`,
          )}
          role="group"
          style={{
            height: sizes.strike,
            gap: STRIKE_GAP,
          }}
        >
          {/* The row has one tooltip. While it is open, a frame around the whole row shows what
              it explains. A box with a strike to show has its own tooltip, which shows instead. The
              frame fades in and out with the tooltip. */}
          <span
            aria-hidden="true"
            className={`tw:pointer-events-none tw:absolute tw:-inset-[4px] tw:-z-1 tw:rounded-game-control tw:bg-game-text/8 tw:opacity-0 tw:outline-2 tw:outline-game-line tw:outline-solid tw:group-data-tooltip-open:opacity-100 ${
              reducedMotion
                ? ""
                : "tw:transition-opacity tw:duration-(--close) tw:ease-in tw:group-data-tooltip-open:duration-(--open) tw:group-data-tooltip-open:ease-out"
            }`}
            style={
              {
                "--open": `${OPEN_DURATION_IN_MILLISECONDS}ms`,
                "--close": `${CLOSE_DURATION_IN_MILLISECONDS}ms`,
              } as React.CSSProperties
            }
          />
          {[...eRange(MAX_STRIKES)].map((i) => {
            const segment = strikeSegments[i];
            const struck = !strikesHidden && i < strikes;
            // In a replay, a strike that happens later in the game shows faded, as on the classic
            // screen. Clicking it goes to its turn.
            const upcoming = !struck && segment !== undefined;
            const className = `tw:box-border tw:flex tw:items-center tw:justify-center tw:rounded-game-control ${phoneLayout ? "tw:border" : "tw:border-2"} tw:border-solid tw:p-0 ${
              struck
                ? "tw:border-critical tw:bg-critical/15"
                : "tw:border-game-line tw:bg-transparent"
            } tw:data-strike-pending:border-game-line tw:data-strike-pending:bg-transparent`;
            let mark: React.ReactNode;
            if (strikesHidden) {
              mark = (
                <span
                  className="tw:leading-none tw:font-bold tw:text-game-muted"
                  style={{ fontSize: sizes.strikeMark }}
                >
                  ?
                </span>
              );
            } else if (struck) {
              mark = <StrikeMark sizeClass={sizes.strikeMarkClass} />;
            } else if (upcoming) {
              mark = <StrikeMark sizeClass={sizes.strikeMarkClass} upcoming />;
            }
            return segment === undefined ? (
              <span
                className={className}
                data-strike-box={i}
                key={i}
                style={{
                  width: sizes.strike,
                  height: sizes.strike,
                }}
              >
                {mark}
              </span>
            ) : (
              <button
                aria-label={`Show the turn of strike ${i + 1}`}
                className={`${className} tw:cursor-pointer tw:hover:brightness-125`}
                data-strike-box={i}
                key={i}
                onClick={() => {
                  onShowStrike(segment);
                }}
                ref={tooltipRefHtml(
                  // A turn is one more than its segment, as in the clue log.
                  upcoming
                    ? `A strike happens later in the game, on turn <strong>${segment + 1}</strong>. Click to go to it.`
                    : `This strike happened on turn <strong>${segment + 1}</strong>. Click to go to it.`,
                )}
                style={{
                  width: sizes.strike,
                  height: sizes.strike,
                }}
                type="button"
              >
                {mark}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );

  return (
    <div
      className={`tw:shrink-0 ${placementClass} ${TABLE_BOX_CLASS}`}
      style={{
        padding: sizes.padding,
        gap: sizes.padding,
        width: phoneLayout ? PHONE_TOKENS_WIDTH : undefined,
      }}
    >
      {tokens}
    </div>
  );
}
