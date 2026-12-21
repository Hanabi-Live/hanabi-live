import {
  CARD_HEIGHT_PER_WIDTH,
  getCardCornerRadius,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { CardOrder, Suit, Variant } from "@hanabi-live/game";
import { useLayoutEffect, useRef } from "react";
import { getSuitAbbreviations } from "../abbreviations.ts";
import { getSuitDescriptionHtml } from "../suitDescription.ts";
import { shouldShowSuitNames } from "../variantDrawing.ts";
import { CardFace, describeCard } from "./Card.tsx";
import { DualColorTriangles } from "./CardCorner.tsx";
import { HOLE_PLACE, STACK_PLACE_PREFIX } from "./cardMotion.ts";
import type { CardNotes } from "./CardNote.tsx";
import { CardNote } from "./CardNote.tsx";
import { DROP_ZONE_FADE_MILLISECONDS } from "./DropZones.tsx";
import {
  PLAY_AREA_GAP,
  PLAY_STACK_GAP,
  PLAY_STACK_PILE_GAP,
  PLAY_STACKS_PADDING,
} from "./layoutSizes.ts";
import { useFade } from "./motion.ts";
import { getNotedStackBase, getStackBase } from "./tableView.ts";
import type { HoleView, MovedCardLabel, StackView } from "./viewTypes.ts";

/**
 * The width of the label to the left of each play stack that names its suit, in CSS pixels. When
 * the columns stack, the label is under the stack instead, as tall as this.
 */
const SUIT_LABEL_SIZE = 20;

/** The space between a suit label and its play stack, in CSS pixels. */
const SUIT_LABEL_GAP = 4;

/** The variables that place the suit labels (see "SuitLabel"). */
const SUIT_LABEL_VARIABLES = {
  "--suit-label-size": `${SUIT_LABEL_SIZE}px`,
  "--suit-label-gap": `${SUIT_LABEL_GAP}px`,
  "--suit-label-space": `${SUIT_LABEL_SIZE + SUIT_LABEL_GAP}px`,
} as React.CSSProperties;

/**
 * The size of each clue color's swatch in a suit label, in CSS pixels. It holds the color's letter.
 */
const SUIT_LABEL_SWATCH_SIZE = 14;

/**
 * Whether the play stacks have labels that name their suits, as on the classic screen. They show
 * when the suits are hard to tell apart at a glance, such as suits of two colors. The "Up or Down"
 * and "Sudoku" variants have none, as on the classic screen.
 */
function hasSuitLabels(variant: Variant): boolean {
  return shouldShowSuitNames(variant) && !variant.upOrDown && !variant.sudoku;
}

/** Joins color names into a list, such as "Green and Blue". */
const COLOR_LIST_FORMAT = new Intl.ListFormat("en", { type: "conjunction" });

/** The text of a play stack's suit label: the suit, the colors that touch it, and its note. */
function getSuitLabelText(suit: Suit, abbreviation: string): string {
  let text = suit.displayName;
  if (suit.allClueColors) {
    text += ": every color clue touches it.";
  } else if (suit.clueColors.length >= 2) {
    const colors = COLOR_LIST_FORMAT.format(
      suit.clueColors.map((color) => color.name),
    );
    text += `: ${colors} clues touch it.`;
  } else {
    text += ".";
  }
  return `${text} In notes, write "${abbreviation.toLowerCase()}".`;
}

/**
 * The label to the left of a play stack: the letter of the suit in notes and, below it in
 * colorblind mode for a suit that two or more colors touch, a swatch with the letter of each color.
 * Without colorblind mode, the triangles on the stack show the colors. Its tooltip names the suit.
 * When the columns stack, the stacks are a row with no room beside them, so the label is under its
 * stack, with the swatches beside the letter.
 */
function SuitLabel({
  suit,
  abbreviation,
  descriptionHtml,
  colorblindMode,
  showTooltip,
}: {
  readonly suit: Suit;
  readonly abbreviation: string;

  /** The description of the suit, as its play stack's tooltip shows it. */
  readonly descriptionHtml: string;
  readonly colorblindMode: boolean;
  readonly showTooltip: boolean;
}): React.JSX.Element {
  return (
    <div
      aria-label={getSuitLabelText(suit, abbreviation)}
      className="tw:absolute tw:top-1/2 tw:left-0 tw:flex tw:w-(--suit-label-size) tw:-translate-y-1/2 tw:flex-col tw:items-center tw:justify-center tw:gap-[3px] tw:phone:static tw:phone:mt-(--suit-label-gap) tw:phone:h-(--suit-label-size) tw:phone:w-auto tw:phone:translate-y-0 tw:phone:flex-row"
      data-suit-label
      ref={tooltipRefHtml(
        showTooltip
          ? `${descriptionHtml}<div>In notes, write "<strong>${escapeHtml(abbreviation.toLowerCase())}</strong>".</div>`
          : undefined,
      )}
      role="note"
    >
      <span className="tw:text-[19.5px] tw:leading-none tw:font-bold tw:text-game-text">
        {abbreviation}
      </span>
      {colorblindMode
        && suit.clueColors.length >= 2
        && suit.clueColors.map((color) => (
          <span
            className="tw:box-border tw:flex tw:items-center tw:justify-center tw:rounded-[3px] tw:border tw:border-solid tw:border-white/70 tw:text-[9px] tw:leading-none tw:font-extrabold tw:text-white tw:[text-shadow:0_0_2px_black]"
            key={color.name}
            style={{
              width: SUIT_LABEL_SWATCH_SIZE,
              height: SUIT_LABEL_SWATCH_SIZE,
              backgroundColor: color.fillColorblind,
            }}
          >
            {color.abbreviation}
          </span>
        ))}
    </div>
  );
}

/** How much of the suit's color tints an empty play stack, in percent. */
const EMPTY_STACK_TINT_PERCENT = 20;

/**
 * The look of an empty play stack: a soft fill and an edge in its suit's color, so that the
 * fireworks are in color before anyone plays them.
 */
function getEmptyStackStyle(
  suit: Suit,
  colorblindMode: boolean,
): React.CSSProperties {
  const colors = suit.fillColors ?? [
    colorblindMode ? suit.fillColorblind : suit.fill,
  ];
  const tints = colors.map(
    (color) =>
      `color-mix(in srgb, ${color} ${EMPTY_STACK_TINT_PERCENT}%, transparent)`,
  );
  return {
    background:
      tints.length === 1
        ? tints[0]
        : `linear-gradient(135deg, ${tints.join(", ")})`,
    borderColor: colors.length === 1 ? colors[0] : "white",
  };
}

/**
 * The look of a drop target, which changes while the player drags a card. A target that cannot take
 * the card is "unavailable", and "blocked" while the card is over it.
 */
export type ZoneState =
  "idle" | "available" | "hovered" | "unavailable" | "blocked";

export function isRefusing(state: ZoneState): boolean {
  return state === "unavailable" || state === "blocked";
}

interface ZoneLabelProps {
  readonly state: ZoneState;
  readonly text: string;
  readonly unavailableText: string;
}

/**
 * The label of a drop target while the player drags a card. It fades in and out with the dark boxes
 * (see "DropZones.tsx"). While the card is over the target, it is in the color of clues, or red
 * when the target cannot take the card.
 */
export function ZoneLabel(
  props: ZoneLabelProps,
): React.JSX.Element | undefined {
  return props.state === "idle" ? undefined : <ShownZoneLabel {...props} />;
}

function ShownZoneLabel({
  state,
  text,
  unavailableText,
}: ZoneLabelProps): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  // A label shows only while the viewer drags a card.
  useFade(ref, {
    reducedMotion,
    fadesIn: true,
    milliseconds: DROP_ZONE_FADE_MILLISECONDS,
  });
  // The color is a layer that fades in and out. Only its opacity animates, never a color. The text
  // is white on the dark red, as on the clue count's badge with no clues.
  const lit = state === "hovered" || state === "blocked";
  return (
    <span
      className={`tw:pointer-events-none tw:absolute tw:top-1/2 tw:left-1/2 tw:z-20 tw:isolate tw:-translate-1/2 tw:rounded-full tw:border-2 tw:border-black tw:bg-game-text tw:px-3.5 tw:py-1.5 tw:text-center tw:font-bold tw:whitespace-nowrap tw:shadow-lg ${state === "blocked" ? "tw:text-white" : "tw:text-card-ink"}`}
      ref={ref}
    >
      <span
        aria-hidden="true"
        className={`tw:absolute tw:inset-0 tw:-z-10 tw:rounded-[inherit] ${isRefusing(state) ? "tw:bg-critical" : "tw:bg-clue"}`}
        style={{
          opacity: lit ? 1 : 0,
          transition: reducedMotion ? undefined : getOpacityTransition(lit),
        }}
      />
      {isRefusing(state) ? unavailableText : text}
    </span>
  );
}

