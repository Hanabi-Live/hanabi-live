// The deck on the table, and the result of the game that takes its place when the game ends.

import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { CARD_BACK_STYLE } from "@hanabi-live/client-core/cardBack.ts";
import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getOpacityTransition } from "@hanabi-live/client-core/FadeLayer.tsx";
import { CLOSE_DURATION_IN_MILLISECONDS } from "@hanabi-live/client-core/Tooltip.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import type { EndCondition, Variant } from "@hanabi-live/game";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameEnd } from "../gameEnd.ts";
import { getGameEndTooltipHtml } from "../gameEnd.ts";
import { PACE_HIGH_RISK_COLOR } from "../paceRiskColor.ts";
import { CardFace } from "./Card.tsx";
import { isDragClick } from "./cardClicks.ts";
import { useCloseOnOutsideClick } from "./hooks.ts";
import { Menu } from "./Menu.tsx";
import { pulseWarning, useAppeared, useEntrance } from "./motion.ts";
import { PossibleCardsBubble } from "./PossibleCards.tsx";
import type { DeckEmpathy } from "./SharedCards.tsx";
import { MENU_ICON_CLASS, MENU_ICON_ITEM_CLASS } from "./surfaces.ts";

/**
 * How far each card under the top of the deck shows below and to the right of the card above it, in
 * CSS pixels.
 */
const DECK_EDGE_OFFSET = 2;

/** The opacity of the deck's top card while the player holds it. */
const HELD_DECK_OPACITY = 0.3;

/**
 * How many card edges show under the top of the deck, by the cards left: the most at the start,
 * fewer as it runs low, and none for the last card. Each entry is the fewest cards for its edges.
 */
const DECK_EDGES = [
  {
    minCards: 20,
    edges: 3,
  },
  {
    minCards: 8,
    edges: 2,
  },
  {
    minCards: 2,
    edges: 1,
  },
] as const;

/** The most room that the edges under the top of the deck take, below and to the right of it. */
export const DECK_PILE_DEPTH = DECK_EDGES[0].edges * DECK_EDGE_OFFSET;

function getDeckEdges(cardsInDeck: number): number {
  return DECK_EDGES.find((entry) => cardsInDeck >= entry.minCards)?.edges ?? 0;
}

/** The back of one card, such as the last card of the deck while the player holds it. */
export function CardBack({
  width,
}: {
  readonly width: number;
}): React.JSX.Element {
  return (
    <div
      className="tw:box-border tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80"
      style={{
        ...CARD_BACK_STYLE,
        width,
        height: width * CARD_HEIGHT_PER_WIDTH,
        borderRadius: width * CARD_CORNER_PER_WIDTH,
      }}
    />
  );
}

/** The size of the count of cards in the deck, in card widths. */
const CARDS_LEFT_SIZE = 0.5;

/**
 * The size of the empty count of cards and of the turns left on the empty deck, and of their
 * captions, in card widths.
 */
const EMPTY_CARDS_LEFT_SIZE = 0.3;
const TURNS_LEFT_SIZE = 0.4;
const TURNS_LEFT_CAPTION_SIZE = 0.17;

/**
 * How the player plays the last card of the deck, when the "Bottom-Deck Blind Plays" option allows
 * it on their turn.
 */
interface DeckPlay {
  /** Whether the player holds the card, so that it is not on the deck. */
  readonly held: boolean;

  /** Whether the menu that plays the card is open. */
  readonly menuOpen: boolean;

  /**
   * Whether the card can be discarded now, or `undefined` when it cannot be discarded at all. Only
   * an inverted suit, which plays when it is discarded, can be.
   */
  readonly canDiscard: boolean | undefined;

  /** Starts to drag the card. A tap opens the menu instead (`onTap`). */
  readonly onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onTap: () => void;
  readonly onCloseMenu: () => void;
  readonly onPlay: () => void;
  readonly onDiscard: () => void;
}

export interface DeckProps {
  readonly cardsInDeck: number;

  /**
   * The turns left in the game once the deck is empty, or `undefined` if the game has no final
   * round (as in "All or Nothing").
   */
  readonly turnsLeft: number | undefined;

  /** Whether the game has the "Bottom-Deck Blind Plays" option. */
  readonly deckPlays: boolean;

  /** How the player plays the last card of the deck, when they can. */
  readonly play: DeckPlay | undefined;

