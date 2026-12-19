import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { millisecondsToClockString } from "@hanabi-live/client-core/clockString.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
  getButtonTextColorStyle,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import { measure } from "@hanabi-live/client-core/screenScale.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import {
  CLOSE_DURATION_IN_MILLISECONDS,
  OPEN_DURATION_IN_MILLISECONDS,
} from "@hanabi-live/client-core/Tooltip.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import {
  getHGroupLevelTooltip,
  selectHGroupLevel,
} from "@hanabi-live/client-core/usersSlice.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { CardOrder, PlayerIndex, Variant } from "@hanabi-live/game";
import { MAX_CLUES } from "@hanabi-live/game";
import {
  cloneElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import * as clock from "../clock.ts";
import type { PauseAction } from "../pause.ts";
import type { CardNote as CardNoteState } from "../types/CardNote.ts";
import type { CardClueMarker, CardFaceProps, ClueMarkerView } from "./Card.tsx";
import {
  CardFace,
  CLUE_TOKEN_REACH_PER_WIDTH,
  CLUED_BORDER_WIDTH,
  CLUED_RAISE_PER_WIDTH,
  ClueToken,
  describeCard,
  getClueTokenSize,
  isHandCardBubbleBelow,
} from "./Card.tsx";
import { isDragClick } from "./cardClicks.ts";
import { HAND_PLACE_PREFIX } from "./cardMotion.ts";
import type { CardNotes } from "./CardNote.tsx";
import { CardNote, useNoteFontSize } from "./CardNote.tsx";
import { getFullHandCardsWidth } from "./cardSizes.ts";
import type { ClueButtonPlacement } from "./ClueMenu.tsx";
import {
  CLUE_BUTTON_COLUMN_HEIGHT,
  CLUE_BUTTON_COLUMN_WIDTH,
  ClueButton,
  ClueHandLayer,
} from "./ClueMenu.tsx";
import { useClock, useCloseOnOutsideClick } from "./hooks.ts";
import { Menu, MENU_BUTTON_CLASS } from "./Menu.tsx";
import { getVisibilityTransition, SLIDE, useAppeared } from "./motion.ts";
import { newUiNoteRead } from "./newUiSlice.ts";
import { SendingMark } from "./SendingMark.tsx";
import {
  HOVER_CLASS,
  MENU_ICON_CLASS,
  MENU_ITEM_CLASS,
  RAISED_BUTTON_CLASS,
} from "./surfaces.ts";
import type { CardView, TurnWarning } from "./tableView.ts";
import { getNoDiscardText } from "./tableView.ts";

/**
 * How a hand shows its cards: as the viewer sees them, as their player sees them ("empathy"), or as
 * their player sees them with the viewer's notes, as the viewer's own hand does.
 */
export type HandView = "viewer" | "player" | "notes";

export interface Seat {
  readonly playerIndex: PlayerIndex;
  readonly name: string;

  /** Whether it is this player's turn. */
  readonly active: boolean;

  /** Whether this is the viewer's own seat. */
  readonly you: boolean;

  /**
   * Whether the viewer plays and clues as this player: their own seat in a game, or the current
   * player in a hypothetical that they control.
   */
  readonly acting: boolean;

  readonly cards: readonly CardView[];

  /** How the hand shows its cards. */
  readonly view: HandView;

  /** Whether a hypothetical shows the cards that its players draw. */
  readonly drawnCardsShown: boolean;

  /** The player's clock, if the clocks show. */
  readonly clock: SeatClock | undefined;

  /** Whether the player left the game, so that the others wait for them to come back. */
  readonly disconnected: boolean;

  /**
   * Whether the screen shows the H-Group warnings. Then the hand always keeps room for one, so that
   * the hands do not move when a warning comes or goes.
   */
  readonly turnWarnings: boolean;

  /** A warning for the current player, from the H-Group conventions. */
  readonly turnWarning: TurnWarning | undefined;

  /**
   * The warning, when the current player is in a "Double Discard" situation (see
   * `getDoubleDiscardText`).
   */
  readonly doubleDiscardText: string | undefined;
}

/**
 * What a player's clock needs from the game. The time itself comes from "../clock.ts", which counts
 * outside of the store (see `PlayerClock`).
 */
export interface SeatClock {
  /**
   * The player's time when the game ended, on the turn on which it ended. Otherwise, the clock
   * shows the player's time now: the time left in a timed game, or the time taken in an untimed
   * one.
   */
  readonly endTime: number | undefined;

  readonly timed: boolean;

  /** Whether the game is paused. Then no clock is almost out of time. */
  readonly paused: boolean;

  /** Whether the clock has a tooltip. */
  readonly tooltip: boolean;
}

/**
 * Under the mouse, a card in a hand rises a little and casts a shadow. A card that the viewer drags
 * passes over the other cards, which then stay still: the browser still sees the pointer over them.
 */
const CARD_HOVER_LIFT_CLASS =
  "tw:hover:-translate-y-0.5 tw:hover:drop-shadow-[0_4px_5px_color-mix(in_srgb,var(--game-card-shadow)_35%,transparent)]";
interface HandsProps {
  readonly seats: readonly Seat[];

  /**
   * Whether the hands are hidden under the panel of a paused game. They keep their place, so that
   * nothing else moves. They hide once the panel has faded in, so that it fades in over them.
   */
  readonly hidden?: boolean;

  /** Whether the screen has the phone layout, where the columns stack. */
  readonly stacked: boolean;

  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly cardWidth: number;
  /**
   * The number of cards in a full hand. A hand keeps the width of a full hand after the deck runs
   * out, and its cards stay on the side of the chop, so that the oldest card stays in its place.
   */
  readonly cardsPerHand: number;

  /**
   * The width of the column with each player's name, in CSS pixels. On a window too narrow for the
   * names beside the cards, the names sit above the cards instead, and this is `undefined`.
   */
  readonly nameColumnWidth: number | undefined;

  /**
   * In the phone layout with the names beside the cards, whether the clue buttons go to the right
   * of the names, because the cards are too short for them below the names.
   */
  readonly clueButtonBesideName: boolean;

  /**
   * In the wide layout of a 2-player game, whether the clue menu of the lowest hand opens below it,
   * so that its clue button goes below it too (see `clueDrawerFitsBelow`).
   */
  readonly clueBelowLowestHand: boolean;

  /**
   * Whether the viewer can give a clue. Then, another player's hand shows their clue button, which
   * opens the clues that they can get (`clueMenu`) on their hand.
   */
  readonly canChooseClueTarget: boolean;
  /** It is the viewer's turn, but the team has no clues. The clue buttons show crossed out. */
  readonly cluesSpent: boolean;

  /** The player whose clue menu is open, if any. Their hand stands out. */
  readonly clueTarget: PlayerIndex | undefined;
  readonly onChooseClueTarget: (playerIndex: PlayerIndex | undefined) => void;

  /**
   * Draws the clue menu of `clueTarget`. It slides out only when it opens while the screen shows
   * (`slides`), not when the screen opens with it open, as on the viewer's turn of a 2-player game.
   */
  readonly clueMenu: ((slides: boolean) => React.ReactNode) | undefined;

  /** The cards that the clue being chosen would touch. */
  readonly touchedCards: ReadonlySet<CardOrder>;

  /** The cards that the clue on the turn that shows touched, with the clue to mark them with. */
  readonly clueMarkers: ReadonlyMap<CardOrder, CardClueMarker>;

  /** The cards that the clue being chosen in the menu would touch, with its token. */
  readonly previewMarkers: ReadonlyMap<CardOrder, CardClueMarker>;

  /**
   * Whether the viewer is choosing a clue in the menu. The clue on the turn that shows then fades
   * out: its tokens, its rail, the ring around its giver, and the note that it touched no cards.
   */
  readonly previewing: boolean;

  /** The player who got the clue on the turn that shows, when it touched no cards. */
  readonly emptyClueTarget: PlayerIndex | undefined;

  /** The clue on the turn that shows: who gave it to whom, and how it is marked. */
  readonly shownClue:
    | {
        readonly giver: PlayerIndex;
        readonly target: PlayerIndex;
        readonly marker: ClueMarkerView;
      }
    | undefined;

  /** Whether the viewer can play or discard their own cards now. */
  readonly canMoveCards: boolean;
  /** The cards in the acting player's hand now, which are the only ones that can move. */
  readonly movableCards: ReadonlySet<CardOrder>;
  readonly draggedCard: CardOrder | undefined;
  /** Whether the viewer drags a card now. Then, the cards do not rise under the pointer. */
  readonly draggingCard: boolean;
  /**
   * Whether the viewer holds a card now, from the moment that they press it, as the places to drop
   * it show. Then, the clue buttons fade out, so that they do not get in the way of the card.
   */
  readonly holdingCard: boolean;

  /**
   * The card that the viewer queued to play or discard on their turn. It shows over the play stacks
   * or the discard pile instead (see "QueuedMove.tsx"), so its slot is empty.
   */
  readonly queuedCard: CardOrder | undefined;

  /** The card that the viewer played or discarded, while the move waits for the server. */
  readonly sendingCard?: CardOrder;

  /** The player who gets the viewer's clue, while the clue waits for the server. */
  readonly sendingClueTarget?: PlayerIndex;

  /**
   * Whether clicks on cards make moves at once, as with the speedrun controls (see
   * "cardClicks.ts"). Then holding the pointer down on a hand does not show its player's view.
   */
  readonly speedrunClicks: boolean;

  /** Starts to drag one of the viewer's cards, to play or discard it (see `MovableCard`). */
  readonly onCardPointerDown: (
    event: React.PointerEvent,
    order: CardOrder,
  ) => void;

  /**
   * The card whose note shows in a popup (see `NotePopup`). A tap on a card in a hand opens it,
   * since a touch screen has no hover. A key opens it on a card that the viewer can move.
   */
  readonly popupCard: CardOrder | undefined;
  readonly onCardTap: (order: CardOrder) => void;
  readonly onClosePopup: () => void;

  readonly notes: CardNotes;

  /** The viewer's own note on each card, by card order. */
  readonly ourNotes: readonly CardNoteState[];

  /**
   * Opens the box to type a card's note in, or is `undefined` when the viewer cannot write notes.
   */
  readonly onEditNote: ((order: CardOrder) => void) | undefined;

  /** In a hypothetical, while the viewer edits cards, clicking a card changes it into another. */
  readonly onEditCard: ((order: CardOrder) => void) | undefined;

  /** Clicking a player's name lists their actions, as on the classic screen. */
  readonly onShowPlayerLog: (playerIndex: PlayerIndex) => void;

  /**
   * The hands that show their player's view of them ("empathy"): only what the clues have told the
   * player. A hand shows it while the viewer holds the pointer down on it. `byFinger` is whether a
   * finger holds the hand, not a mouse or a pen.
   */
  readonly onHoldEmpathy: (
    playerIndex: PlayerIndex | undefined,
    byFinger?: boolean,
  ) => void;

  /**
   * Whether the cards show their bubble of possible cards on hover, instead of their notes: while
   * the viewer holds the pointer down on a hand or holds Space.
   */
  readonly showPossibleCards: boolean;

  /**
   * Whether a finger holds a hand. Then only the card under the finger opens its bubble. A mouse
   * that rests on another card does not open that card's bubble too.
   */
  readonly fingerHold: boolean;

  /** What the pause button beside the viewer's clock does, if it shows (see "../pause.ts"). */
  readonly pauseAction: PauseAction | undefined;
  /** Whether the server has not yet answered our pause, which disables the button. */
  readonly pauseSent: boolean;
  readonly onPause: () => void;
  readonly reducedMotion: boolean;
}

/**
 * How far the rail that joins a clue's giver and receiver runs to the left of the hands, in CSS
 * pixels, when the play stacks are not beside the hands (on a narrow window, where the columns
 * stack). Otherwise, the rail runs halfway between the play stacks and the hands.
 */
const CLUE_RAIL_OFFSET = 16;

/** The corner radius of a hand's box, in CSS pixels, as `tw:rounded-game-panel` draws it. */
const HAND_BOX_RADIUS = 8;

/**
 * The least space between the rail and the left edge of the window. On a narrow window, where the
 * hands reach almost to that edge, the rail moves closer to the hands to keep it.
 */
const CLUE_RAIL_WINDOW_MARGIN = 6;

/**
 * The most width of the clue token on the rail, in CSS pixels. Large cards on a narrow window have
 * large tokens, but the rail has little room beside the hands.
 */
const CLUE_RAIL_TOKEN_MAX_SIZE = 40;

/**
 * The most width of the clue token on the rail in the phone layout, in CSS pixels. There, the room
 * left of the hands is taken from the cards, so it is kept small.
 */
const CLUE_RAIL_PHONE_TOKEN_MAX_SIZE = 28;

/**
 * The room from the left edge of the window to the hands in the phone layout, in CSS pixels. It
 * holds the rail at its usual distance from the hands, with the token centered on it.
 */
export const PHONE_CLUE_RAIL_SPACE =
  CLUE_RAIL_WINDOW_MARGIN
  + CLUE_RAIL_PHONE_TOKEN_MAX_SIZE / 2
  + CLUE_RAIL_OFFSET;

/** The radius of the rail's corners, in CSS pixels. */
const CLUE_RAIL_CORNER = 6;

/** The width of the rail's white line, and of the ring around the giver's name. */
const CLUE_RAIL_WIDTH = 4;
const CLUE_RING_WIDTH = 3;

/** The width of the edge around the rail and around the ring, which keeps them visible. */
const CLUE_EDGE_WIDTH = 2;

/** The color of the rail and of the ring around the giver's name, and of the edge around them. */
const CLUE_RAIL_COLOR = "white";
const CLUE_EDGE_COLOR = "black";
const CLUE_EDGE_CLASS = "tw:stroke-[black]";

/**
 * The rail's arrowhead, in CSS pixels: a broad head with a notch in its back, so that it reads as
 * an arrow at a glance.
 */
const CLUE_RAIL_HEAD = {
  length: 30,
  halfHeight: 20,
  notch: 8,
} as const;

/**
 * The opacity of a part of the clue on the turn that shows, which fades out while the viewer
 * chooses a clue in the menu, and back in after.
 */
function getPreviewFadeStyle(props: HandsProps): React.CSSProperties {
  return {
    opacity: props.previewing ? 0 : 1,
    transition: props.reducedMotion
      ? undefined
      : getVisibilityTransition(!props.previewing),
  };
}

/**
 * A rail to the left of the hands, from the name of the player who gave the clue on the turn that
 * shows to the name of the player who got it, with an arrowhead at the receiver. At a crowded
 * table, it shows who clued whom at a glance. A clue token in the middle of the rail shows which
 * clue it was. It draws itself from the giver when the clue is given (see "cardMotion.ts").
 */
function ClueRail({
  giver,
  target,
  marker,
  tokenSize,
  fadeStyle,
}: {
  readonly giver: PlayerIndex;
  readonly target: PlayerIndex;
  readonly marker: ClueMarkerView;
  readonly tokenSize: number;

  /** How the rail and its token fade out while the viewer chooses a clue. */
  readonly fadeStyle: React.CSSProperties;
}): React.JSX.Element {
  const ref = useRef<SVGSVGElement>(null);
  const tokenRef = useRef<HTMLSpanElement>(null);

  // The rail follows the names, which move when the window or the cards change size. The shapes are
  // set here instead of through state, so that they are in place before the screen's own layout
  // effect animates them.
  useLayoutEffect(() => {
    const rail = ref.current;
    const hands = rail?.parentElement;
    if (rail === null || hands === null || hands === undefined) {
      return undefined;
    }

    function place() {
      if (rail === null || hands === null || hands === undefined) {
        return;
      }

      const box = measure(hands);
      const fromChip = hands.querySelector(
        `[data-name-chip="${CSS.escape(giver.toString())}"]`,
      );
      const toChip = hands.querySelector(
        `[data-name-chip="${CSS.escape(target.toString())}"]`,
      );
      if (fromChip === null || toChip === null) {
        return;
      }
      const from = measure(fromChip);
      const to = measure(toChip);

      // The line starts on the ring around the giver's name, so that the two join into one shape:
      // the colored line meets the ring's color, and the line's edge meets the ring's edge.
      const chipX = from.left - box.left;
      const coreStartX = chipX - CLUE_RING_WIDTH + 1;
      const edgeStartX = chipX - CLUE_RING_WIDTH - CLUE_EDGE_WIDTH + 1;
      const fromY = from.top - box.top + from.height / 2;
      const toX = to.left - box.left - 3;
      const toY = to.top - box.top + to.height / 2;
      const stacksElement = document.querySelector("[data-play-stacks]");
      const stacks =
        stacksElement === null ? undefined : measure(stacksElement);
      const railX =
        stacks !== undefined && stacks.right < box.left
          ? -(box.left - stacks.right) / 2
          : // The token stays centered on the rail, so the rail leaves room for half of it.
            -Math.min(
              CLUE_RAIL_OFFSET,
              box.left - CLUE_RAIL_WINDOW_MARGIN - tokenSize / 2,
            );
      const corner = Math.min(CLUE_RAIL_CORNER, Math.abs(toY - fromY) / 2);
      const down = toY > fromY ? 1 : -1;
      // On a narrow window, the head shrinks to fit between the rail's corner and the name.
      const headScale = Math.min(
        1,
        Math.max(0, toX - railX - corner) / CLUE_RAIL_HEAD.length,
      );
      const length = CLUE_RAIL_HEAD.length * headScale;
      const halfHeight = CLUE_RAIL_HEAD.halfHeight * headScale;
      const notch = CLUE_RAIL_HEAD.notch * headScale;
      const backX = toX - length;
      const route = [
        `H ${railX + corner}`,
        `Q ${railX} ${fromY} ${railX} ${fromY + down * corner}`,
        `V ${toY - down * corner}`,
        `Q ${railX} ${toY} ${railX + corner} ${toY}`,
        `H ${backX + notch + 1}`,
      ].join(" ");
      rail
        .querySelector("[data-clue-rail-edge]")
        ?.setAttribute("d", `M ${edgeStartX} ${fromY} ${route}`);
      rail
        .querySelector("[data-clue-rail-core]")
        ?.setAttribute("d", `M ${coreStartX} ${fromY} ${route}`);
      rail
        .querySelector("[data-clue-rail-head]")
        ?.setAttribute(
          "points",
          [
            `${backX},${toY - halfHeight}`,
            `${toX},${toY}`,
            `${backX},${toY + halfHeight}`,
            `${backX + notch},${toY}`,
          ].join(" "),
        );

      // The token's disc is centered on the middle of the rail's vertical part. Near the left edge
      // of the window, it moves right to stay in view.
      const token = tokenRef.current;
      if (token === null) {
        return;
      }
      const tokenX = Math.max(
        railX - tokenSize / 2,
        CLUE_RAIL_WINDOW_MARGIN - box.left,
      );
      token.style.left = `${tokenX}px`;
      token.style.top = `${(fromY + toY) / 2 - tokenSize / 2}px`;
    }

    // While a name slides, the rail follows it on each frame.
    let frame: number | undefined;
    function follow() {
      place();
      frame =
        hands !== null && hands !== undefined && isNameSliding(hands)
          ? requestAnimationFrame(follow)
          : undefined;
    }

    function onTransitionRun() {
      if (frame === undefined) {
        follow();
      }
    }

    follow();
    const observer = new ResizeObserver(place);
    observer.observe(hands);
    hands.addEventListener("transitionrun", onTransitionRun);
    return () => {
      observer.disconnect();
      hands.removeEventListener("transitionrun", onTransitionRun);
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  });

  const rail = (
    <svg
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:z-10 tw:size-full tw:overflow-visible"
      ref={ref}
      style={fadeStyle}
    >
      {/* The rail is white for every clue, since its token shows the clue. The dark edge keeps it
          visible on the table. */}
      <path
        className={CLUE_EDGE_CLASS}
        data-clue-rail-edge
        data-clue-rail-line
        fill="none"
        pathLength={1}
        strokeDasharray={1}
        strokeWidth={CLUE_RAIL_WIDTH + 2 * CLUE_EDGE_WIDTH}
      />
      <path
        data-clue-rail-core
        data-clue-rail-line
        fill="none"
        pathLength={1}
        stroke={CLUE_RAIL_COLOR}
        strokeDasharray={1}
        strokeWidth={CLUE_RAIL_WIDTH}
      />
      {/* The arrowhead grows from its own center when it pops in. */}
      <polygon
        className={`${CLUE_EDGE_CLASS} tw:origin-center tw:[transform-box:fill-box]`}
        data-clue-rail-head
        fill={CLUE_RAIL_COLOR}
        strokeLinejoin="round"
        strokeWidth={CLUE_EDGE_WIDTH}
      />
    </svg>
  );

  return (
    <>
      {rail}
      <span
        aria-hidden="true"
        className="tw:pointer-events-none tw:absolute tw:z-10"
        data-clue-rail-token
        ref={tokenRef}
        style={{
          ...fadeStyle,
          width: tokenSize,
          height: tokenSize,
        }}
      >
        <ClueToken marker={marker} size={tokenSize} />
      </span>
    </>
  );
}

/** A brain seen from the side, in a 32 by 32 box: its outline, and the folds on it. */
const BRAIN_OUTLINE =
  "M8.5 23.5C5 23.5 2.5 21 2.5 18C2.5 16 3.5 14.5 4.5 13.8C4 10.5 6.5 7.8 9.5 8C10.5 5.5 13.5 4.2 16 5.2C18 3.5 21.5 3.8 23 6C26 6 28.5 8.5 28.3 11.5C30 12.8 30.5 15.5 29.3 17.5C29.8 20.5 27.5 23 24.5 22.8C23.5 25 20.5 25.8 18.5 24.5L17.5 28.5H14.5L15 24C13 25 10 24.8 8.5 23.5Z";
const BRAIN_FOLDS =
  "M9.5 8C10 10 12 11 13.5 10.5M16 5.2C16 7.5 18 9 20 8.5M23 6C22.5 8 23.5 10 25.5 10.5M4.5 13.8C6.5 14.5 8.5 13.5 9 12M28.3 11.5C26.5 12.5 25.5 14.5 26.5 16.5M11 14.5C12.5 13 15.5 13 16.5 15C17.5 17 20 17.5 22 16M7 19C8.5 17.5 10.5 18 11.5 19.5M14 19C15 21 17.5 21.5 19 20.5M24.5 22.8C24.5 21 23 19.5 21.5 19.5";
const BRAIN_FILL = "#f7a1bd";
const BRAIN_FOLD_COLOR = "#9c2f55";

/**
 * The cursor over another player's cards, where holding the mouse button down shows their view of
 * them: a pink brain with a dark outline, which shows on any card. It points with its center.
 */
const EMPATHY_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 32 32'><path d='${BRAIN_OUTLINE}' fill='${BRAIN_FILL}' stroke='black' stroke-width='1.6' stroke-linejoin='round'/><path d='${BRAIN_FOLDS}' fill='none' stroke='${BRAIN_FOLD_COLOR}' stroke-width='1.3' stroke-linecap='round'/></svg>`,
)}") 12 12, pointer`;