/**
 * The size of the label on a play stack (see `StackLabel`), as a fraction of the card's width. It
 * shrinks to fit a long label, such as the ranks of a "Sudoku" stack.
 */
const STACK_LABEL_SIZE_PER_WIDTH = 0.22;

/**
 * The label on a play stack that says which way it goes, or which ranks it can start with. It is a
 * dark tag across the bottom of the card, so that it reads on any suit's color, and the stacks keep
 * their size.
 */
function StackLabel({
  text,
  cardWidth,
}: {
  readonly text: string;
  readonly cardWidth: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:pointer-events-none tw:absolute tw:inset-x-[5%] tw:bottom-[5%] tw:z-10 tw:flex tw:justify-center"
      data-stack-label
    >
      <span
        className="tw:flex tw:min-w-0 tw:max-w-full tw:rounded-game-control tw:bg-card-ink/90 tw:px-[0.45em] tw:py-[0.2em] tw:leading-none tw:font-bold tw:text-game-text tw:ring-1 tw:ring-white/30"
        style={{ fontSize: cardWidth * STACK_LABEL_SIZE_PER_WIDTH }}
      >
        <FitText text={text} />
      </span>
    </span>
  );
}

/**
 * The card that a player played or discarded on the last move, with the slot that it left, so that
 * the players see what happened without watching the move again.
 */