  /**
   * Which cards can still be in the deck, while the deck shows them, or `undefined` while it shows
   * its back.
   */
  readonly empathy: DeckEmpathy | undefined;

  /**
   * The viewer holds the pointer down on the deck to see which cards can still be in it, or lets
   * go.
   */
  readonly onHoldEmpathy: (held: boolean) => void;

  /** Whether the deck shows its bubble of possible cards while it shows them. */
  readonly showPossibleCards: boolean;

  /** The width of a card in a hand, so that the deck's bubble of possible cards is as large. */
  readonly handCardWidth: number;
  readonly colorblindMode: boolean;
  readonly variant: Variant;
}

/**
 * The tooltip of the deck, as HTML: the cards or turns left, and what the player can do with it.
 */
function getDeckTooltip(
  cardsInDeck: number,
  turnsLeft: number | undefined,
  deckPlays: boolean,
  play: DeckPlay | undefined,
): string {
  const lines: string[] = [];
  if (cardsInDeck > 0) {
    lines.push(
      `<strong>${cardsInDeck}</strong> ${cardsInDeck === 1 ? "card" : "cards"} left in the deck.`,
    );
  } else if (turnsLeft === undefined) {
    lines.push("The deck is empty.");
  } else {
    lines.push(
      `The deck is empty. <strong>${turnsLeft}</strong> ${turnsLeft === 1 ? "turn" : "turns"} left, then the game ends.`,
    );
  }

  if (deckPlays) {
    lines.push(
      "Bottom-Deck Blind Plays: the player who would draw the last card can play it from the deck instead.",
    );
  }
  if (play !== undefined) {
    lines.push(
      "Drag the deck to the play stacks, or tap it, to play its last card.",
    );
  } else if (cardsInDeck > 0) {
    lines.push(
      "Hold the mouse button down on the deck to see which cards can still be in it.",
    );
  }

  // The tooltip is narrow, so that its lines wrap as in a paragraph.
  return `<div class="tw:max-w-80">${lines.join("<br>")}</div>`;
}

/**
 * The deck: a pile of face-down cards with the number left on top, which gets thinner as it runs
 * low. Once it is empty, it is an empty slot, like an empty play stack, that shows 0 cards and the
 * turns left in the game, as on the classic screen.
 *
 * Held down, it shows which cards can still be in it. When the player can play its last card, it
 * glows in the color of the player's turn, and the player drags it to the play stacks.
 */
