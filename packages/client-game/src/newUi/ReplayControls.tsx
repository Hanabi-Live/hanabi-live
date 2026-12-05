// The controls in the bar along the bottom while the screen shows a replay: the in-game replay, a
// finished game, or a hypothetical. They call the same functions as the classic screen's replay
// controls.

// They are in the middle of the bar, between the numbers about the game and its buttons, so that
// the hands keep most of the height of the screen. The bar takes the colors of the screen's mode
// (see "screenMode.ts"). The buttons and the timeline are large, because a player clicks them many
// times in a row.

import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getButtonTextColorStyle,
  getOpacityTransition,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import { clamp } from "complete-common";
import { useRef } from "react";
import {
  canToggleDrawnCards,
  controlsHypothetical,
  getDrawnCardsLockTurn,
  movesInHypothetical,
  showsNewestHypotheticalMove,
} from "../controlsHypothetical.ts";
import * as hypothetical from "../hypothetical.ts";
import {
  getHypotheticalStartSegment,
  getHypotheticalStartTurn,
  getLastHypotheticalPosition,
} from "../hypotheticalTimeline.ts";
import * as replay from "../replay.ts";
import type { State } from "../types/State.ts";
import { ChainIcon } from "./ChainIcon.tsx";
import { LeaderMenu } from "./LeaderMenu.tsx";
import { SLIDE, useAppeared, useFade } from "./motion.ts";
import {
  HOVER_CLASS,
  HOVER_MILLISECONDS,
  RAISED_BUTTON_CLASS,
} from "./surfaces.ts";

const ICON_BUTTON_CLASS = `tw:flex tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-game-control tw:border-0 tw:bg-button-translucent tw:hover:bg-button-translucent-hover tw:disabled:cursor-default tw:disabled:opacity-40 tw:disabled:hover:bg-button-translucent ${RAISED_BUTTON_CLASS}`;

/** The height of a step to the next or the previous turn, which is the height of the controls. */
const STEP_HEIGHT_CLASS =
  "tw:h-11 tw:text-[20px] tw:group-data-panel/strip:text-[16px]";

/**
 * The sizes of an icon button. Spacing is in "em", so a larger font also makes a larger button. A
 * step to the next or the previous turn is the largest, because a player clicks it many times in a
 * row. The other buttons are as tall as a text button, such as the leader's menu. A normal button's
 * icon is larger than the button's own font. A jump to the first or the last turn is quieter, so
 * that it is not mistaken for a step.
 */
const ICON_BUTTON_SIZE_CLASS = {
  normal: "tw:size-11 tw:text-[15px] tw:text-game-text tw:*:text-[17px]",
  step: `tw:w-11 ${STEP_HEIGHT_CLASS} tw:text-game-text`,
  jump: "tw:size-11 tw:text-[15px] tw:text-game-muted tw:hover:text-game-text",
} as const;

/**
 * The group that holds the controls of a mode. Every mode has the same parts: the leader's controls
 * on the left, its main controls in the middle, and its other buttons on the right. Each part is as
 * tall as a step. The timeline has a smallest width, so that the bar knows the room that the
 * controls need (see "StatusStrip.tsx"). On a narrow window, the middle has a row of its own, under
 * the others, when there are leader's controls and no room for it beside them. The panel has a
 * fixed width, so there the group can be narrower than its content. Then a long leader's name makes
 * the leader's menu smaller, and it does not push the buttons out of the panel.
 */
function Controls({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className="tw:group/controls tw:flex tw:grow tw:flex-nowrap tw:group-data-panel/strip:min-w-0 tw:items-center tw:gap-x-4 tw:gap-y-2 tw:phone:flex-wrap tw:narrow-410:gap-x-3 tw:group-data-panel/strip:gap-x-1.5"
      role="status"
    >
      {children}
      {/* In the panel, the leader's controls share their row with the buttons on the right, and the
          rest of the controls start a new row. */}
      <span
        aria-hidden="true"
        className="tw:hidden tw:h-0 tw:basis-full tw:group-data-panel/strip:order-[-1] tw:group-data-panel/strip:group-has-[[data-leader-controls]:not(:empty)]/controls:block"
      />
    </div>
  );
}

/**
 * The middle of the controls. In the phone layout, it shares the row of the leader's controls and
 * the buttons on the right when the window has room for all of them, so that the bar does not take
 * a row for a few buttons. On a narrower window, it has the last row of the controls to itself (see
 * `TURNS_MIDDLE_CLASS` and `OWN_HYPOTHETICAL_ROW_CLASS`). Without leader's controls, the middle
 * always shares its row with the right of the controls, so that the buttons on the right do not
 * take a row of their own. It starts from no width there, so that the timeline gets shorter before
 * the buttons wrap. On the narrowest screens, the gaps get smaller too, so that the buttons on the
 * right still fit. In the panel of the wide layout (see "StatusStrip.tsx"), the middle's parts wrap
 * with the rest of the controls, so that the buttons on the right share their row (see
 * `AFTER_TIMELINE_CLASS`).
 */
const MIDDLE_CLASS = `tw:flex tw:grow tw:items-center tw:gap-2 tw:narrow-410:gap-1.5 tw:phone:basis-0 ${STEP_HEIGHT_CLASS} tw:group-data-panel/strip:contents`;

/**
 * The middle of the controls that only move through the turns. On a narrow window, it has the last
 * row of the controls to itself when there are leader's controls (see `MIDDLE_CLASS`).
 */
const TURNS_MIDDLE_CLASS = `${MIDDLE_CLASS} tw:phone:narrow-640:group-has-[[data-leader-controls]:not(:empty)]/controls:order-last tw:phone:narrow-640:group-has-[[data-leader-controls]:not(:empty)]/controls:basis-full`;