/**
 * The cursor over a card while editing cards, where a click changes the card: a white pencil with a
 * dark outline. It points with its tip.
 */
const EDIT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'><path d='M2 22 3.4 16.3 18.3 1.5 22.5 5.7 7.7 20.6z' fill='white' stroke='black' stroke-width='1.5' stroke-linejoin='round'/><path d='M3.4 16.3 7.7 20.6M14.7 5 19 9.3' fill='none' stroke='black' stroke-width='1.5'/></svg>",
)}") 2 22, pointer`;

/** The space between cards in a hand, in CSS pixels. */
export const CARD_GAP = 10;

/**
 * The space in a hand's box above a raised clued card: its border, and a little more so that the
 * border does not touch the box.
 */
export const HAND_BOX_TOP_SPACE = CLUED_BORDER_WIDTH + 2;

/**
 * The space in a hand's box above its cards, for a clued card, which is raised. It is no more than
 * that, because with many players, the height limits the size of the cards.
 */
function getHandBoxTopPadding(cardWidth: number): number {
  return cardWidth * CLUED_RAISE_PER_WIDTH + HAND_BOX_TOP_SPACE;
}

/**
 * The space in a hand's box below its cards, for the outline around a card that a chosen clue would
 * touch.
 */
export const HAND_BOX_BOTTOM_PADDING = 8;