function Deck({
  cardsInDeck,
  turnsLeft,
  deckPlays,
  play,
  empathy,
  onHoldEmpathy,
  showPossibleCards,
  handCardWidth,
  colorblindMode,
  variant,
  cardWidth,
}: DeckProps & { readonly cardWidth: number }): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const edges = getDeckEdges(cardsInDeck);
  const empty = cardsInDeck === 0;
  // Whoever draws the last card starts the final round, so the last card stands out: its count and
  // caption are orange, an orange line runs inside its edge, and they pulse once when the deck gets
  // down to it. The line is inside the card, and the pulse ends, so that they do not look like the
  // glow around the card that the player can play with "Bottom-Deck Blind Plays". When the deck
  // runs out, the turns left pulse once in the same way, since the final round starts. A game
  // without a final round pulses its 0 instead.
  const lastCard = cardsInDeck === 1;
  const faceRef = useRef<HTMLSpanElement>(null);
  const lastCardsInDeck = useRef(cardsInDeck);
  useEffect(() => {
    const before = lastCardsInDeck.current;
    lastCardsInDeck.current = cardsInDeck;
    // The pulse is decoration, so "Reduced motion" leaves it out.
    if (reducedMotion || cardsInDeck >= before || cardsInDeck > 1) {
      return;
    }
    pulseWarning(faceRef.current);
  }, [cardsInDeck, reducedMotion]);
  const finalRound = empty && turnsLeft !== undefined;
  const turns = turnsLeft === 1 ? "turn" : "turns";
  const showEmpathy = empathy !== undefined && !empty;
  // The cards that the deck showed last, so that they can fade out over its back when the viewer
  // lets go, as the hands fade (see "Hands.tsx").
  const [shownEmpathy, setShownEmpathy] = useState(empathy);
  if (empathy !== undefined && empathy !== shownEmpathy) {
    setShownEmpathy(empathy);
  }
  // The top card of the deck, which the bubble of possible cards points at while the pointer is
  // over it. The deck tracks the pointer even without a bubble, so that the bubble opens when the
  // viewer holds Space over it, as over a card in a hand.
  const [top, setTop] = useState<HTMLElement>();
  // The top card becomes a button when the player can play it, and a new element replaces the old
  // one. The bubble must point at the new one.
  const topRef = useCallback(
    (element: HTMLElement | null) => {
      if (element !== null && top !== undefined) {
        setTop(element);
      }
    },
    [top],
  );
  const [hovered, setHovered] = useState(false);
  const held = play?.held === true;
  // The glow that says that the player can play the last card fades out when they no longer can,
  // such as when their turn ends. It stays on the page until it has faded out.
  const glowShown = play !== undefined && !held;
  const [glowMounted, setGlowMounted] = useState(glowShown);
  if (glowShown && !glowMounted) {
    setGlowMounted(true);
  } else if (play === undefined && glowMounted && reducedMotion) {
    setGlowMounted(false);
  }
  const glowGoing = play === undefined && glowMounted;
  useEffect(() => {
    if (!glowGoing) {
      return undefined;
    }
    const timeout = setTimeout(() => {
      setGlowMounted(false);
    }, CLOSE_DURATION_IN_MILLISECONDS);
    return () => {
      clearTimeout(timeout);
    };
  }, [glowGoing]);

  // A tap anywhere else closes the menu.
  const menuOpen = play?.menuOpen === true;
  const onCloseMenu = play?.onCloseMenu;
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const setMenuOpen = useCallback(
    (open: boolean) => {
      if (!open) {
        onCloseMenu?.();
      }
    },
    [onCloseMenu],
  );
  useCloseOnOutsideClick(menuOpen, menuContainerRef, setMenuOpen);
  // In the final round, only the border of the empty slot is faint, so that the turns left stand
  // out.
  let emptyStyle = "";
  if (finalRound) {
    emptyStyle = "tw:border-game-line/60";
  } else if (empty) {
    emptyStyle = "tw:border-game-line tw:opacity-60";
  }

  function onPointerEnter(event: React.PointerEvent<HTMLElement>) {
    setTop(event.currentTarget);
    setHovered(true);
  }

  function onPointerLeave() {
    setHovered(false);
    onHoldEmpathy(false);
  }

  const bubble = (
    <PossibleCardsBubble
      anchor={top}
      bubble={empathy?.possibleCards}
      cardWidth={handCardWidth}
      colorblindMode={colorblindMode}
      open={
        showEmpathy
        && showPossibleCards
        && hovered
        && empathy.possibleCards.suits.length > 0
      }
      variant={variant}
    />
  );

  // The face that shows which cards can still be in the deck covers the deck's back and its count.
  // It fades in and out, as fast as a tooltip opens and closes. Only its opacity changes.
  const empathyFace = shownEmpathy !== undefined
    && !empty
    && (showEmpathy || !reducedMotion) && (
      <span
        aria-hidden={showEmpathy ? undefined : true}
        className={`tw:pointer-events-none tw:absolute tw:top-0 tw:left-0 ${showEmpathy ? "tw:opacity-100 tw:starting:opacity-0" : "tw:opacity-0"}`}
        onTransitionEnd={(event) => {
          if (!showEmpathy && event.target === event.currentTarget) {
            setShownEmpathy(undefined);
          }
        }}
        style={{
          transition: reducedMotion
            ? undefined
            : getOpacityTransition(showEmpathy),
        }}
      >
        <CardFace
          colorblindMode={colorblindMode}
          pips={{
            suits: shownEmpathy.possibleSuitIndexes.map((suitIndex) => ({
              suitIndex,
              ruledOutBy: undefined,
              positive: false,
            })),
            ranks: shownEmpathy.possibleRanks.map((rank) => ({
              rank,
              ruledOutBy: undefined,
              positive: false,
            })),
            bubble: undefined,
          }}
          rank={undefined}
          suitIndex={undefined}
          variant={variant}
          width={cardWidth}
        />
      </span>
    );

  let face: React.ReactNode;
  if (finalRound) {
    // The empty count stays on top, so that the turns left below it do not read as cards left. The
    // turns left are smaller than the count of cards, and always have their caption.
    face = (
      <span
        className="tw:flex tw:flex-col tw:items-center tw:leading-none tw:font-extrabold"
        data-deck-count
        style={{ color: PACE_HIGH_RISK_COLOR }}
      >
        <span
          className="tw:flex tw:items-baseline tw:gap-[0.25em] tw:text-game-muted"
          style={{ fontSize: cardWidth * TURNS_LEFT_CAPTION_SIZE }}
        >
          <span style={{ fontSize: cardWidth * EMPTY_CARDS_LEFT_SIZE }}>0</span>
          <span className="tw:font-bold tw:uppercase">cards</span>
        </span>
        <span
          className="tw:mt-[0.25em]"
          ref={faceRef}
          style={{ fontSize: cardWidth * TURNS_LEFT_SIZE }}
        >
          {turnsLeft}
        </span>
        <span
          className="tw:mt-[0.3em] tw:text-center tw:font-bold tw:text-white tw:uppercase"
          style={{ fontSize: cardWidth * TURNS_LEFT_CAPTION_SIZE }}
        >
          {turns}
          <br />
          left
        </span>
      </span>
    );
  } else if (lastCard) {
    face = (
      <span
        className="tw:flex tw:flex-col tw:items-center tw:leading-none tw:font-extrabold"
        ref={faceRef}
        style={{
          color: PACE_HIGH_RISK_COLOR,
          opacity: showEmpathy ? 0 : 1,
          transition: reducedMotion
            ? undefined
            : getOpacityTransition(!showEmpathy),
        }}
      >
        <span data-deck-count style={{ fontSize: cardWidth * CARDS_LEFT_SIZE }}>
          {cardsInDeck}
        </span>
        <span
          className="tw:mt-[0.3em] tw:text-center tw:font-bold tw:uppercase"
          style={{ fontSize: cardWidth * TURNS_LEFT_CAPTION_SIZE }}
        >
          Last
          <br />
          card
        </span>
      </span>
    );
  } else {
    face = (
      <span
        className={`tw:font-extrabold ${empty ? "tw:text-game-muted" : "tw:text-white"}`}
        data-deck-count
        ref={faceRef}
        style={{
          fontSize: cardWidth * CARDS_LEFT_SIZE,
          opacity: showEmpathy ? 0 : 1,
          transition: reducedMotion
            ? undefined
            : getOpacityTransition(!showEmpathy),
        }}
      >
        {cardsInDeck}
      </span>
    );
  }

  const topClass = `tw:absolute tw:top-0 tw:left-0 tw:box-border tw:flex tw:items-center tw:justify-center tw:border-0 tw:p-0 ${
    empty
      ? "tw:border-2 tw:border-dashed"
      : "tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80"
  } ${emptyStyle}`;
  // The top card dims while the player holds it, and comes back if they put it back.
  const topStyle = {
    ...(!empty && CARD_BACK_STYLE),
    ...(lastCard && {
      boxShadow: `inset 0 0 0 3px var(--card-ink), inset 0 0 0 6px ${PACE_HIGH_RISK_COLOR}`,
    }),
    width: cardWidth,
    borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
    height,
    opacity: held ? HELD_DECK_OPACITY : undefined,
    transition: reducedMotion ? undefined : getOpacityTransition(!held),
  };

  return (
    <div
      aria-label={
        finalRound
          ? `0 cards in the deck. ${turnsLeft} ${turns} left. Then the game ends.`
          : `${cardsInDeck} ${cardsInDeck === 1 ? "card" : "cards"} in the deck`
      }
      className="tw:flex tw:flex-col tw:items-center tw:gap-1.5"
      ref={tooltipRefHtml(
        showEmpathy
          ? undefined
          : getDeckTooltip(cardsInDeck, turnsLeft, deckPlays, play),
      )}
      // The tooltip would cover the cards that the deck shows while it is held down.
      role={play === undefined ? "img" : "group"}
    >
      <div
        className="tw:relative"
        ref={menuContainerRef}
        style={{
          width: cardWidth + DECK_PILE_DEPTH,
          height: height + DECK_PILE_DEPTH,
        }}
      >
        {Array.from({ length: edges }, (_, i) => {
          const offset = (edges - i) * DECK_EDGE_OFFSET;
          return (
            <div
              className="tw:absolute tw:ring-1 tw:ring-game-text/80"
              // The cards under the top one only show their edges, so they keep their order.
              key={offset}
              style={{
                ...CARD_BACK_STYLE,
                width: cardWidth,
                borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
                height,
                left: offset,
                top: offset,
              }}
            />
          );
        })}
        {glowMounted && (
          // The glow around the last card says that the player can play it. It pulses, except with
          // "Reduced motion". It fades out while the player holds the card, and back in when they
          // put it back.
          <div
            aria-hidden="true"
            className={`tw:pointer-events-none tw:absolute tw:top-0 tw:left-0 ${glowShown ? "tw:opacity-100 tw:starting:opacity-0" : "tw:opacity-0"}`}
            style={{
              transition: reducedMotion
                ? undefined
                : getOpacityTransition(glowShown),
            }}
          >
            <div
              className={`tw:outline-3 tw:outline-offset-2 tw:outline-game-turn tw:outline-solid tw:shadow-[0_0_14px_4px_var(--game-screen-turn)] ${
                reducedMotion ? "" : "tw:animate-pulse"
              }`}
              style={{
                width: cardWidth,
                height,
                borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
              }}
            />
          </div>
        )}
        {play === undefined ? (
          <div
            className={topClass}
            data-deck
            // Held down, the deck shows which cards can still be in it, as on the classic screen.
            onPointerCancel={() => {
              onHoldEmpathy(false);
            }}
            onPointerDown={(event) => {
              if (
                event.button !== 0
                || event.shiftKey
                || event.altKey
                || event.metaKey
              ) {
                return;
              }
              onHoldEmpathy(true);
            }}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            onPointerUp={() => {
              onHoldEmpathy(false);
            }}
            ref={topRef}
            style={topStyle}
          >
            {face}
            {empathyFace}
            {bubble}
          </div>
        ) : (
          <button
            aria-expanded={play.menuOpen}
            aria-haspopup="menu"
            aria-label="Play the last card of the deck. Drag it to the play stacks, or tap it."
            className={`${topClass} tw:cursor-grab`}
            data-deck
            onClick={(event) => {
              if (!isDragClick(event)) {
                play.onTap();
              }
            }}
            onPointerDown={play.onPointerDown}
            onPointerEnter={onPointerEnter}
            onPointerLeave={onPointerLeave}
            ref={topRef}
            style={{
              ...topStyle,
              // A touch drags the card, so it must not scroll the page.
              touchAction: "none",
            }}
            type="button"
          >
            {face}
            {empathyFace}
            {bubble}
          </button>
        )}
        {play !== undefined && menuOpen && (
          <Menu align="center" className="tw:min-w-40" side="below">
            <button
              className={MENU_ICON_ITEM_CLASS}
              onClick={play.onPlay}
              role="menuitem"
              type="button"
            >
              <i aria-hidden="true" className={`${MENU_ICON_CLASS} fa-play`} />
              Play
            </button>
            {play.canDiscard !== undefined && (
              <button
                className={MENU_ICON_ITEM_CLASS}
                disabled={!play.canDiscard}
                onClick={play.onDiscard}
                role="menuitem"
                type="button"
              >
                <i
                  aria-hidden="true"
                  className={`${MENU_ICON_CLASS} fa-trash-can`}
                />
                Discard
              </button>
            )}
          </Menu>
        )}
      </div>
    </div>
  );
}