/**
 * The middle of the controls of a hypothetical that we control, and the button that undoes a move.
 * They are parts of the controls on their own, so that the button wraps onto the row of the buttons
 * on the right when a phone has no room for it beside the timeline. With leader's controls, the two
 * parts need more room than the middle of the turns, so they get the last row of the controls
 * together on wider windows.
 */
const OWN_HYPOTHETICAL_ROW_CLASS =
  "tw:contents tw:phone:narrow-840:group-has-[[data-leader-controls]:not(:empty)]/controls:order-last tw:phone:narrow-840:group-has-[[data-leader-controls]:not(:empty)]/controls:flex tw:phone:narrow-840:group-has-[[data-leader-controls]:not(:empty)]/controls:basis-full tw:phone:narrow-840:group-has-[[data-leader-controls]:not(:empty)]/controls:items-center tw:phone:narrow-840:group-has-[[data-leader-controls]:not(:empty)]/controls:gap-x-4 tw:phone:narrow-410:group-has-[[data-leader-controls]:not(:empty)]/controls:gap-x-3";

/**
 * The steps forward. In the panel (see "StatusStrip.tsx"), they come after the timeline, so that it
 * is between the steps back and the steps forward, as on a media player. A narrow panel has no room
 * for the timeline there, so it has the next row, with the buttons on the right.
 */
const AFTER_TIMELINE_CLASS = "tw:group-data-panel/strip:order-1";

/**
 * The right of the controls. On a narrow window and in the panel, it shares the first row with the
 * leader's controls, if there are any.
 */
const RIGHT_CLASS =
  "tw:ml-auto tw:flex tw:items-center tw:gap-2 tw:empty:hidden tw:group-data-panel/strip:order-2 tw:group-data-panel/strip:group-has-[[data-leader-controls]:not(:empty)]/controls:order-[-2]";

/**
 * A step or a jump through the turns. In a narrow panel, the four of them share their row, and they
 * fill it, so that they are larger targets.
 */
const STEP_BUTTON_CLASS = "tw:group-data-panel/strip:@max-[22rem]/panel:flex-1";

/**
 * How far the knob's center stays from each end of the timeline. It is half the knob, with its
 * ring, when the pointer is over it, so that the knob stays inside the timeline.
 */
const KNOB_INSET_PX = 16;

/** The shared replay leader and the turn that they show (see `Timeline`). */
interface TimelineLeader {
  readonly name: string;
  readonly amLeader: boolean;
  readonly segment: number;

  /** The number of the turn that the leader shows, as players count it, if it is known. */
  readonly turn: number | undefined;
}

/**
 * The place of the timeline of the turns. In a narrow panel, it is on the row after the steps,
 * where it fills the room that the button on its right leaves. That button is on this row only when
 * there are no leader's controls (see `Controls`).
 */
const TURNS_TIMELINE_CLASS =
  "tw:group-data-panel/strip:min-w-[96px] tw:group-data-panel/strip:@max-[22rem]/panel:order-1 tw:group-data-panel/strip:@max-[22rem]/panel:min-w-[calc(100%-2.75rem-0.375rem)]";

/**
 * The place of the timeline of a hypothetical that we control, which has more buttons beside it. In
 * the panel, it fills the row of the four steps, so that the buttons of the moves wrap onto the
 * next row. In the bar along the bottom, it is hidden when its slot has no room for it (see
 * `OWN_HYPOTHETICAL_TIMELINE_SLOT_CLASS`). On a phone with leader's controls, its row also has the
 * buttons of the moves, which leave it no room, so it is hidden.
 */
const OWN_HYPOTHETICAL_TIMELINE_CLASS =
  "tw:group-data-panel/strip:min-w-[calc(100%-11rem-1.5rem)] tw:@max-[6rem]/timeline:hidden tw:phone:narrow-530:group-has-[[data-leader-controls]:not(:empty)]/controls:hidden";

/**
 * The room for the timeline of a hypothetical that we control, in the bar along the bottom. The bar
 * must keep one row (see `BAR_ONE_ROW_WIDTH` in "GameScreen.tsx"), and these controls are the
 * widest. So the slot has no smallest width, and the timeline is hidden when the slot is narrower
 * than the smallest timeline. In the phone layout and in the panel, the controls wrap, so the slot
 * is not a box there.
 */
const OWN_HYPOTHETICAL_TIMELINE_SLOT_CLASS =
  "tw:@container/timeline tw:min-w-0 tw:flex-1 tw:phone:contents tw:group-data-panel/strip:contents";

/**
 * A line from the first turn to the last, with a knob on the turn on screen. Clicking it, dragging
 * along it, or turning the mouse wheel over it shows another turn. On a phone, it gets shorter, so
 * that its row fits beside the four buttons that step through the turns. In a wide panel, it fits
 * between the steps back and the steps forward, and the buttons after them wrap. In a hypothetical,
 * the line is the hypothetical's timeline (see "hypotheticalTimeline.ts"), and the turns are the
 * places on it.
 */