/**
 * The height of the name column, when the clue button is below the name. The column spans the
 * hand's box, with the box's bottom padding as a margin above and below it, so that it can use the
 * space above the cards.
 */
export function getNameColumnRoom(cardWidth: number): number {
  return (
    getHandBoxTopPadding(cardWidth)
    + cardWidth * CARD_HEIGHT_PER_WIDTH
    - HAND_BOX_BOTTOM_PADDING
  );
}

/** The space between the name, the clock, and the warning, when the name is beside the cards. */
const NAME_COLUMN_GAP = 4;

/** The space between a player's name and their cards, when the name is beside them. */
export const NAME_GAP = 16;

/**
 * The most width that the column with each player's name takes, in CSS pixels. Below it, the column
 * is as wide as the widest name. A longer name is drawn smaller. In the wide layout, the column
 * does not give up width when the hands need it, since a name drawn much smaller cannot be read.
 * The cards get smaller instead (see "getWideLayoutRoom").
 */
export const NAME_COLUMN_MAX_WIDTH = {
  WIDE: 150,
  PHONE: 110,
} as const;

/**
 * A player's name. The current player's name stands out. Any other name is a label: a small well,
 * like the other readouts on the table.
 */
function NameChip({ seat }: { readonly seat: Seat }): React.JSX.Element {
  // A player who left has a red ring and a broken link on their name, as the classic screen draws
  // their name in red. The badge sits on the ring, so that it does not change the chip's width.
  const disconnectedClass = seat.disconnected
    ? "tw:ring-2 tw:ring-game-error"
    : "";
  const disconnectedBadge = seat.disconnected ? (
    <span
      aria-label={`${seat.name} is disconnected`}
      className="tw:absolute tw:-top-2.5 tw:-right-2.5 tw:flex tw:size-6 tw:items-center tw:justify-center tw:rounded-full tw:bg-game-error tw:text-xs tw:text-card-ink tw:shadow-[0_1px_3px_rgb(0_0_0/50%)]"
      data-disconnected
      ref={tooltipRefHtml(
        `<strong>${escapeHtml(seat.name)}</strong> is disconnected. The game waits for them to come back.`,
      )}
      role="img"
    >
      <i aria-hidden="true" className="fas fa-link-slash" />
    </span>
  ) : undefined;

  if (seat.active) {
    return (
      <span
        className={`tw:relative tw:isolate tw:inline-flex tw:max-w-full tw:items-center tw:gap-2 tw:rounded-full tw:bg-game-text tw:px-3.5 tw:py-1.5 tw:font-bold tw:text-card-ink ${disconnectedClass}`}
      >
        <NameChipHoverLayer className="tw:bg-black/15" />
        <FitText text={seat.name} />
        {disconnectedBadge}
      </span>
    );
  }

  return (
    <span
      className={`tw:relative tw:isolate tw:inline-flex tw:max-w-full tw:items-center tw:rounded-full tw:bg-game-well tw:px-3.5 tw:py-1.5 tw:font-medium tw:text-game-text tw:inset-shadow-[0_2px_4px_rgb(0_0_0/45%)] ${disconnectedClass}`}
    >
      <NameChipHoverLayer className="tw:bg-white/15" />
      <FitText text={seat.name} />
      {disconnectedBadge}
    </span>
  );
}