/**
 * The icon and the short caption of each way that a game can end. The caption has one or two lines,
 * so that it fits on a card. The tooltip says the rest.
 */
const RESULT_FACES = {
  normal: {
    icon: "fa-flag-checkered",
    caption: ["Finished"],
  },
  strikeout: {
    icon: "fa-bomb",
    caption: ["Strike", "out"],
  },
  timeout: {
    icon: "fa-hourglass-end",
    caption: ["Out of", "time"],
  },
  terminatedByPlayer: {
    icon: "fa-circle-stop",
    caption: ["Ended", "early"],
  },
  terminatedByVote: {
    icon: "fa-check-to-slot",
    caption: ["Ended", "by vote"],
  },
  idleTimeout: {
    icon: "fa-bed",
    caption: ["Idle"],
  },
  allOrNothingFail: {
    icon: "fa-circle-xmark",
    caption: ["Not", "perfect"],
  },
  allOrNothingSoftlock: {
    icon: "fa-lock",
    caption: ["Stuck"],
  },
} as const satisfies Record<
  EndCondition,
  { readonly icon: string; readonly caption: readonly string[] }
>;

/** The size of the icon, in card widths. */
const ICON_SIZE = 0.36;

/** The largest size of the caption, in card widths. */
const CAPTION_MAX_SIZE = 0.2;