function Timeline({
  segment,
  lastSegment,
  hypotheticalStart,
  leader,
  slide,
  className = TURNS_TIMELINE_CLASS,
  onShow,
}: {
  readonly segment: number;
  readonly lastSegment: number;

  /**
   * The place where the hypothetical starts, and the number of its turn, in a hypothetical. A mark
   * shows it.
   */
  readonly hypotheticalStart?: {
    readonly segment: number;
    readonly turn: number;
  };

  /**
   * The shared replay leader and the turn that they show, while we look at other turns on our own.
   * A mark shows that turn, as the classic screen's white shuttle does, and clicking it follows the
   * leader again.
   */
  readonly leader: TimelineLeader | undefined;

  /** Whether the knob slides to a new turn instead of moving at once, for a leader's moves. */
  readonly slide: boolean;

  /** Classes for the timeline's place among the controls. */
  readonly className?: string;

  /** Shows a turn, or a place on the timeline of a hypothetical. */
  readonly onShow: (segment: number) => void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const knobLeft = timelineLeft(segment, lastSegment);
  const leaderAppeared = useAppeared(leader !== undefined);

  function showTurnAt(clientX: number) {
    const track = ref.current;
    if (track === null) {
      return;
    }

    const box = track.getBoundingClientRect();
    const travel = box.width - 2 * KNOB_INSET_PX;
    const at =
      travel <= 0
        ? 1
        : clamp((clientX - box.left - KNOB_INSET_PX) / travel, 0, 1);
    const target = Math.round(at * lastSegment);

    // As on the classic screen, the timeline only moves the knob. Asking for the last turn while it
    // is on screen would exit the in-game replay.
    if (target !== segment) {
      onShow(target);
    }
  }

  return (
    <div
      aria-label="Turn"
      aria-valuemax={lastSegment + 1}
      aria-valuemin={1}
      aria-valuenow={segment + 1}
      className={`tw:group tw:relative tw:min-w-24 tw:flex-1 tw:narrow-530:min-w-20 tw:narrow-410:min-w-12 tw:cursor-pointer tw:touch-none ${STEP_HEIGHT_CLASS} ${className}`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        showTurnAt(event.clientX);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          showTurnAt(event.clientX);
        }
      }}
      // As on the classic screen, the mouse wheel steps through the turns: down is forward.
      onWheel={(event) => {
        if (event.deltaY > 0) {
          replay.forward();
        } else if (event.deltaY < 0) {
          replay.back();
        }
      }}
      ref={ref}
      role="slider"
      tabIndex={-1}
    >
      <span className="tw:absolute tw:inset-x-0 tw:top-1/2 tw:h-2.5 tw:-translate-y-1/2 tw:rounded-full tw:bg-white/12" />
      <span
        className="tw:absolute tw:top-1/2 tw:left-0 tw:h-2.5 tw:-translate-y-1/2 tw:rounded-full tw:bg-game-mode"
        style={{
          width: knobLeft,
          transition: slide
            ? `width ${SLIDE.duration}ms ${SLIDE.easing}`
            : undefined,
        }}
      />
      {hypotheticalStart !== undefined && (
        <HypotheticalStripes
          lastSegment={lastSegment}
          segment={hypotheticalStart.segment}
        />
      )}
      {hypotheticalStart !== undefined && (
        <HypotheticalStartMark
          lastSegment={lastSegment}
          segment={hypotheticalStart.segment}
          turn={hypotheticalStart.turn}
        />
      )}
      {leader !== undefined && (
        <LeaderMark
          fadesIn={leaderAppeared}
          lastSegment={lastSegment}
          leader={leader}
        />
      )}
      <span
        className={`tw:absolute tw:top-1/2 tw:size-5 tw:-translate-x-1/2 tw:-translate-y-1/2 tw:rounded-full tw:bg-game-text tw:shadow-[0_0_0_4px_var(--game-screen-mode)] tw:transition-transform ${HOVER_CLASS} tw:group-hover:scale-115`}
        style={{
          left: knobLeft,
          transition: slide
            ? `left ${SLIDE.duration}ms ${SLIDE.easing}, transform ${HOVER_MILLISECONDS}ms ease-out`
            : undefined,
        }}
      />
    </div>
  );
}

/**
 * Stripes over the part of the timeline after the place where the hypothetical starts. The turns on
 * the left are the game's, and the striped turns on the right are the hypothetical's moves. The
 * stripes are over the filled part too, so that they show on both sides of the knob.
 */
function HypotheticalStripes({
  segment,
  lastSegment,
}: {
  readonly segment: number;
  readonly lastSegment: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:absolute tw:top-1/2 tw:right-0 tw:h-2.5 tw:-translate-y-1/2 tw:rounded-r-full tw:bg-[repeating-linear-gradient(135deg,var(--card-ink)_0_3px,transparent_3px_7px)] tw:opacity-45"
      style={{ left: timelineLeft(segment, lastSegment) }}
    />
  );
}

/**
 * The place on the timeline where the hypothetical starts, where the stripes start (see
 * `HypotheticalStripes`). It is a thin line across the timeline, under the knob. It is not a
 * button: a click on it goes to the timeline, which shows that turn. Its box is wider than the
 * line, so that the pointer finds its tooltip.
 */
function HypotheticalStartMark({
  segment,
  lastSegment,
  turn,
}: {
  readonly segment: number;
  readonly lastSegment: number;

  /** The number of the turn on which the hypothetical starts, as the players count turns. */
  readonly turn: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:absolute tw:top-1/2 tw:flex tw:h-5 tw:w-3 tw:-translate-1/2 tw:justify-center"
      data-hypothetical-start
      ref={tooltipRefHtml(
        `The hypothetical starts on turn <strong>${turn}</strong>.`,
      )}
      style={{ left: timelineLeft(segment, lastSegment) }}
    >
      <span className="tw:h-full tw:w-0.5 tw:rounded-full tw:bg-game-text" />
    </span>
  );
}