/**
 * A color over a name chip while the pointer is over its button or the button has the keyboard
 * focus, which shows that a click on the name does something. Only its opacity animates, never a
 * background color.
 */
function NameChipHoverLayer({
  className,
}: {
  readonly className: string;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={`tw:pointer-events-none tw:absolute tw:inset-0 tw:-z-10 tw:rounded-[inherit] tw:opacity-0 tw:transition-opacity tw:duration-150 tw:group-hover/name:opacity-100 tw:group-focus-visible/name:opacity-100 ${className}`}
    />
  );
}

/**
 * The time under a player's name. The current player's clock is the one that runs, so it is
 * brighter.
 */
function PlayerClock({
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
          reducedMotion={reducedMotion}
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
  reducedMotion,
}: {
  readonly action: PauseAction;
  readonly disabled: boolean;
  readonly onPause: () => void;
  readonly reducedMotion: boolean;
}): React.JSX.Element {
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
function TurnWarningTag({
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
function ClueButtonSlot({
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

/** The hidden clock that measures the name column has no pause button, so it never pauses. */
function ignorePause() {
  // The function is empty on purpose.
}

/**
 * Measures the width that the name column needs. It draws every player's name, hidden, in both of
 * its styles: bold for the current player, and plain for the others. The column fits the widest, so
 * it does not change size as the turn moves from player to player. It also draws, hidden, the name
 * column of the phone layout with the clue button below the name, to measure its height.
 */
export function NameColumnSizer({
  seats,
  phoneWidth,
  onSizeChange,
}: {
  readonly seats: readonly Seat[];

  /**
   * The width of the name column in the phone layout. The H-Group warning wraps in a narrow column,
   * which makes it taller.
   */
  readonly phoneWidth: number;

  /**
   * Gets the width of the widest name, the height of a name, and the height of the name column in
   * the phone layout with the clue button below the name.
   */
  readonly onSizeChange: (
    width: number,
    height: number,
    stackHeight: number,
  ) => void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current!;
    const stack = stackRef.current!;
    // Round up, so that the widest name is not cut short by a fraction of a pixel. Every name is as
    // tall as the first one.
    const observer = new ResizeObserver(() => {
      const first = element.firstElementChild;
      onSizeChange(
        Math.ceil(measure(element).width),
        first === null ? 0 : Math.ceil(measure(first).height),
        Math.ceil(measure(stack).height),
      );
    });
    observer.observe(element);
    observer.observe(stack);
    return () => {
      observer.disconnect();
    };
  }, [onSizeChange]);

  const firstSeat = seats[0];

  return (
    <>
      {/* The same as the name column of a hand, with the name beside the cards (see "Hand"). */}
      <div
        aria-hidden="true"
        className="tw:invisible tw:absolute tw:top-0 tw:left-0 tw:flex tw:flex-col tw:items-start tw:gap-1"
        ref={stackRef}
        style={{ width: phoneWidth }}
      >
        {firstSeat !== undefined && (
          <>
            <NameChip seat={firstSeat} />
            <ClueButtonSlot>
              {firstSeat.turnWarnings && (
                <TurnWarningTag
                  name={firstSeat.name}
                  underName
                  warning={undefined}
                />
              )}
            </ClueButtonSlot>
            <PlayerClock
              onPause={ignorePause}
              pauseAction={undefined}
              pauseSent={false}
              reducedMotion
              seat={firstSeat}
              underName
            />
          </>
        )}
      </div>
      <div
        aria-hidden="true"
        className="tw:invisible tw:absolute tw:top-0 tw:left-0 tw:flex tw:w-max tw:flex-col tw:items-start"
        ref={ref}
      >
        {seats.flatMap((seat) => [
          <NameChip
            key={`${seat.playerIndex}-active`}
            seat={{
              ...seat,
              active: true,
            }}
          />,
          <NameChip
            key={`${seat.playerIndex}-waiting`}
            seat={{
              ...seat,
              active: false,
            }}
          />,
        ])}
      </div>
    </>
  );
}

function OwnCard({
  card,
  slot,
  place,
  movable,
  props,
  view,
  drawnCardsShown,
  touched,
}: {
  readonly card: CardView;
  readonly slot: number;

  /** Where the card is, so that it moves only when this changes (see "cardMotion.ts"). */
  readonly place: string;

  /** Whether the viewer can play or discard the card now. */
  readonly movable: boolean;
  readonly props: HandsProps;
  readonly view: HandView;
  readonly drawnCardsShown: boolean;
  /** Whether a finger holds the card, which opens its bubble while the hand shows it. */
  readonly touched: boolean;
}): React.JSX.Element {
  const { variant, colorblindMode, cardWidth } = props;
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const dragged = props.draggedCard === card.order;
  const queued = props.queuedCard === card.order;

  // A queued card moves from where it shows, not from its slot.
  if (queued) {
    return (
      <div
        aria-label={`Slot ${slot}: queued`}
        className="tw:box-border tw:shrink-0 tw:border-2 tw:border-dashed tw:border-clue/70"
        data-card-place={place}
        role="img"
        style={{
          width: cardWidth,
          height,
          borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
        }}
      />
    );
  }

  if (dragged) {
    // The slot of a clued card is raised like the card, so that the card goes back to where it was.
    const raise = card.clued ? cardWidth * CLUED_RAISE_PER_WIDTH : 0;
    return (
      <div
        className="tw:box-border tw:shrink-0 tw:border-2 tw:border-dashed tw:border-game-line"
        data-card-order={card.order}
        data-card-place={place}
        style={{
          width: cardWidth,
          height,
          borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
          transform: `translateY(${-raise}px)`,
        }}
      />
    );
  }

  const face = (
    <CardFace
      blank={card.blank}
      clued={card.clued}
      clueMarker={props.clueMarkers.get(card.order)}
      clueMarkerHidden={props.previewing}
      colorblindMode={colorblindMode}
      critical={card.critical}
      doubleDiscard={card.doubleDiscard}
      hidden={card.hidden}
      identityFromNote={card.identityFromNote}
      inHand
      invertedChop={card.invertedChop}
      note={props.notes.notesHtml.has(card.order)}
      noteBorder={card.noteBorder}
      noteMarks={card.noteMarks}
      noteUnread={props.notes.unreadNotes.has(card.order)}
      openPossibleCards={touched && props.showPossibleCards}
      pips={card.pips}
      previewMarker={props.previewMarkers.get(card.order)}
      raiseClued
      rank={card.rank}
      reducedMotion={props.reducedMotion}
      showPossibleCards={props.showPossibleCards && !props.fingerHold}
      stackDirection={card.stackDirection}
      suitIndex={card.suitIndex}
      tilts={movable}
      trash={card.trash}
      trashIcon={card.trashIcon}
      variant={variant}
      width={cardWidth}
    />
  );
  const label = `Slot ${slot}: ${describeCard(variant, card.suitIndex, card.rank)}`;
  const fade = (
    <ViewFade
      drawnCardsShown={drawnCardsShown}
      face={face}
      note={getFaceNote(card.order, props)}
      reducedMotion={props.reducedMotion}
      view={view}
    />
  );

  const sendingMark = props.sendingCard === card.order && (
    <SendingMark
      label="Sending your move"
      labelEdge="bottom"
      radius={cardWidth * CARD_CORNER_PER_WIDTH}
      reducedMotion={props.reducedMotion}
    />
  );

  if (!movable) {
    return (
      <TappableCard
        label={label}
        order={card.order}
        overlay={
          <>
            {fade}
            {sendingMark}
          </>
        }
        place={place}
        props={props}
      >
        {face}
      </TappableCard>
    );
  }

  // The fade is on the button with the face, so that it rises with the face under the pointer.
  return (
    <MovableCard
      face={
        <>
          {face}
          {fade}
        </>
      }
      label={label}
      order={card.order}
      place={place}
      props={props}
    >
      {sendingMark}
    </MovableCard>
  );
}

/**
 * Opens and closes the note popup of a card in a hand. A tap anywhere else closes it. A tap on
 * another card then opens that card's popup. The container holds the card and its popup.
 */
function useNotePopup(
  order: CardOrder,
  props: HandsProps,
): {
  readonly popupOpen: boolean;
  readonly popupSide: "above" | "below" | undefined;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
} {
  const popupOpen = props.popupCard === order;
  const containerRef = useRef<HTMLDivElement>(null);
  const { onClosePopup } = props;
  const setOpen = useCallback(
    (open: boolean) => {
      if (!open) {
        onClosePopup();
      }
    },
    [onClosePopup],
  );
  useCloseOnOutsideClick(popupOpen, containerRef, setOpen);

  // The popup goes on the side of the card where holding the card shows its notes: the other side
  // from its bubble of possible cards (see `CardNote`). The notes then show in the same place in
  // both ways. The side is set before the popup shows, so that it does not fade in on one side and
  // then move to the other.
  const [popupSide, setPopupSide] = useState<"above" | "below">();
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!popupOpen || container === null) {
      setPopupSide(undefined);
      return;
    }
    setPopupSide(isHandCardBubbleBelow(container) ? "above" : "below");
  }, [popupOpen]);

  return {
    popupOpen,
    popupSide,
    containerRef,
  };
}

/**
 * What the face of a card shows of its notes: whether it has any, and the text of the viewer's own
 * note, whose keywords change the face. The HTML of the notes also changes with the turn that a
 * replay shows, which does not change the face.
 */
function getFaceNote(order: CardOrder, props: HandsProps): string | undefined {
  return props.notes.notesHtml.has(order)
    ? (props.ourNotes[order]?.text ?? "")
    : undefined;
}

/** Whether a card has a note popup: it has notes, or the viewer can write one. */
function hasNotePopup(order: CardOrder, props: HandsProps): boolean {
  return props.notes.notesHtml.has(order) || props.onEditNote !== undefined;
}

/**
 * The note popup of a card in a hand. It holds what a touch screen cannot do with hover or a
 * right-click: it shows the card's notes, and its button opens the box to type the viewer's note
 * in. The other things that a card does have gestures: a drag plays or discards it, and holding it
 * shows its holder's view of the hand and its bubble of possible cards.
 */
function NotePopup({
  order,
  side,
  props,
}: {
  readonly order: CardOrder;
  readonly side: "above" | "below";
  readonly props: HandsProps;
}): React.JSX.Element {
  const noteHtml = props.notes.notesHtml.get(order);
  const { onEditNote } = props;
  const noteFontSize = useNoteFontSize();
  // Showing the note reads it.
  const unread = props.notes.unreadNotes.has(order);
  useEffect(() => {
    if (noteHtml !== undefined && unread) {
      store.dispatch(newUiNoteRead(order));
    }
  }, [noteHtml, unread, order]);
  // It is white, with the notes at the size of the card's tooltip, so that it looks like the
  // tooltip that hover and holding the card show, with a button added.
  return (
    <Menu
      align="center"
      className="tw:min-w-40 tw:whitespace-nowrap"
      color="paper"
      scrollIntoView
      side={side}
    >
      {noteHtml !== undefined && (
        <div
          className="tw:max-w-72 tw:px-2 tw:py-1 tw:text-card-ink tw:whitespace-normal"
          // The notes are already escaped, as for the card's tooltip (see `getNotesHtml`).
          dangerouslySetInnerHTML={{ __html: noteHtml }}
          style={{ fontSize: noteFontSize }}
        />
      )}
      {onEditNote !== undefined && (
        <button
          className={`tw:flex tw:items-center tw:gap-2.5 ${MENU_ITEM_CLASS} tw:bg-game-raised tw:text-game-text tw:enabled:hover:brightness-110`}
          onClick={() => {
            onEditNote(order);
          }}
          role="menuitem"
          type="button"
        >
          <i
            aria-hidden="true"
            className={`${MENU_ICON_CLASS} ${noteHtml === undefined ? "fa-note-sticky" : "fa-pencil"}`}
          />
          {noteHtml === undefined ? "Add note" : "Edit note"}
        </button>
      )}
    </Menu>
  );
}

/**
 * A card that the viewer can play or discard. The viewer drags it to the play stacks or the discard
 * pile, with the mouse or a touch. A tap, or a key, opens its note popup instead (see `NotePopup`).
 */
function MovableCard({
  order,
  place,
  label,
  face,
  props,
  children,
}: {
  readonly order: CardOrder;
  readonly place: string;
  readonly label: string;
  readonly face: React.JSX.Element;
  readonly props: HandsProps;
  readonly children?: React.ReactNode;
}): React.JSX.Element {
  const { popupOpen, popupSide, containerRef } = useNotePopup(order, props);
  const hasPopup = hasNotePopup(order, props);

  return (
    <div
      className="tw:relative"
      data-card-order={order}
      data-card-place={place}
      ref={containerRef}
    >
      <button
        aria-expanded={hasPopup ? popupOpen : undefined}
        aria-haspopup={hasPopup ? "menu" : undefined}
        aria-label={`${label}. Drag it to the play stacks or the discard pile.`}
        // Under the mouse, a card that the player can drag rises a little, to invite them to pick
        // it up. Pressed, it is picked up (see "HeldCardGhost.tsx"). The shadow is a filter, so
        // that it follows a clued card, which is drawn raised. A touch that lets go of the card
        // where it pressed it opens the note popup (see "useCardDrag.ts").
        className={`tw:relative tw:block tw:cursor-grab tw:border-0 tw:bg-transparent tw:p-0 tw:transition-[translate,filter] ${HOVER_CLASS} ${props.draggingCard ? "" : CARD_HOVER_LIFT_CLASS}`}
        onClick={(event) => {
          if (hasPopup && !isDragClick(event)) {
            props.onCardTap(order);
          }
        }}
        onPointerDown={(event) => {
          props.onCardPointerDown(event, order);
        }}
        style={{
          borderRadius: props.cardWidth * CARD_CORNER_PER_WIDTH,
          // A touch drags the card, so it must not scroll the page.
          touchAction: "none",
        }}
        type="button"
      >
        {face}
      </button>
      {children}
      {popupOpen && hasPopup && popupSide !== undefined && (
        <NotePopup order={order} props={props} side={popupSide} />
      )}
    </div>
  );
}

/**
 * A card in a hand that the viewer cannot play or discard now. A tap opens its note popup, when it
 * has one (see `NotePopup`). The mouse has hover instead, and speedrun clicks make moves at once.
 */
function TappableCard({
  order,
  place,
  label,
  props,
  overlay,
  children,
}: {
  readonly order: CardOrder;
  readonly place: string;
  readonly label: string;
  readonly props: HandsProps;
  /** What shows over the card, such as the mark of a move that waits for the server. */
  readonly overlay?: React.ReactNode;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const { popupOpen, popupSide, containerRef } = useNotePopup(order, props);
  const tappable = !props.speedrunClicks && hasNotePopup(order, props);
  // The pointer of the last press. The click cannot tell: in Safari, a tap clicks with the "mouse"
  // pointer.
  const pressPointerRef = useRef("");

  return (
    <div
      className="tw:relative"
      data-card-order={order}
      data-card-place={place}
      onClick={
        tappable
          ? (event) => {
              // The popup is inside the card's element, but a tap on it is not a tap on the card.
              if (
                pressPointerRef.current === "touch"
                && (!(event.target instanceof Element)
                  || event.target.closest('[role="menu"]') === null)
              ) {
                props.onCardTap(order);
              }
            }
          : undefined
      }
      onPointerDown={(event) => {
        pressPointerRef.current = event.pointerType;
      }}
      ref={containerRef}
    >
      <div aria-label={label} role="img">
        {children}
      </div>
      {overlay}
      {popupOpen && tappable && popupSide !== undefined && (
        <NotePopup order={order} props={props} side={popupSide} />
      )}
    </div>
  );
}

/** A card in a hypothetical, while the viewer edits cards: clicking it changes it into another. */
function EditableCard({
  card,
  place,
  props,
}: {
  readonly card: CardView;
  readonly place: string;
  readonly props: HandsProps;
}): React.JSX.Element {
  return (
    <button
      aria-label={`${describeCard(props.variant, card.suitIndex, card.rank)}. Change it into another card.`}
      // It is a block, so that it does not sit on a line of text, which would make the hand taller.
      className={`tw:block tw:border-0 tw:bg-transparent tw:p-0 tw:transition-[translate,filter] ${HOVER_CLASS} ${props.draggingCard ? "" : CARD_HOVER_LIFT_CLASS}`}
      data-card-order={card.order}
      data-card-place={place}
      onClick={() => {
        props.onEditCard?.(card.order);
      }}
      style={{
        borderRadius: props.cardWidth * CARD_CORNER_PER_WIDTH,
        cursor: EDIT_CURSOR,
      }}
      type="button"
    >
      <CardFace
        blank={card.blank}
        clued={card.clued}
        clueMarker={props.clueMarkers.get(card.order)}
        clueMarkerHidden={props.previewing}
        colorblindMode={props.colorblindMode}
        critical={card.critical}
        doubleDiscard={card.doubleDiscard}
        hidden={card.hidden}
        identityFromNote={card.identityFromNote}
        inHand
        invertedChop={card.invertedChop}
        note={props.notes.notesHtml.has(card.order)}
        noteBorder={card.noteBorder}
        noteMarks={card.noteMarks}
        noteUnread={props.notes.unreadNotes.has(card.order)}
        pips={card.pips}
        previewMarker={props.previewMarkers.get(card.order)}
        raiseClued
        rank={card.rank}
        reducedMotion={props.reducedMotion}
        showPossibleCards={props.showPossibleCards}
        stackDirection={card.stackDirection}
        suitIndex={card.suitIndex}
        trash={card.trash}
        trashIcon={card.trashIcon}
        variant={props.variant}
        width={props.cardWidth}
      />
    </button>
  );
}

/** A card in a hand, as its seat and the screen's mode show it. */
function HandCard({
  card,
  slot,
  seat,
  editing,
  touched,
  props,
}: {
  readonly card: CardView;
  /** The card's slot, counted from 1 at the newest card. */
  readonly slot: number;
  readonly seat: Seat;
  readonly editing: boolean;
  /** Whether a finger holds the card (see `getCardUnder`). */
  readonly touched: boolean;
  readonly props: HandsProps;
}): React.JSX.Element {
  // The hand is drawn from the chop, on the right, so the place counts from there. When a hand gets
  // shorter without a new card, its newer cards slide right, and they move only when their place
  // changes.
  const place = `${HAND_PLACE_PREFIX}${seat.playerIndex}-${seat.cards.length - slot}`;
  if (editing) {
    return (
      <EditableCard
        card={card}

        place={place}
        props={props}
      />
    );
  }

  if (seat.you || seat.acting) {
    return (
      <OwnCard
        card={card}
        drawnCardsShown={seat.drawnCardsShown}
        movable={
          props.canMoveCards
          && seat.acting
          && props.movableCards.has(card.order)
        }
        place={place}
        props={props}
        slot={slot}
        touched={touched}
        view={seat.view}
      />
    );
  }

  const label = describeCard(props.variant, card.suitIndex, card.rank);
  const face = (
    <CardFace
      blank={card.blank}
      clued={card.clued}
      clueMarker={props.clueMarkers.get(card.order)}
      clueMarkerHidden={props.previewing}
      colorblindMode={props.colorblindMode}
      critical={card.critical}
      doubleDiscard={card.doubleDiscard}
      hidden={card.hidden}
      highlighted={props.touchedCards.has(card.order)}
      identityFromNote={card.identityFromNote}
      inHand
      invertedChop={card.invertedChop}
      note={props.notes.notesHtml.has(card.order)}
      noteBorder={card.noteBorder}
      noteMarks={card.noteMarks}
      noteUnread={props.notes.unreadNotes.has(card.order)}
      openPossibleCards={touched && props.showPossibleCards}
      pips={card.pips}
      previewMarker={props.previewMarkers.get(card.order)}
      raiseClued
      rank={card.rank}
      reducedMotion={props.reducedMotion}
      showPossibleCards={props.showPossibleCards && !props.fingerHold}
      stackDirection={card.stackDirection}
      suitIndex={card.suitIndex}
      trash={card.trash}
      trashIcon={card.trashIcon}
      variant={props.variant}
      width={props.cardWidth}
    />
  );
  return (
    <TappableCard
      label={label}
      order={card.order}
      overlay={
        <ViewFade
          drawnCardsShown={seat.drawnCardsShown}
          face={face}
          note={getFaceNote(card.order, props)}
          reducedMotion={props.reducedMotion}
          view={seat.view}
        />
      }
      place={place}
      props={props}
    >
      {face}
    </TappableCard>
  );
}

/** Whether the change that `ViewFade` plays fades as a tooltip opens, instead of as it closes. */
function getFadeOpens(
  previous: { readonly view: HandView; readonly drawnCardsShown: boolean },
  view: HandView,
  drawnCardsShown: boolean,
): boolean {
  if (previous.view !== view) {
    return view === "player";
  }
  if (previous.drawnCardsShown !== drawnCardsShown) {
    return drawnCardsShown;
  }
  return true;
}

/** A face that fades out over a card, and the opacity that it starts from. */
interface FadingFace {
  readonly face: React.ReactElement<CardFaceProps>;
  readonly from: number;

  /** Whether the hand starts to show only its player's view, which fades as a tooltip opens. */
  readonly opening: boolean;
}

/**
 * When a hand changes how it shows its cards (see `HandView`), a hypothetical shows or hides the
 * cards that its players draw, or a card's note changes, each card changes in place: its face from
 * before covers the new face and fades out, as fast as a tooltip opens or closes. A new turn
 * changes the cards at once, since it shows what happened. When the view changes back during the
 * fade, the new fade starts from the image on the screen, so that the card does not jump.
 */
function ViewFade({
  face,
  view,
  drawnCardsShown,
  note,
  reducedMotion,
}: {
  readonly face: React.ReactElement<CardFaceProps>;
  readonly view: HandView;
  readonly drawnCardsShown: boolean;

  /**
   * The card's note (see `getFaceNote`), which can change how the card looks, such as a "blank"
   * note.
   */
  readonly note: string | undefined;
  readonly reducedMotion: boolean;
}): React.JSX.Element | undefined {
  const last = useRef({
    face,
    view,
    drawnCardsShown,
    note,
  });
  const [fading, setFading] = useState<FadingFace>();
  const fadeRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const previous = last.current;
    last.current = {
      face,
      view,
      drawnCardsShown,
      note,
    };
    if (
      previous.view === view
      && previous.drawnCardsShown === drawnCardsShown
      && previous.note === note
    ) {
      return;
    }
    if (reducedMotion) {
      setFading(undefined);
      return;
    }
    // The old fade covers the face that now shows again with what is left of its opacity, so the
    // new fade covers the other face with the rest.
    const element = fadeRef.current;
    const shown =
      element === null ? 0 : Number(getComputedStyle(element).opacity);
    setFading({
      face: previous.face,
      from: 1 - shown,
      // Showing the drawn cards fades as a tooltip opens, and hiding them as it closes. A new note
      // fades in as a tooltip opens.
      opening: getFadeOpens(previous, view, drawnCardsShown),
    });
  }, [face, view, drawnCardsShown, note, reducedMotion]);

  useLayoutEffect(() => {
    const element = fadeRef.current;
    if (fading === undefined || element === null) {
      return undefined;
    }
    const animation = element.animate(
      [{ opacity: fading.from }, { opacity: 0 }],
      {
        duration: fading.opening
          ? OPEN_DURATION_IN_MILLISECONDS
          : CLOSE_DURATION_IN_MILLISECONDS,
        easing: fading.opening ? "ease-out" : "ease-in",
        fill: "forwards",
      },
    );
    animation.onfinish = () => {
      setFading(undefined);
    };
    return () => {
      animation.cancel();
    };
  }, [fading]);

  if (fading === undefined) {
    return undefined;
  }

  // The copy has no bubble of possible cards, so that the card does not open a second one.
  return (
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:top-0 tw:left-0"
      inert
      ref={fadeRef}
    >
      {cloneElement(fading.face, {
        openPossibleCards: false,
        showPossibleCards: false,
      })}
    </div>
  );
}