export interface MovedCard {
  readonly order: CardOrder;

  /** The card's slot in its holder's hand, where slot 1 is the newest card. */
  readonly slot: number | undefined;

  /** The name of the player who held the card, which the tab shows before the slot. */
  readonly playerName: string | undefined;

  /** What the tab adds after the slot (see `MovedCardLabel`). */
  readonly label: MovedCardLabel | undefined;
}

/** The height of the tab on a moved card, for each CSS pixel of the card's width. */
const SLOT_TAB_HEIGHT_PER_WIDTH = 0.3;

/** The smallest height of the tab, in CSS pixels, so that its text stays readable on a phone. */
const SLOT_TAB_MIN_HEIGHT = 17;

/** The dot between the player's name and the slot on a moved card's tab. */
const MIDDLE_DOT = "\u{B7}";

/** The smallest space between the tab and the side of the window, in CSS pixels. */
const SLOT_TAB_WINDOW_MARGIN = 2;

/**
 * The tab on the top edge of a moved card's outline, which names the player who moved the card and
 * the slot that it left, and says "(misplayed)", "(blind)", or "(clued)" when the move was unusual.
 * It is white like the outline, so that the two read as one shape. The note has its own color, so
 * that it stands out from the slot.
 */
export function SlotTab({
  playerName,
  slot,
  label,
  cardWidth,
}: {
  readonly playerName: string | undefined;
  readonly slot: number;
  readonly label: MovedCardLabel | undefined;
  readonly cardWidth: number;
}): React.JSX.Element {
  const height = Math.max(
    cardWidth * SLOT_TAB_HEIGHT_PER_WIDTH,
    SLOT_TAB_MIN_HEIGHT,
  );

  // The tab can be wider than the card. On a card at the side of the window, such as the first play
  // stack on a phone, it moves sideways so that it stays in the window.
  const tabRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const tab = tabRef.current;
    if (tab === null) {
      return;
    }
    tab.style.marginLeft = "";
    const rect = tab.getBoundingClientRect();
    // The game screen can be scaled, so the shift is in the tab's own pixels.
    const scale = tab.offsetWidth === 0 ? 1 : rect.width / tab.offsetWidth;
    const windowWidth = document.documentElement.clientWidth;
    const overLeft = SLOT_TAB_WINDOW_MARGIN - rect.left;
    const overRight = rect.right - (windowWidth - SLOT_TAB_WINDOW_MARGIN);
    let shift = 0;
    if (overLeft > 0) {
      shift = overLeft;
    } else if (overRight > 0) {
      shift = -overRight;
    }
    if (shift !== 0) {
      tab.style.marginLeft = `${shift / scale}px`;
    }
  });

  return (
    <span
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:left-1/2 tw:z-10 tw:flex tw:-translate-x-1/2 tw:items-center tw:gap-[0.3em] tw:rounded-full tw:bg-white tw:leading-none tw:font-extrabold tw:whitespace-nowrap tw:text-card-ink"
      data-moved-card-marker
      ref={tabRef}
      style={{
        // The tab sits on the outline, which is 4 pixels wide and 4 pixels outside the card.
        top: -6 - height / 2,
        height,
        paddingInline: height * 0.45,
        fontSize: height * 0.62,
      }}
    >
      {playerName !== undefined && (
        <>
          {/* A long name is cut short, so that the tab does not cover much of the cards around it. */}
          <span className="tw:max-w-[7em] tw:truncate tw:py-[0.15em]">
            {playerName}
          </span>
          <span aria-hidden="true" className="tw:opacity-50">
            {MIDDLE_DOT}
          </span>
        </>
      )}
      <span>Slot {slot}</span>
      {label !== undefined && (
        <span
          className={
            label === "misplayed"
              ? "tw:text-moved-card-misplayed"
              : "tw:text-moved-card-notable"
          }
        >
          ({label})
        </span>
      )}
    </span>
  );
}