/** The widest that the caption can be, in card widths. */
const CAPTION_MAX_WIDTH = 0.86;

/** About how wide a letter of the caption is, in its font size. */
const CAPTION_LETTER_WIDTH = 0.62;

/** How long the card takes to turn over, in milliseconds. */
const FLIP_MILLISECONDS = 400;

/**
 * How the game ended, in the place of the deck, on the turn on which the game ended. It is a card
 * with an icon and a few words, and its tooltip says the rest. It is red when the players lost or
 * did not finish the game, and white when they finished it. It can turn over when it appears, so
 * that the players see that the game is over. It takes the same room as the deck, so that nothing
 * around it moves.
 */
function DeckResult({
  gameEnd,
  cardWidth,
  appeared,
}: {
  readonly gameEnd: GameEnd;
  readonly cardWidth: number;

  /** Whether the game ended while the screen showed, so that the card turns over. */
  readonly appeared: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const height = cardWidth * CARD_HEIGHT_PER_WIDTH;
  const face = RESULT_FACES[gameEnd.endCondition];
  const longestLine = Math.max(...face.caption.map((line) => line.length));
  const captionSize = Math.min(
    cardWidth * CAPTION_MAX_SIZE,
    (cardWidth * CAPTION_MAX_WIDTH) / (longestLine * CAPTION_LETTER_WIDTH),
  );

  const cardRef = useRef<HTMLDivElement>(null);
  useEntrance(cardRef, {
    appeared,
    reducedMotion,
    play: (card) => [
      card.animate(
        [
          { transform: "perspective(600px) rotateY(90deg)" },
          {
            transform: "perspective(600px) rotateY(-8deg) scale(1.08)",
            offset: 0.7,
          },
          { transform: "none" },
        ],
        {
          duration: FLIP_MILLISECONDS,
          easing: "ease-out",
        },
      ),
    ],
  });

  return (
    <div
      aria-label={`Game over: ${gameEnd.summary}`}
      className="tw:flex tw:flex-col tw:items-center tw:gap-1.5"
      ref={tooltipRefHtml(
        `<div class="tw:max-w-80">${getGameEndTooltipHtml(gameEnd)}</div>`,
      )}
      role="img"
    >
      <div
        className="tw:relative"
        style={{
          width: cardWidth + DECK_PILE_DEPTH,
          height: height + DECK_PILE_DEPTH,
        }}
      >
        <div
          className={`tw:absolute tw:top-0 tw:left-0 tw:box-border tw:flex tw:flex-col tw:items-center tw:justify-center tw:leading-none tw:font-extrabold tw:text-card-ink tw:uppercase tw:shadow-[inset_0_0_0_3px_var(--card-ink),inset_0_0_0_4px_rgb(255_255_255/18%)] tw:ring-1 tw:ring-game-text/80 ${
            gameEnd.endCondition === "normal"
              ? "tw:bg-game-text"
              : "tw:bg-game-error"
          }`}
          data-deck
          data-result={gameEnd.endCondition}
          ref={cardRef}
          style={{
            width: cardWidth,
            height,
            borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
          }}
        >
          <i
            aria-hidden="true"
            className={`fas ${face.icon}`}
            style={{ fontSize: cardWidth * ICON_SIZE }}
          />
          <span
            className="tw:mt-[0.5em] tw:text-center tw:whitespace-nowrap"
            style={{ fontSize: captionSize }}
          >
            {face.caption.map((line) => (
              <span className="tw:block" key={line}>
                {line}
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

/** The deck, or the result of the game in its place on the turn on which the game ended. */
export function TableDeck({
  deck,
  cardWidth,
  gameEnd,
}: {
  readonly deck: DeckProps;
  readonly cardWidth: number;

  /** How the game ended, on the turn on which it ended. It takes the place of the deck. */
  readonly gameEnd: GameEnd | undefined;
}): React.JSX.Element {
  // The result turns over only when the game reaches its end on this screen. It does not when the
  // screen opens on the last turn, such as in a replay.
  const resultAppeared = useAppeared(gameEnd !== undefined);

  return gameEnd === undefined ? (
    <Deck {...deck} cardWidth={cardWidth} />
  ) : (
    <DeckResult
      appeared={resultAppeared}
      cardWidth={cardWidth}
      gameEnd={gameEnd}
    />
  );
}