/**
 * The card of a hand under a point, such as a finger, if any. A bubble or a tooltip over the card
 * does not hide it.
 */
function getCardUnder(
  cards: HTMLElement,
  x: number,
  y: number,
): CardOrder | undefined {
  for (const element of cards.ownerDocument.elementsFromPoint(x, y)) {
    const card = element.closest<HTMLElement>("[data-card-order]");
    if (card !== null && cards.contains(card)) {
      return Number(card.dataset["cardOrder"]) as CardOrder;
    }
  }
  return undefined;
}

/**
 * Keeps the name in the middle of the hand when the H-Group warning is under it. Every hand keeps
 * room for the warning below the name, so that the hand does not change size when the warning comes
 * or goes. Without the warning, the name moves down by half of that room, so that it is in the
 * middle. With the warning, the name and the warning are in the middle together. The name slides
 * between the two places, and the clue rail follows it (see `isNameSliding`).
 */
function useNameSlide(
  warningShown: boolean,
  reducedMotion: boolean,
): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  const lastWarningShown = useRef<boolean>(undefined);

  // It measures the room on every render, since it changes with the size of the text.
  useLayoutEffect(() => {
    const column = ref.current;
    if (column === null) {
      return;
    }
    const warnings = column.querySelector<HTMLElement>("[data-turn-warnings]");
    const offset =
      warnings === null || warningShown
        ? 0
        : (warnings.offsetHeight + NAME_COLUMN_GAP) / 2;
    const slides =
      !reducedMotion
      && lastWarningShown.current !== undefined
      && lastWarningShown.current !== warningShown;
    lastWarningShown.current = warningShown;

    // Only the name and the clock move. The hidden warning then does not stick out of the hand, and
    // the clue button beside the name stays in the middle of the hand. When the warning shows, the
    // name slides up to it.
    const transform = offset === 0 ? "" : `translateY(${offset}px)`;
    for (const child of column.querySelectorAll<HTMLElement>(
      ":scope > [data-name-slide]",
    )) {
      if (child.style.transform === transform) {
        continue;
      }

      // It is a CSS transition, so that the clue rail can find it.
      child.style.transition = slides
        ? `transform ${SLIDE.duration}ms ${SLIDE.easing}`
        : "";
      child.style.transform = transform;
    }
  });

  return ref;
}