/**
 * The hole of a "Throw It in a Hole" variant. It does not show: a played card moves to the middle
 * of the play stacks and fades out (see "cardMotion.ts"). It is not drawn over the stacks, since
 * the players write notes on the stacks to track what the hole holds.
 */
function Hole({
  hole,
  variant,
  colorblindMode,
  cardWidth,
}: {
  readonly hole: HoleView;
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly cardWidth: number;
}): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      className="tw:pointer-events-none tw:absolute tw:inset-0 tw:flex tw:items-center tw:justify-center"
    >
      <div
        className="tw:opacity-0"
        data-card-order={hole.topOrder}
        data-card-place={HOLE_PLACE}
        data-play-stack
      >
        <CardFace
          colorblindMode={colorblindMode}
          rank={hole.topRank}
          suitIndex={hole.topSuitIndex}
          variant={variant}
          width={cardWidth}
        />
      </div>
    </div>
  );
}

/**
 * The play stacks, where the player drops a card to play it. In the phone layout, the deck and the
 * table's tokens are in the same row, to the right of the stacks. In the wide layout, the stacks
 * have the full height of the table, and the deck and the tokens are in the right column.
 */
export function PlayArea({
  stacks,
  hole,
  variant,
  colorblindMode,
  cardWidth,
  deck,
  zoneState,
  notes,
  movedCard,
  queueing,
}: {
  readonly stacks: readonly StackView[];

  /** The hole of a "Throw It in a Hole" variant, once a card went into it. */
  readonly hole: HoleView | undefined;
  readonly variant: Variant;
  readonly colorblindMode: boolean;
  readonly cardWidth: number;

  /** The deck and the tokens, in the phone layout (see `TableDeck` and `TableTokens`). */
  readonly deck: React.ReactNode;
  readonly zoneState: ZoneState;
  readonly notes: CardNotes;

  /** The card played on the last move, if it was a play. */
  readonly movedCard: MovedCard | undefined;

  /** Whether a card dropped here is queued, since it is another player's turn. */
  readonly queueing: boolean;
}): React.JSX.Element {
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const suitLabels = hasSuitLabels(variant);
  const dragging = zoneState !== "idle";

  return (
    // In the wide layout, one column of stacks. In the phone layout, the stacks, the deck, and the
    // tokens are one row.
    <div
      className="tw:flex tw:shrink-0 tw:flex-col tw:items-center"
      style={{ gap: PLAY_AREA_GAP }}
    >
      <div
        className="tw:contents tw:phone:flex tw:phone:items-start"
        style={
          {
            gap: PLAY_AREA_GAP,
            "--play-stacks-padding": `${PLAY_STACKS_PADDING}px`,
          } as React.CSSProperties
        }
      >
        <section
          aria-label="Play stacks"
          className="tw:relative tw:flex tw:flex-col tw:items-center tw:self-stretch"
          // The clue rail runs halfway between this box and the hands (see "ClueRail.tsx").
          data-play-stacks
          ref={tooltipRef(dragging ? undefined : "Play stacks")}
          style={{ padding: PLAY_STACKS_PADDING }}
        >
          <div
            className="tw:relative tw:flex tw:flex-col tw:phone:flex-row tw:phone:flex-wrap"
            style={{
              columnGap: PLAY_STACK_GAP,
              rowGap: PLAY_STACK_PILE_GAP,
            }}
          >
            {stacks.map((stack) => {
              const suit = variant.suits[stack.suitIndex];
              const name = suit?.displayName ?? "";
              // As on the classic screen, a play stack describes its suit: its name, and the rules
              // that make it special.
              const descriptionHtml =
                getSuitDescriptionHtml(variant, stack.suitIndex) ?? "";

              // What lies under the top card: the card below it, or else the empty stack. It stays
              // in place while a newly played card moves on top of it.
              const belowRank = stack.belowRank ?? stack.baseRank;
              const below =
                belowRank === undefined ? (
                  <div
                    // The border cuts the triangles of a suit that several colors touch.
                    className="tw:relative tw:box-border tw:flex tw:items-center tw:justify-center tw:overflow-hidden tw:border-2 tw:border-solid tw:border-game-line"
                    style={{
                      width: cardWidth,
                      height,
                      borderRadius: getCardCornerRadius(cardWidth),
                      ...(suit !== undefined
                        && getEmptyStackStyle(suit, colorblindMode)),
                    }}
                  >
                    {suit !== undefined && suit.clueColors.length > 1 && (
                      <DualColorTriangles
                        colorblindMode={colorblindMode}
                        colors={suit.clueColors}
                        width={cardWidth}
                      />
                    )}
                    {suit !== undefined && (
                      <Pip
                        shadow
                        size={cardWidth * 0.6}
                        suit={suit}
                        variant={variant}
                      />
                    )}
                  </div>
                ) : (
                  <CardFace
                    colorblindMode={colorblindMode}
                    // The card under the top card lies on the rest of the stack.
                    pile={Math.max(stack.count - 2, 0)}
                    rank={belowRank}
                    suitIndex={stack.suitIndex}
                    variant={variant}
                    width={cardWidth}
                  />
                );

              const abbreviation =
                getSuitAbbreviations(variant)[stack.suitIndex];
              const topNotesHtml =
                stack.topOrder === undefined
                  ? undefined
                  : notes.notesHtml.get(stack.topOrder);
              const stackBaseOrder = getNotedStackBase(
                variant,
                stack.suitIndex,
              );

              return (
                <div
                  // In a column, the labels have the same space on the right, so that the stacks
                  // stay in line with the deck below them.
                  className={
                    suitLabels
                      ? "tw:relative tw:px-(--suit-label-space) tw:phone:px-0"
                      : undefined
                  }
                  key={stack.suitIndex}
                  style={suitLabels ? SUIT_LABEL_VARIABLES : undefined}
                >
                  <div
                    aria-label={
                      stack.topRank === undefined
                        ? `${name}: nothing played`
                        : describeCard(variant, stack.suitIndex, stack.topRank)
                    }
                    className="tw:relative"
                    // A right-click on an empty stack draws an arrow on its stack base, as on the
                    // classic screen (see "arrowAnchor.ts").
                    data-stack-base-arrow={getStackBase(
                      variant,
                      stack.suitIndex,
                    )}
                    // A misplayed card launches over its stack (see "playMotion.ts").
                    data-stack-slot={stack.suitIndex}
                    ref={tooltipRefHtml(dragging ? undefined : descriptionHtml)}
                    role="img"
                  >
                    {stackBaseOrder === undefined ? (
                      // Alt + right-click changes the stack base in a hypothetical (see
                      // "../cardClicks.ts").
                      <div
                        data-stack-base={getStackBase(variant, stack.suitIndex)}
                      >
                        {below}
                      </div>
                    ) : (
                      <CardNote notes={notes} order={stackBaseOrder}>
                        <div data-stack-base={stackBaseOrder}>{below}</div>
                      </CardNote>
                    )}
                    {stack.topRank !== undefined && (
                      <div
                        // A click on the card shows the turn on which it was played (see
                        // "../cardClicks.ts").
                        className="tw:absolute tw:inset-0 tw:cursor-pointer"
                        data-card-order={stack.topOrder}
                        data-card-place={`${STACK_PLACE_PREFIX}${stack.suitIndex}`}
                        data-play-stack
                      >
                        {stack.topOrder === undefined ? undefined : (
                          <CardNote
                            // The note of the top card comes first, and then the description of its
                            // suit, as on the classic screen. The notes are a block, so one line
                            // break leaves a blank line after them.
                            notes={
                              topNotesHtml === undefined
                                ? notes
                                : {
                                    ...notes,
                                    notesHtml: new Map(notes.notesHtml).set(
                                      stack.topOrder,
                                      `${topNotesHtml}<br>${descriptionHtml}`,
                                    ),
                                  }
                            }
                            order={stack.topOrder}
                          >
                            <CardFace
                              colorblindMode={colorblindMode}
                              note={topNotesHtml !== undefined}
                              noteUnread={notes.unreadNotes.has(stack.topOrder)}
                              pile={stack.count - 1}
                              rank={stack.topRank}
                              suitIndex={stack.suitIndex}
                              variant={variant}
                              width={cardWidth}
                            />
                          </CardNote>
                        )}
                        {movedCard !== undefined
                          && movedCard.order === stack.topOrder && (
                            <span
                              aria-hidden="true"
                              // The outline goes over the stacks next to it.
                              className="tw:pointer-events-none tw:absolute tw:inset-0 tw:z-10 tw:outline-4 tw:outline-offset-4 tw:outline-white tw:outline-solid"
                              data-moved-card-marker
                              style={{
                                borderRadius: getCardCornerRadius(cardWidth),
                              }}
                            />
                          )}
                        {movedCard !== undefined
                          && movedCard.order === stack.topOrder
                          && movedCard.slot !== undefined && (
                            <SlotTab
                              cardWidth={cardWidth}
                              label={movedCard.label}
                              playerName={movedCard.playerName}
                              slot={movedCard.slot}
                            />
                          )}
                      </div>
                    )}
                    {stack.label !== "" && (
                      <StackLabel cardWidth={cardWidth} text={stack.label} />
                    )}
                  </div>
                  {suitLabels
                    && suit !== undefined
                    && abbreviation !== undefined && (
                      <SuitLabel
                        abbreviation={abbreviation}
                        colorblindMode={colorblindMode}
                        descriptionHtml={descriptionHtml}
                        showTooltip={!dragging}
                        suit={suit}
                      />
                    )}
                </div>
              );
            })}
            {hole !== undefined && (
              <Hole
                cardWidth={cardWidth}
                colorblindMode={colorblindMode}
                hole={hole}
                variant={variant}
              />
            )}
          </div>
          <ZoneLabel
            state={zoneState}
            text={queueing ? "Queue Play" : "Play"}
            unavailableText={queueing ? "Queue Play" : "Play"}
          />
        </section>
        {deck}
      </div>
    </div>
  );
}