/**
 * The leader's turn on the timeline. It is a pin with a crown, as on the leader's menu, so that it
 * is not mistaken for the place where a hypothetical starts. The pin stands above the line, and its
 * stem goes down across the line to the leader's turn. It is under our knob, so that our own turn
 * stays in front, but the crown stays above the knob when it is one turn away from ours. It fades
 * in and out as we stop and start following the leader.
 */
function LeaderMark({
  leader,
  lastSegment,
  fadesIn,
}: {
  readonly leader: TimelineLeader;
  readonly lastSegment: number;

  /** Whether the mark fades in, which it does only when it appears while the screen shows. */
  readonly fadesIn: boolean;
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement | null>(null);
  useFade(ref, {
    reducedMotion: useReducedMotion(),
    fadesIn,
  });
  const tooltip = tooltipRefHtml(leaderMarkTooltip(leader));
  return (
    <button
      aria-label={leader.amLeader ? "Everyone's turn" : `${leader.name}'s turn`}
      className="tw:group/leader tw:absolute tw:bottom-[calc(50%-5px)] tw:flex tw:w-6 tw:-translate-x-1/2 tw:cursor-pointer tw:justify-center tw:border-0 tw:bg-transparent tw:p-0"
      onClick={replay.followSharedTurn}
      onPointerDown={(event) => {
        // The timeline would show the turn under the pointer instead.
        event.stopPropagation();
      }}
      ref={(element) => {
        ref.current = element;
        return tooltip(element);
      }}
      style={{ left: timelineLeft(leader.segment, lastSegment) }}
      tabIndex={-1}
      type="button"
    >
      <span
        className={`tw:flex tw:origin-bottom tw:flex-col tw:items-center tw:transition-transform ${HOVER_CLASS} tw:group-hover/leader:scale-115`}
      >
        <span className="tw:flex tw:size-5 tw:items-center tw:justify-center tw:rounded-full tw:border-2 tw:border-solid tw:border-game-text tw:bg-card-ink">
          <i
            aria-hidden="true"
            className="fas fa-crown tw:text-[10px] tw:text-game-mode"
          />
        </span>
        <span className="tw:-mt-px tw:h-[11px] tw:w-0.5 tw:bg-game-text" />
      </span>
    </button>
  );
}

function leaderMarkTooltip(leader: {
  readonly name: string;
  readonly amLeader: boolean;
  readonly turn: number | undefined;
}): string {
  const turn =
    leader.turn === undefined
      ? "this turn"
      : `turn <strong>${leader.turn}</strong>`;
  return leader.amLeader
    ? `Everyone else sees ${turn}. Go back to it, and take everyone along again.`
    : `Follow <strong>${escapeHtml(leader.name)}</strong> again, from ${turn}.`;
}

/** Where a turn is along the timeline, as a CSS length from its left end. */
function timelineLeft(segment: number, lastSegment: number): string {
  // A leader on the classic screen can show a segment after the last one here.
  const fraction = lastSegment === 0 ? 1 : Math.min(segment / lastSegment, 1);
  return `calc(${KNOB_INSET_PX}px + (100% - ${2 * KNOB_INSET_PX}px) * ${fraction})`;
}

function IconButton({
  label,
  icon,
  size = "normal",
  disabled = false,
  tooltip = label,
  iconClassName = "",
  className = "",
  onClick,
}: {
  readonly label: string;
  readonly icon: string;
  readonly size?: keyof typeof ICON_BUTTON_SIZE_CLASS;
  readonly disabled?: boolean;
  /** What the button does, in the site's tooltip, when its label does not say enough. */
  readonly tooltip?: string;
  /** Classes for the icon, such as its color. */
  readonly iconClassName?: string;
  /** Classes for the button's place among the controls. */
  readonly className?: string;
  readonly onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      className={`${ICON_BUTTON_CLASS} ${ICON_BUTTON_SIZE_CLASS[size]} ${className}`}
      disabled={disabled}
      onClick={onClick}
      ref={tooltipRef(tooltip)}
      type="button"
    >
      <i aria-hidden="true" className={`fas ${icon} ${iconClassName}`} />
    </button>
  );
}

/**
 * A check box for a button that stays pressed while its setting is on. The site only bundles the
 * solid icons, so the box is drawn instead of using an icon.
 */
export function Checkbox({
  checked,
}: {
  readonly checked: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  // The checked box is a layer over the empty one, with the check. It fades in and out. Only its
  // opacity animates, never a color.
  return (
    <span
      aria-hidden="true"
      className="tw:relative tw:box-border tw:flex tw:size-4 tw:rounded tw:border-2 tw:border-solid tw:border-game-muted"
    >
      <span
        className="tw:absolute tw:-inset-[2px] tw:flex tw:items-center tw:justify-center tw:rounded tw:bg-game-text tw:text-card-ink"
        style={{
          opacity: checked ? 1 : 0,
          transition: reducedMotion ? undefined : getOpacityTransition(checked),
        }}
      >
        <i className="fas fa-check tw:text-[9px]" />
      </span>
    </span>
  );
}

/** The shape and color of the switch to follow the leader, an icon button. */
const FOLLOW_BUTTON_SHAPE_CLASS = `tw:flex tw:size-11 tw:shrink-0 tw:text-[15px] tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-game-control tw:border-0 tw:bg-button-translucent tw:hover:bg-button-translucent-hover ${FADE_LAYER_PARENT_CLASS} ${RAISED_BUTTON_CLASS}`;

/** The light color of a pressed switch, which fades in over the switch (see `FadeLayer`). */
function PressedLayer({
  pressed,
}: {
  readonly pressed: boolean;
}): React.JSX.Element {
  return (
    <FadeLayer
      className="tw:bg-game-text tw:group-hover/layer:bg-white"
      reducedMotion={useReducedMotion()}
      shown={pressed}
    />
  );
}

/**
 * A spectator's switch to follow the shared replay leader, or to move through the turns on their
 * own. A step through the turns also stops them from following. It is lit while they follow. It is
 * beside the leader's menu in every mode, so that it stays in one place when it is switched on and
 * off, and when the leader starts or ends a hypothetical. The leader has a switch to share their
 * turns in its place. Its chain is linked while they follow, and apart while they do not.
 */
function FollowToggle({
  state,
}: {
  readonly state: State;
}): React.JSX.Element | undefined {
  const reducedMotion = useReducedMotion();
  const { states, shared } = state.replay;
  if (shared === undefined) {
    return undefined;
  }

  if (shared.amLeader) {
    return state.replay.hypothetical === undefined ? (
      <ShareTurnsToggle state={state} />
    ) : undefined;
  }

  const following = shared.useSharedSegments;

  // The states are indexed by segment, and their turn numbers start at 0.
  const turnNum = states[shared.segment]?.turn.turnNum;
  const leader = `<strong>${escapeHtml(shared.leader)}</strong>`;
  let tooltip = `Follow ${leader} again.`;
  if (following && shared.hypothetical !== undefined) {
    tooltip = `You follow ${leader}. Stop following them, and look at the game's turns on your own.`;
  } else if (following) {
    tooltip = `You follow ${leader}. Stop following them, and move through the turns on your own.`;
  } else if (shared.hypothetical !== undefined) {
    tooltip = `Join ${leader}'s hypothetical, and follow them again.`;
  } else if (turnNum !== undefined) {
    tooltip = `Go to turn <strong>${turnNum + 1}</strong> with ${leader}, and follow them again.`;
  }

  return (
    <button
      aria-label={`Follow ${shared.leader}`}
      aria-pressed={following}
      className={`${FOLLOW_BUTTON_SHAPE_CLASS} ${
        following ? "tw:text-card-ink" : "tw:text-game-mode"
      }`}
      onClick={replay.toggleSharedSegments}
      ref={tooltipRefHtml(tooltip)}
      style={getButtonTextColorStyle(following, reducedMotion)}
      type="button"
    >
      <PressedLayer pressed={following} />
      <ChainIcon linked={following} />
    </button>
  );
}

/**
 * The leader's switch to take everyone along through the turns, or to look at turns on their own.
 * It is in the place of a spectator's switch to follow the leader, and it is lit while everyone
 * sees the leader's turns. Up and Down also switch it.
 */
function ShareTurnsToggle({
  state,
}: {
  readonly state: State;
}): React.JSX.Element | undefined {
  const reducedMotion = useReducedMotion();
  const { states, shared } = state.replay;
  if (shared === undefined) {
    return undefined;
  }

  const sharing = shared.useSharedSegments;

  // The states are indexed by segment, and their turn numbers start at 0.
  const sharedTurnNum = states[shared.segment]?.turn.turnNum;
  const ourTurnNum =
    state.replay.segment === undefined
      ? undefined
      : states[state.replay.segment]?.turn.turnNum;
  let tooltip =
    "Everyone sees the turns that you show. Stop this to look at turns on your own.";
  if (!sharing) {
    const others =
      sharedTurnNum === undefined
        ? "You look at turns on your own."
        : `You look at turns on your own, and everyone else stays on turn <strong>${sharedTurnNum + 1}</strong>.`;
    const take =
      ourTurnNum === undefined
        ? "Take everyone to the turn that you show."
        : `Take everyone to turn <strong>${ourTurnNum + 1}</strong>.`;
    tooltip = `${others} ${take}`;
  }

  return (
    <button
      aria-label="Share your turns"
      aria-pressed={sharing}
      className={`${FOLLOW_BUTTON_SHAPE_CLASS} ${
        sharing ? "tw:text-card-ink" : "tw:text-game-mode"
      }`}
      onClick={replay.toggleSharedSegments}
      ref={tooltipRefHtml(tooltip)}
      style={getButtonTextColorStyle(sharing, reducedMotion)}
      type="button"
    >
      <PressedLayer pressed={sharing} />
      <ChainIcon linked={sharing} />
    </button>
  );
}

/**
 * The place on the timeline of the hypothetical that we show, the place of its newest move, and the
 * place where it starts (see "hypotheticalTimeline.ts"). The hypothetical is our own, or else the
 * leader's.
 */
function getTimelinePlaces(state: State): {
  readonly position: number;
  readonly lastPosition: number;
  readonly startPosition: number;
  readonly startTurn: number;
} {
  const { shared, ownHypothetical, ownTimelinePosition } = state.replay;
  if (ownHypothetical !== undefined) {
    const lastPosition = getLastHypotheticalPosition(ownHypothetical);
    return {
      position: ownTimelinePosition ?? lastPosition,
      lastPosition,
      startPosition: getHypotheticalStartSegment(ownHypothetical),
      startTurn: getHypotheticalStartTurn(ownHypothetical),
    };
  }
  if (shared?.hypothetical === undefined) {
    return {
      position: 0,
      lastPosition: 0,
      startPosition: 0,
      startTurn: 1,
    };
  }

  const lastPosition = getLastHypotheticalPosition(shared.hypothetical);
  const position =
    shared.amLeader || shared.useSharedSegments
      ? shared.hypotheticalPosition
      : shared.ownHypotheticalPosition;
  return {
    position: position ?? lastPosition,
    lastPosition,
    startPosition: getHypotheticalStartSegment(shared.hypothetical),
    startTurn: getHypotheticalStartTurn(shared.hypothetical),
  };
}

/**
 * The timeline of the hypothetical that we show, with a mark where the hypothetical starts. While a
 * spectator looks at a place on their own, it also marks the place that the leader shows.
 */
function HypotheticalTimeline({
  state,
  className,
}: {
  readonly state: State;
  readonly className?: string;
}): React.JSX.Element {
  const { position, lastPosition, startPosition, startTurn } =
    getTimelinePlaces(state);
  const { shared, ownHypothetical } = state.replay;
  const spectates = ownHypothetical === undefined && shared?.amLeader === false;
  const leaderMark =
    spectates && !shared.useSharedSegments
      ? {
          name: shared.leader,
          amLeader: false,
          segment: shared.hypotheticalPosition ?? lastPosition,
          turn: undefined,
        }
      : undefined;
  return (
    <Timeline
      className={className}
      hypotheticalStart={{
        segment: startPosition,
        turn: startTurn,
      }}
      lastSegment={lastPosition}
      leader={leaderMark}
      onShow={replay.goToHypotheticalPlace}
      segment={position}
      slide={spectates && shared.useSharedSegments}
    />
  );
}

/**
 * The steps along the timeline of a hypothetical: the game's turns before it started, and then its
 * moves. They are where the steps through the turns are. We show a place of our own hypothetical
 * only to ourselves. The leader shows a place of the shared one to everyone who follows them. A
 * spectator looks at it on their own, and stops following the leader.
 */
function TimelineSteps({
  state,
}: {
  readonly state: State;
}): React.JSX.Element {
  const { position, lastPosition } = getTimelinePlaces(state);
  const atStart = position === 0;
  const atEnd = position >= lastPosition;
  const controls = controlsHypothetical(state);
  return (
    <>
      <IconButton
        className={STEP_BUTTON_CLASS}
        disabled={atStart}
        icon="fa-backward-step"
        label="First turn"
        onClick={replay.backFull}
        size="jump"
        tooltip="First turn: go to the start of the game. The hypothetical stays."
      />
      <IconButton
        className={STEP_BUTTON_CLASS}
        disabled={atStart}
        icon="fa-chevron-left"
        label="Previous turn"
        onClick={replay.back}
        size="step"
      />
      <IconButton
        className={`${AFTER_TIMELINE_CLASS} ${STEP_BUTTON_CLASS}`}
        disabled={atEnd}
        icon="fa-chevron-right"
        label="Next turn"
        onClick={replay.forward}
        size="step"
      />
      <IconButton
        className={`${AFTER_TIMELINE_CLASS} ${STEP_BUTTON_CLASS}`}
        disabled={atEnd}
        icon="fa-forward-step"
        label="Newest move"
        onClick={replay.forwardFull}
        size="jump"
        tooltip={
          controls
            ? "Newest move: go to the newest move of the hypothetical, where you can make moves."
            : "Newest move: go to the newest move of the hypothetical."
        }
      />
    </>
  );
}

/**
 * A spectator's controls while the leader tries other moves. The leader's menu and the switch to
 * follow the leader are where the controls of the turns have them, so that they do not move when
 * the mode changes. The steps and the timeline let a spectator see again the moves that they
 * missed. The controls have no heading: their color shows the mode, and the menu names who leads.
 */
function SpectatorHypotheticalControls({
  state,
}: {
  readonly state: State;
}): React.JSX.Element {
  return (
    <Controls>
      <LeaderControls state={state} />
      <div className={TURNS_MIDDLE_CLASS}>
        <TimelineSteps state={state} />
        <HypotheticalTimeline state={state} />
      </div>
    </Controls>
  );
}

/** A button of the controls of a hypothetical. It is the size of the button that enters one. */
const HYPOTHETICAL_BUTTON_SHAPE_CLASS = `tw:flex tw:size-11 tw:shrink-0 tw:cursor-pointer tw:items-center tw:justify-center tw:rounded-game-control tw:border-0 tw:text-[15px] tw:*:text-[17px] tw:disabled:cursor-default tw:disabled:opacity-40 ${RAISED_BUTTON_CLASS}`;

const HYPOTHETICAL_BUTTON_CLASS = `${HYPOTHETICAL_BUTTON_SHAPE_CLASS} tw:bg-button-translucent tw:text-game-text tw:hover:bg-button-translucent-hover tw:disabled:hover:bg-button-translucent`;

/** A button that stays pressed while its setting is on. It is lit while pressed. */
function IconToggle({
  label,
  icon,
  pressed,
  disabled = false,
  tooltip,
  onClick,
}: {
  readonly label: string;
  readonly icon: string;
  readonly pressed: boolean;
  readonly disabled?: boolean;
  /** What the button does, as HTML in the site's tooltip. */
  readonly tooltip: string;
  readonly onClick: () => void;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  return (
    <button
      aria-label={label}
      aria-pressed={pressed}
      className={`${HYPOTHETICAL_BUTTON_SHAPE_CLASS} tw:bg-button-translucent tw:hover:bg-button-translucent-hover tw:disabled:hover:bg-button-translucent ${FADE_LAYER_PARENT_CLASS} ${
        pressed ? "tw:text-card-ink" : "tw:text-game-text"
      }`}
      disabled={disabled}
      onClick={onClick}
      ref={tooltipRefHtml(`${escapeHtml(label)}: ${tooltip}`)}
      style={getButtonTextColorStyle(pressed, reducedMotion)}
      type="button"
    >
      <PressedLayer pressed={pressed} />
      <i aria-hidden="true" className={`fas ${icon}`} />
    </button>
  );
}

/**
 * The controls of a hypothetical that we control. The steps along its timeline and the timeline are
 * where the controls of the turns have theirs. Undoing the last move and passing come next. Undoing
 * works only at the newest move. A change at an earlier move undoes the moves after it first. The
 * other buttons are on the right. The last one is lit in the color of the mode, and leaves the
 * hypothetical. It is the size of the button that entered it, and in its place.
 */
function OwnHypotheticalControls({
  state,
  editingCards,
  onToggleEditCards,
}: {
  readonly state: State;
  readonly editingCards: boolean;
  readonly onToggleEditCards: () => void;
}): React.JSX.Element {
  const hypo = state.replay.hypothetical;
  const lockTurn = getDrawnCardsLockTurn(state);
  const moves = movesInHypothetical(state);

  // A hypothetical in a shared replay is the leader's, like the replay around it, and here we lead.
  const leads =
    state.replay.shared !== undefined
    && state.replay.ownHypothetical === undefined;
  const name = leads
    ? "the shared hypothetical, which you lead"
    : "the hypothetical";

  // A change at an earlier move of the hypothetical undoes the moves after it first. At a turn
  // before the hypothetical started, it cannot change.
  const atNewestMove = showsNewestHypotheticalMove(state);
  const newestMoveFirst = atNewestMove
    ? ""
    : " Go to the newest move of the hypothetical first.";
  const inHypothetical = moves
    ? ""
    : " Go to a move of the hypothetical first.";

  return (
    <Controls>
      <LeaderControls state={state} />
      <div className={OWN_HYPOTHETICAL_ROW_CLASS}>
        <div className={MIDDLE_CLASS}>
          <TimelineSteps state={state} />
          <div className={OWN_HYPOTHETICAL_TIMELINE_SLOT_CLASS}>
            <HypotheticalTimeline
              className={OWN_HYPOTHETICAL_TIMELINE_CLASS}
              state={state}
            />
          </div>
        </div>
        <button
          aria-label="Undo the last move"
          className={`${AFTER_TIMELINE_CLASS} ${HYPOTHETICAL_BUTTON_CLASS}`}
          disabled={
            !atNewestMove || hypo === undefined || hypo.states.length <= 1
          }
          onClick={hypothetical.sendHypotheticalBack}
          ref={tooltipRef(
            `Undo the last move of the hypothetical.${newestMoveFirst}`,
          )}
          type="button"
        >
          <i aria-hidden="true" className="fas fa-rotate-left" />
        </button>
      </div>
      <div className={RIGHT_CLASS}>
        <IconToggle
          disabled={!canToggleDrawnCards(state)}
          // Two stacked cards. A wand looks too much like the pencil of "Edit cards" beside it.
          icon="fa-clone"
          label="Show drawn cards"
          onClick={hypothetical.toggleRevealed}
          pressed={hypo?.showDrawnCards === true}
          tooltip={
            lockTurn === undefined
              ? `Show the faces of the cards drawn during the hypothetical.${inHypothetical}`
              : `Locked, because a card drawn during the hypothetical was played, discarded, or clued. Go back to before turn <strong>${lockTurn}</strong> to unlock it.`
          }
        />
        <IconToggle
          disabled={!moves}
          icon="fa-pen"
          label="Edit cards"
          onClick={onToggleEditCards}
          pressed={editingCards}
          tooltip={`While this is on, click a card in a hand to change it into another card.${inHypothetical}`}
        />
        <button
          aria-label="Exit hypothetical"
          className={`${HYPOTHETICAL_BUTTON_SHAPE_CLASS} tw:bg-game-mode/30 tw:text-game-mode tw:inset-ring-1 tw:inset-ring-game-mode tw:hover:bg-game-mode/45`}
          onClick={hypothetical.endHypothetical}
          ref={tooltipRef(`Exit ${name}.`)}
          type="button"
        >
          <i aria-hidden="true" className="fas fa-flask" />
        </button>
      </div>
    </Controls>
  );
}

/**
 * Whether the screen shows a replay, and so the replay controls. In a finished game, they always
 * show.
 */
export function hasReplayControls(state: State): boolean {
  return (
    state.visibleState !== undefined
    && (state.finished || state.replay.segment !== undefined)
  );
}

/** The controls of the replay that the screen shows. */
export function ReplayControls({
  state,
  editingCards,
  onToggleEditCards,
}: {
  readonly state: State;

  /** Whether the viewer edits cards in a hypothetical that they control. */
  readonly editingCards: boolean;
  readonly onToggleEditCards: () => void;
}): React.JSX.Element {
  if (state.replay.hypothetical !== undefined) {
    return controlsHypothetical(state) ? (
      <OwnHypotheticalControls
        editingCards={editingCards}
        onToggleEditCards={onToggleEditCards}
        state={state}
      />
    ) : (
      <SpectatorHypotheticalControls state={state} />
    );
  }

  return <TurnsControls state={state} />;
}

/**
 * The shared replay's leader menu and the switch to follow the leader, on the left of the controls.
 * A long name makes the menu's text smaller, so that the menu does not push the other controls
 * aside. They do not shrink in the bar's row, so that the bar sees when it has no room for them. On
 * a narrow window, they share a row with the buttons on the right, and the menu can shrink. There,
 * they start with no width and take the room that the buttons leave, up to the width of their
 * content. Otherwise, more buttons on the right, as in a hypothetical, would wrap onto a row of
 * their own, and the bar would grow. When the middle of the controls shares their row, it gets the
 * rest of the room (see `MIDDLE_CLASS`). In the panel, the menu can shrink too, so that the buttons
 * on the right fit beside it.
 */
function LeaderControls({
  state,
}: {
  readonly state: State;
}): React.JSX.Element {
  const { shared } = state.replay;
  return (
    <div
      className="tw:flex tw:shrink-0 tw:gap-2 tw:empty:hidden tw:phone:max-w-max tw:phone:min-w-0 tw:phone:shrink tw:phone:grow tw:phone:basis-0 tw:group-data-panel/strip:order-[-3] tw:group-data-panel/strip:min-w-0 tw:group-data-panel/strip:shrink"
      data-leader-controls
    >
      {shared !== undefined && (
        // The menu takes the width of its full text (up to its largest width), so that the bar
        // knows the room that it needs. In the bar along the bottom, the largest width lets the bar
        // keep one row on a 16:9 screen (see `BAR_ONE_ROW_WIDTH` in "GameScreen.tsx"). The panel
        // and the phone layout have room for a longer name.
        <div className="tw:flex tw:w-max tw:max-w-30 tw:min-w-0 tw:phone:w-auto tw:phone:max-w-56 tw:group-data-panel/strip:max-w-56">
          <LeaderMenu
            amLeader={shared.amLeader}
            leader={shared.leader}
            spectators={state.spectators}
          />
        </div>
      )}
      <FollowToggle state={state} />
    </div>
  );
}

/** The controls of a replay that is not a hypothetical, which move through its turns. */
function TurnsControls({
  state,
}: {
  readonly state: State;
}): React.JSX.Element {
  const { visibleState, replay: replayState } = state;
  if (visibleState === undefined) {
    throw new Error("The replay controls need a turn on screen.");
  }
  const { shared } = replayState;
  const spoilerFree = shared?.spoilerFree === true;
  const segment = visibleState.turn.segment ?? 0;
  const lastSegment = replay.getLastSegment(state, true);
  // The buttons and the timeline step through segments, as the classic screen's do.
  const atStart = segment === 0;
  const atEnd = segment >= lastSegment;
  const afterGameEnd = hypothetical.isAfterGameEnd(state);

  // While we follow someone else's lead, the turn moves without us, so the timeline slides.
  const following =
    shared !== undefined && shared.useSharedSegments && !shared.amLeader;

  // The states are indexed by segment, and their turn numbers start at 0.
  const sharedTurnNum =
    shared === undefined
      ? undefined
      : replayState.states[shared.segment]?.turn.turnNum;
  const sharedTurn =
    sharedTurnNum === undefined ? undefined : sharedTurnNum + 1;

  // Once we look at other turns on our own, the timeline marks the turn that the leader shows. For
  // the leader, it marks the turn that everyone else sees.
  const leaderMark =
    shared === undefined || shared.useSharedSegments
      ? undefined
      : {
          name: shared.leader,
          amLeader: shared.amLeader,
          segment: shared.segment,
          turn: sharedTurn,
        };

  // The buttons that step through the turns are together, so that a player can click back and forth
  // without moving the mouse far. The leader's menu, which names who leads, and the switch to
  // follow them are on their left, so the controls need no heading. The timeline fills the room
  // that is left, so that it is wide enough to pick a turn with the mouse. The button that enters a
  // hypothetical is at the right end. The way back to the game is with the bar's other buttons,
  // where the way into the replay is.
  return (
    <Controls>
      <LeaderControls state={state} />
      <div className={TURNS_MIDDLE_CLASS}>
        <IconButton
          className={STEP_BUTTON_CLASS}
          disabled={atStart}
          icon="fa-backward-step"
          label="First turn"
          onClick={replay.backFull}
          size="jump"
        />
        <IconButton
          className={STEP_BUTTON_CLASS}
          disabled={atStart}
          icon="fa-chevron-left"
          label="Previous turn"
          onClick={() => {
            replay.back();
          }}
          size="step"
        />
        <IconButton
          className={`${AFTER_TIMELINE_CLASS} ${STEP_BUTTON_CLASS}`}
          disabled={atEnd}
          icon="fa-chevron-right"
          label="Next turn"
          onClick={replay.forward}
          size="step"
        />
        {!spoilerFree && (
          <IconButton
            className={`${AFTER_TIMELINE_CLASS} ${STEP_BUTTON_CLASS}`}
            disabled={atEnd}
            icon="fa-forward-step"
            label="Last turn"
            onClick={replay.forwardFull}
            size="jump"
          />
        )}
        {!spoilerFree && (
          <Timeline
            lastSegment={lastSegment}
            leader={leaderMark}
            onShow={replay.goToTurn}
            segment={segment}
            slide={following}
          />
        )}
      </div>
      <div className={RIGHT_CLASS}>
        {/* On a turn after the game ended, the button is disabled instead of hidden, so that the
            timeline does not change its width on the last turn. */}
        <IconButton
          disabled={afterGameEnd}
          icon="fa-flask"
          iconClassName="tw:text-game-hypothetical"
          label="Enter hypothetical"
          onClick={hypothetical.startHypothetical}
          tooltip={enterHypotheticalTooltip(
            following ? shared.leader : undefined,
            afterGameEnd,
          )}
        />
      </div>
    </Controls>
  );
}

/**
 * @param followedLeader The shared replay leader, if we follow them.
 * @param afterGameEnd Whether the turn on screen is after the game ended.
 */
function enterHypotheticalTooltip(
  followedLeader: string | undefined,
  afterGameEnd: boolean,
): string {
  if (afterGameEnd) {
    return "The game is over on this turn. Go back a turn to enter a hypothetical.";
  }
  return followedLeader === undefined
    ? "Enter hypothetical: try out other moves from this turn."
    : `Enter hypothetical: stop following ${followedLeader}, and try out other moves from this turn.`;
}