/** Returns whether a name in the hands slides (see `useNameSlide`). */
function isNameSliding(hands: Element): boolean {
  return hands
    .getAnimations({ subtree: true })
    .some(
      (animation) =>
        animation instanceof CSSTransition
        && animation.transitionProperty === "transform"
        && animation.effect instanceof KeyframeEffect
        && animation.effect.target?.hasAttribute("data-name-slide") === true,
    );
}

function Hand({
  seat,
  props,
}: {
  readonly seat: Seat;
  readonly props: HandsProps;
}): React.JSX.Element {
  const editing = props.onEditCard !== undefined;
  const canClueSeat = props.canChooseClueTarget && !seat.acting && !editing;
  const chosen = canClueSeat && props.clueTarget === seat.playerIndex;
  const menuAppeared = useAppeared(chosen);
  const hGroupLevel = useAppSelector((state) =>
    selectHGroupLevel(state, seat.name),
  );
  const nameTooltip = [
    `Click to show the actions of <strong>${escapeHtml(seat.name)}</strong>.`,
    ...(hGroupLevel === undefined ? [] : [getHGroupLevelTooltip(hGroupLevel)]),
  ].join("<br>");

  let boxClass =
    "tw:bg-black/12 tw:inset-ring-1 tw:inset-ring-game-raised tw:inset-shadow-[0_2px_6px_rgb(0_0_0/35%)]";
  if (seat.active) {
    boxClass = "tw:bg-game-turn/10 tw:inset-ring-3 tw:inset-ring-game-turn";
  } else if (seat.you) {
    boxClass = "tw:bg-game-zone tw:inset-ring-1 tw:inset-ring-game-line";
  }

  // Holding the pointer down on a player's cards shows their view of them until it lifts, as on the
  // classic screen. A long touch does it too. On the viewer's own hand, it shows the hand without
  // the viewer's notes. While editing cards, a press picks the card to change instead.
  const empathyHold = !editing && !props.speedrunClicks;
  const heldRef = useRef(false);
  // A touch has no hover, so the hand follows the finger that holds it: the card under the finger
  // opens its bubble of possible cards and shows its notes.
  const [touchedCard, setTouchedCard] = useState<CardOrder>();
  const cardsRef = useRef<HTMLDivElement>(null);
  function touchCard(event: React.PointerEvent) {
    if (event.pointerType === "touch" && cardsRef.current !== null) {
      setTouchedCard(
        getCardUnder(cardsRef.current, event.clientX, event.clientY),
      );
    }
  }

  function endHold() {
    setTouchedCard(undefined);
    if (!heldRef.current) {
      return;
    }

    heldRef.current = false;
    props.onHoldEmpathy(undefined);
  }

  // A window that loses the focus never gets the release of the pointer. The screen ends the hold
  // then (see "GameScreen.tsx"), and the hand forgets it too.
  useEffect(() => {
    function onBlur() {
      heldRef.current = false;
      setTouchedCard(undefined);
    }
    globalThis.addEventListener("blur", onBlur);
    return () => {
      globalThis.removeEventListener("blur", onBlur);
    };
  }, []);
  // The player who gave the clue on the turn that shows has a ring around their name, where the
  // clue's rail starts. A played or discarded card names its player on its own tab instead.
  const isRinged = props.shownClue?.giver === seat.playerIndex;

  // In the phone layout, there is no room to the right of the hand for the clue button. With the
  // name beside the cards, the name column keeps room for it below the name (see
  // `CLUE_BUTTON_COLUMN_HEIGHT`) or to the right of it (see `CLUE_BUTTON_COLUMN_WIDTH`). With the
  // name above the cards, it goes at the right end of the name's row, as tall as the name.
  const buttonInColumn = props.stacked && props.nameColumnWidth !== undefined;
  const buttonBelowName = buttonInColumn && !props.clueButtonBesideName;
  const buttonBesideName = buttonInColumn && props.clueButtonBesideName;
  let buttonPlacement: ClueButtonPlacement = "right";
  if (buttonBelowName) {
    buttonPlacement = "belowName";
  } else if (buttonBesideName) {
    buttonPlacement = "besideName";
  } else if (props.stacked) {
    buttonPlacement = "nameRow";
  } else if (
    props.clueBelowLowestHand
    && props.seats.at(-1)?.playerIndex === seat.playerIndex
  ) {
    buttonPlacement = "belowHand";
  }
  // Below the name, the clue button's room and the warning take turns: the warning is on the
  // current player's hand, and the buttons are on the other hands.
  const turnWarningShown = seat.turnWarnings && seat.turnWarning !== undefined;
  const turnWarningTag = seat.turnWarnings
    && (!buttonBelowName || turnWarningShown) && (
      <TurnWarningTag
        doubleDiscardText={seat.doubleDiscardText}
        name={seat.name}
        underName={props.nameColumnWidth !== undefined}
        warning={seat.turnWarning}
      />
    );
  const nameColumnRef = useNameSlide(turnWarningShown, props.reducedMotion);
  const showClueButton =
    (canClueSeat || (props.cluesSpent && !seat.acting && !editing))
    && !chosen
    && !props.holdingCard;
  const clueButtonAppeared = useAppeared(showClueButton);
  const clueButton = showClueButton && (
    <ClueButton
      cluesSpent={!canClueSeat}
      fadesIn={clueButtonAppeared}
      name={seat.name}
      onOpen={() => {
        props.onChooseClueTarget(seat.playerIndex);
      }}
      placement={buttonPlacement}
      reducedMotion={props.reducedMotion}
    />
  );

  return (
    <div
      aria-label={`${seat.name}'s hand`}
      className={`tw:relative tw:flex tw:rounded-game-panel tw:px-[16px] ${
        props.nameColumnWidth === undefined
          ? "tw:flex-col tw:items-start"
          : "tw:items-center"
      } ${boxClass}`}
      data-hand={seat.playerIndex}
      role="group"
      // With the name above the cards, the gap leaves room for the clue tokens, so that they do not
      // cover the name.
      style={{
        paddingTop: getHandBoxTopPadding(props.cardWidth),
        paddingBottom: HAND_BOX_BOTTOM_PADDING,
        gap:
          props.nameColumnWidth === undefined
            ? props.cardWidth * CLUE_TOKEN_REACH_PER_WIDTH
            : NAME_GAP,
      }}
    >
      {/* The layer stays when the viewer can no longer give a clue, such as after they give one,
          so that it fades as the menu slides back. */}
      <ClueHandLayer reducedMotion={props.reducedMotion} shown={chosen} />
      {/* Beside the cards, the clock goes under the name, so that it does not take width from the
          name. Above the cards, it goes after the name, so that it does not take height from the
          cards. It is positioned, as are the cards, so that both are drawn over the layer behind
          them. */}
      <div
        className={`tw:relative tw:flex tw:max-w-full tw:shrink-0 ${
          props.nameColumnWidth === undefined
            ? "tw:items-center tw:gap-3 tw:self-stretch"
            : "tw:flex-col tw:items-start"
        }`}
        ref={nameColumnRef}
        style={{
          width: props.nameColumnWidth,
          ...(props.nameColumnWidth !== undefined && { gap: NAME_COLUMN_GAP }),
          paddingRight: buttonBesideName ? CLUE_BUTTON_COLUMN_WIDTH : undefined,
          ...(buttonBelowName && {
            alignSelf: "stretch",
            justifyContent: "center",
            marginTop:
              HAND_BOX_BOTTOM_PADDING - getHandBoxTopPadding(props.cardWidth),
          }),
        }}
      >
        {buttonBesideName && clueButton}
        <div
          className="tw:relative tw:flex tw:max-w-full tw:min-w-0"
          data-name-slide
        >
          {/* The name of the player who gave the clue on the turn that shows keeps a ring, where the
            clue rail starts. A click on the name lists the player's actions. */}
          <button
            aria-haspopup="dialog"
            className={`tw:relative tw:inline-flex tw:max-w-full tw:min-w-0 tw:cursor-pointer tw:rounded-full tw:border-0 tw:bg-transparent tw:p-0 tw:text-[length:inherit] tw:text-inherit ${MENU_BUTTON_CLASS} tw:group/name`}
            data-name-chip={seat.playerIndex}
            onClick={() => {
              props.onShowPlayerLog(seat.playerIndex);
            }}
            ref={tooltipRefHtml(nameTooltip)}
            type="button"
          >
            {isRinged && (
              // The ring is a layer of its own, so that it fades out with the clue's rail while the
              // viewer chooses a clue.
              <span
                aria-hidden="true"
                className="tw:pointer-events-none tw:absolute tw:inset-0 tw:rounded-[inherit]"
                style={{
                  boxShadow: `0 0 0 ${CLUE_RING_WIDTH}px ${CLUE_RAIL_COLOR}, 0 0 0 ${
                    CLUE_RING_WIDTH + CLUE_EDGE_WIDTH
                  }px ${CLUE_EDGE_COLOR}`,
                  ...getPreviewFadeStyle(props),
                }}
              />
            )}
            <NameChip seat={seat} />
          </button>
        </div>
        {buttonBelowName && !turnWarningShown && (
          <ClueButtonSlot>{clueButton}</ClueButtonSlot>
        )}
        <PlayerClock
          onPause={props.onPause}
          pauseAction={seat.you ? props.pauseAction : undefined}
          pauseSent={props.pauseSent}
          reducedMotion={props.reducedMotion}
          seat={seat}
          underName={props.nameColumnWidth !== undefined}
        />
        {turnWarningTag}
        {/* The button is at the right end of the row, above the last card. Every hand keeps room
            for it, so that a long name is drawn smaller in every hand alike. */}
        {buttonPlacement === "nameRow" && (
          <div className="tw:relative tw:ml-auto tw:aspect-[2/1] tw:shrink-0 tw:self-stretch">
            {clueButton}
          </div>
        )}
      </div>
      {/* A finger that moves sideways on the cards stays with them, so that it can move from card to
          card. Otherwise, the browser takes it to scroll the page, which ends the hold, or to go
          back to the previous page. In the phone layout, it can still scroll the hands up and
          down. */}
      <div
        className="tw:relative tw:flex tw:touch-none tw:phone:touch-pan-y"
        data-hand-cards
        onContextMenu={(event) => {
          if (empathyHold) {
            event.preventDefault();
          }
        }}
        onPointerCancel={endHold}
        onPointerDown={(event) => {
          // A click with Ctrl, Shift, Alt, or Meta does something else, such as Ctrl + click
          // editing the note, so it does not show the view. Neither does a click in a card's note
          // box or note popup, which are inside the hand. A press on the popup's button would
          // otherwise open the bubble and the note of the card under it, which cover the button. On
          // an iPhone, the tap then does not press the button.
          if (
            !empathyHold
            || event.button !== 0
            || (event.target instanceof Element
              && event.target.closest('[data-note-editor], [role="menu"]')
                !== null)
            || event.ctrlKey
            || event.shiftKey
            || event.altKey
            || event.metaKey
          ) {
            return;
          }
          heldRef.current = true;
          props.onHoldEmpathy(seat.playerIndex, event.pointerType === "touch");
          touchCard(event);
        }}
        onPointerLeave={endHold}
        onPointerMove={(event) => {
          if (heldRef.current) {
            touchCard(event);
          }
        }}
        onPointerUp={endHold}
        ref={cardsRef}
        style={{
          gap: CARD_GAP,
          minWidth: getFullHandCardsWidth(props.cardWidth, props.cardsPerHand),
          // The chop is the last card, on the right.
          justifyContent: "flex-end",
          cursor: empathyHold ? EMPATHY_CURSOR : undefined,
        }}
      >
        {seat.cards.map((card, i) => (
          <CardNote
            key={card.order}
            notes={props.notes}
            order={card.order}
            possibleCards={
              props.showPossibleCards && card.pips?.bubble !== undefined
            }
            tapOpens={editing}
            // A card that the finger drags shows no notes.
            touched={
              touchedCard === card.order && props.draggedCard === undefined
            }
          >
            <HandCard
              card={card}
              editing={editing}
              props={props}
              seat={seat}
              slot={i + 1}
              touched={touchedCard === card.order}
            />
          </CardNote>
        ))}
      </div>
      {props.emptyClueTarget === seat.playerIndex && (
        // A badge on the top edge of the hand, where the markers would be.
        <span
          aria-hidden={props.previewing ? true : undefined}
          className={`tw:absolute tw:top-0 tw:left-1/2 tw:-translate-x-1/2 tw:-translate-y-1/2 tw:rounded-game-control tw:bg-clue tw:px-2.5 tw:py-1 tw:text-sm tw:font-bold tw:whitespace-nowrap tw:text-card-ink tw:shadow-md tw:ring-2 tw:ring-card-ink ${props.previewing ? "tw:invisible" : ""}`}
          data-clue-empty
          style={getPreviewFadeStyle(props)}
        >
          The clue touched no cards.
        </span>
      )}
      {props.sendingClueTarget === seat.playerIndex && (
        <SendingMark
          label="Sending your clue"
          labelEdge="top"
          radius={HAND_BOX_RADIUS}
          reducedMotion={props.reducedMotion}
        />
      )}
      {(buttonPlacement === "right" || buttonPlacement === "belowHand")
        && clueButton}
      {chosen && props.clueMenu?.(menuAppeared)}
    </div>
  );
}

/**
 * Every hand, one row each: the viewer's own first, then the others in the order that they play.
 * Every row is as wide as the widest, so that their right edges line up when the hands have
 * different numbers of cards, such as after the deck runs out.
 */
export function Hands(props: HandsProps): React.JSX.Element {
  return (
    <section
      aria-hidden={props.hidden === true ? true : undefined}
      aria-label="Hands"
      className={`tw:relative tw:flex tw:flex-col tw:items-stretch tw:justify-center tw:self-center ${props.hidden === true ? "tw:invisible" : ""}`}
      style={
        props.hidden === true && !props.reducedMotion
          ? {
              transition: `visibility 0s linear ${OPEN_DURATION_IN_MILLISECONDS}ms`,
            }
          : undefined
      }
    >
      {props.seats.map((seat) => (
        <Hand key={seat.playerIndex} props={props} seat={seat} />
      ))}
      {props.shownClue !== undefined && (
        <ClueRail
          fadeStyle={getPreviewFadeStyle(props)}
          giver={props.shownClue.giver}
          marker={props.shownClue.marker}
          target={props.shownClue.target}
          tokenSize={Math.min(
            getClueTokenSize(props.cardWidth),
            props.stacked
              ? CLUE_RAIL_PHONE_TOKEN_MAX_SIZE
              : CLUE_RAIL_TOKEN_MAX_SIZE,
          )}
        />
      )}
    </section>
  );
}
