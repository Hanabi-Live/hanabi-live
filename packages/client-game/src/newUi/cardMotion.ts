// Moves cards from where they were to where they are when the game advances or the replay steps
// through a turn, as the classic game screen does.

import { getCardCornerRadius } from "@hanabi-live/client-core/cardArt/constants.ts";
import {
  getScreenScale,
  measure,
} from "@hanabi-live/client-core/screenScale.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { CardOrder } from "@hanabi-live/game";
import { MAX_STRIKES } from "@hanabi-live/game";
import { SECOND_IN_MILLISECONDS, clamp } from "complete-common";
import {
  CARD_ANIMATION_LENGTH_SECONDS,
  PLAY_ANIMATION_SECONDS,
} from "../constants.ts";
import type { Point } from "../motion.ts";
import { cubicBezier, rectCenter } from "../motion.ts";
import { LAMP_DIRECTION, SHADOW_COLOR } from "./card3d.ts";
import {
  CARD_MOVE_ANIMATION_ID,
  EASE_OUT_BACK,
  MOVING_CARD_Z_INDEX,
  PLAYED_CARD_Z_INDEX,
  PLAY_EFFECT_ANIMATION_ID,
  addOverlay,
  copyCanvases,
  getAnimationsById,
  getArcHeight,
  getSampleSteps,
  isCardMotion,
  onEnd,
} from "./motion.ts";
import type { Misplay } from "./playMotion.ts";
import { animateMisplay, isShowingPlay } from "./playMotion.ts";

/** How long a card move lasts. */
export const CARD_MOVE_MILLISECONDS =
  CARD_ANIMATION_LENGTH_SECONDS * SECOND_IN_MILLISECONDS;

/**
 * Where each card is, by card order, and where the deck is. The place names the hand and slot, the
 * stack, or the row of the discard pile (from the "data-card-place" attribute). A card moves only
 * when its place changes, and not when the panels around it change size and push it along. The
 * element is kept so that a card that leaves the page can still move back to the deck.
 */
export interface CardPositions {
  readonly cards: ReadonlyMap<CardOrder, CardPosition>;
  readonly deck: CardPosition | undefined;
}

interface CardPosition {
  readonly rect: DOMRect;
  readonly place: string;
  readonly element: HTMLElement;
}

/** What the cards that move on a turn did, so that plays and misplays can show. */
export interface MoveEffects {
  /**
   * Whether this is a game in progress that moved forward one turn. Only then do plays and misplays
   * show in full, as on the classic screen. In a replay, a misplayed card only bounces off its
   * stack.
   */
  readonly live: boolean;

  /** The cards that were misplayed on the turn, by card order. */
  readonly misplays: ReadonlyMap<CardOrder, Misplay>;
}

/** The prefix of the place of a card in a hand (see "data-card-place"). */
export const HAND_PLACE_PREFIX = "hand-";

/** The prefix of the place of the top card of a play stack (see "data-card-place"). */
export const STACK_PLACE_PREFIX = "stack-";

/** The place of the top card in the hole of a "Throw It in a Hole" variant. */
export const HOLE_PLACE = "hole";

/** The place of the deck, which the last card of the deck moves from when it is played. */
const DECK_PLACE = "deck";

/**
 * The control points of the easing of a card's travel from a hand onto the table. The card does not
 * come to rest over its slot: it still moves at about a third of its average speed when it gets
 * there. An easing that ends at rest covers the last few percent of the way slowly, so the card
 * would hover over its slot at its large size.
 */
const PLAY_EASE = [0.5, 0, 0.7, 0.9] as const;

/**
 * How a played or discarded card moves from a hand onto the table. It grows as it leaves the hand,
 * as if it were picked up. It starts from rest, speeds up, and brakes into its slot. When it is
 * centered on its slot, it lands: it shrinks to its size on the table.
 */
export const PLAY_MOTION = {
  /** How fast the card travels, in pixels of the unscaled screen per second. */
  speed: 1120,
  /** The shortest and longest time that the card travels, in seconds. */
  minSeconds: 0.31,
  maxSeconds: 0.69,
  ease: `cubic-bezier(${PLAY_EASE.join(", ")})`,
  growSeconds: 0.12,
  landSeconds: 0.14,
} as const;

/**
 * How a played or discarded card arcs on its way and settles into its slot, as a card that is
 * tossed onto a table does. The arc bows upward. It and the settle are small, so that they show
 * that the card was tossed without taking the eye from where it lands.
 */
const TOSS_ARC = {
  /** How far the middle of the path bows from a straight line, as a share of its length. */
  bow: 0.08,
  /** The most that the path bows, in card widths. */
  maxBowCards: 0.6,
  /**
   * How far a discarded card goes past its slot before it settles back, as a share of the path. A
   * played card stops on its stack, which is a fixed place: it already bounces as it lands (see
   * `PLAY_LOOK`), and a card that also went past its stack would look as if it missed it.
   */
  overshoot: 0.025,
  /** The most that the card goes past its slot, in card widths. */
  maxOvershootCards: 0.08,
  /**
   * How high the card flies at the top of its arc, in card widths. Its shadow drifts away from it,
   * away from the lamp, and comes back under it as it lands.
   */
  height: 1.2,
  /** How dark the shadow of the card in the air is. */
  shadowOpacity: 0.65,
  /** How soft the shadow of the card in the air is: its blur, in card widths. */
  shadowBlur: 0.07,
} as const;

/** How a card looks as it moves from a hand onto the table. */
interface TossLook {
  /** How much the card grows as it leaves the hand, relative to its size there. */
  readonly growScale: number;
  /** How far the card tilts toward where it goes, in degrees. It straightens as it lands. */
  readonly tiltDegrees: number;
  /** The easing of the card's landing. */
  readonly landEasing: string;
}

/** The easing of the travel of a played or discarded card. */
export const playEase = cubicBezier(...PLAY_EASE);

/** How long a played or discarded card travels from one point to another, in seconds. */
export function getTravelSeconds(from: Point, to: Point): number {
  return clamp(
    Math.hypot(from.x - to.x, from.y - to.y) / PLAY_MOTION.speed,
    PLAY_MOTION.minSeconds,
    PLAY_MOTION.maxSeconds,
  );
}

/** A play is the big moment of a turn: the card is held up, and lands with a small bounce. */
const PLAY_LOOK = {
  growScale: 1.2,
  tiltDegrees: 0,
  landEasing: EASE_OUT_BACK,
} as const satisfies TossLook;

/** A discard is routine: the card is tossed aside, and settles flat onto the pile. */
export const DISCARD_LOOK = {
  growScale: 1.08,
  tiltDegrees: 7,
  landEasing: "ease-out",
} as const satisfies TossLook;

/** The style of each raised card at rest, and how many of its moves have not ended. */
const raisedCards = new WeakMap<
  HTMLElement,
  { position: string; zIndex: string; moves: number }
>();

/**
 * Lifts a card above the panels while it moves, and returns a function that puts it back. A card
 * can start a new move before the "finish" event of its last move fires. It goes back to its rest
 * style only when all of its moves end, so that it does not stay above the cards around it.
 */
export function raiseMovingCard(
  element: HTMLElement,
  zIndex = MOVING_CARD_Z_INDEX,
): () => void {
  let rest = raisedCards.get(element);
  if (rest === undefined) {
    rest = {
      position: element.style.position,
      zIndex: element.style.zIndex,
      moves: 0,
    };
    raisedCards.set(element, rest);
    if (getComputedStyle(element).position === "static") {
      element.style.position = "relative";
    }
  }
  rest.moves++;
  element.style.zIndex = zIndex;

  let ended = false;
  return () => {
    if (ended) {
      return;
    }
    ended = true;
    rest.moves--;
    if (rest.moves !== 0) {
      return;
    }

    raisedCards.delete(element);
    element.style.position = rest.position;
    element.style.zIndex = rest.zIndex;
  };
}

/** The prefix of the place of a card in the discard pile (see "data-card-place"). */
export const DISCARD_PLACE_PREFIX = "discard-";

/** When each played card reaches its stack, in milliseconds from the start of its move. */
const playLandings = new WeakMap<HTMLElement, number>();

/** The order of the card that an element shows (see "data-card-order"). */
function getCardOrder(element: HTMLElement): CardOrder | undefined {
  const order = element.dataset["cardOrder"];
  return order === undefined ? undefined : (Number(order) as CardOrder);
}

function cardElements(root: HTMLElement): readonly HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-card-order]")];
}

function cardMoves(): readonly Animation[] {
  return getAnimationsById(CARD_MOVE_ANIMATION_ID);
}

export function areCardsMoving(): boolean {
  return cardMoves().length > 0;
}

/** Stops the cards that are moving, so that they are in their places again. */
export function stopCardMoves(): void {
  for (const animation of cardMoves()) {
    animation.finish();
  }
}

/** The card that each card move is for, by card order. */
const cardMoveOrders = new WeakMap<Animation, string>();

/**
 * Notes the card that a move is for. An element can show another card later, such as the top card
 * of a stack, and then the move is stopped.
 */
function trackCardMove(element: HTMLElement, animation: Animation) {
  const order = element.dataset["cardOrder"];
  if (order !== undefined) {
    cardMoveOrders.set(animation, order);
  }
}

/** Stops the moves of a card, so that it can start a new move from where it shows. */
function stopMovesOf(element: HTMLElement) {
  for (const animation of element.getAnimations()) {
    if (animation.id === CARD_MOVE_ANIMATION_ID) {
      animation.finish();
    }
  }
}

/**
 * Takes the moves of the cards off an element for a moment, so that it can be measured where it
 * rests. An "!important" style overrides an animation. Returns a function that puts them back.
 */
function holdStill(element: HTMLElement): () => void {
  const properties = ["transform", "translate"] as const;
  const saved = properties.map(
    (property) =>
      [
        property,
        element.style.getPropertyValue(property),
        element.style.getPropertyPriority(property),
      ] as const,
  );
  for (const property of properties) {
    element.style.setProperty(property, "none", "important");
  }
  return () => {
    for (const [property, value, priority] of saved) {
      element.style.setProperty(property, value, priority);
    }
  };
}

/**
 * Measures the cards while some of them still move from the last turn, as when the viewer steps
 * quickly through a replay. As on the classic screen, the moves are not cut off: a card that does
 * not move again goes on to its place, and a card that moves again starts from where it shows now.
 *
 * @param root The game screen.
 * @param settled Where the cards rested after the last turn, which their moves go to.
 * @returns Where the cards rest now, and where the next moves start: where the cards rested after
 *          the last turn, except for the cards that still move, which start from where they show.
 */
export function measureMovingCards(
  root: HTMLElement,
  settled: CardPositions,
): {
  readonly positions: CardPositions;
  readonly startPositions: CardPositions;
} {
  const moving = new Set<HTMLElement>();
  for (const animation of cardMoves()) {
    const { effect } = animation;
    const target = effect instanceof KeyframeEffect ? effect.target : null;
    const order = cardMoveOrders.get(animation);
    if (
      order === undefined
      || !(target instanceof HTMLElement)
      || target.dataset["cardOrder"] !== order
    ) {
      animation.finish();
      continue;
    }

    // A card that goes back to the deck is not in the game screen. It stops when the card is on the
    // table again.
    if (!root.contains(target)) {
      if (
        root.querySelector(`[data-card-order="${CSS.escape(order)}"]`) !== null
      ) {
        animation.finish();
      }
      continue;
    }
    moving.add(target);
  }

  const shown = new Map(
    [...moving].map((element) => [element, measure(element)] as const),
  );
  const releases = [...moving].map((element) => holdStill(element));
  const positions = measureCards(root);
  const resting = new Map(
    [...moving].map((element) => [element, measure(element)] as const),
  );
  for (const release of releases) {
    release();
  }

  // A move offsets a card from where it rests. A card that moves again was offset from where it
  // rested after the last turn.
  const startCards = new Map(settled.cards);
  for (const [element, now] of shown) {
    const order = getCardOrder(element);
    const rest = resting.get(element);
    const was = order === undefined ? undefined : settled.cards.get(order);
    if (
      order === undefined
      || rest === undefined
      || was === undefined
      || rest.width === 0
      || rest.height === 0
    ) {
      continue;
    }
    startCards.set(order, {
      ...was,
      rect: new DOMRect(
        was.rect.x + now.x - rest.x,
        was.rect.y + now.y - rest.y,
        (was.rect.width * now.width) / rest.width,
        (was.rect.height * now.height) / rest.height,
      ),
    });
  }

  return {
    positions,
    startPositions: {
      ...settled,
      cards: startCards,
    },
  };
}

/** Returns where the cards and the deck are now. */
export function measureCards(root: HTMLElement): CardPositions {
  // A card in the middle of a play or a misplay is measured where it rests, not where it shows.
  // Otherwise, its next move would start from a place in the air.
  const releases = cardElements(root)
    .filter((element) => isShowingPlay(element))
    .map((element) => holdStill(element));
  const cards = new Map<CardOrder, CardPosition>();
  for (const element of cardElements(root)) {
    const order = getCardOrder(element);
    if (order === undefined) {
      continue;
    }
    cards.set(order, {
      rect: measure(element),
      place: element.dataset["cardPlace"] ?? "",
      element,
    });
  }

  // The deck is also measured at rest. When a game ends, the deck turns over to show how it ended,
  // and a card that goes back to the deck during the turn would get as thin as the turned deck.
  const deckElement = root.querySelector<HTMLElement>("[data-deck]");
  let deck: CardPosition | undefined;
  if (deckElement !== null) {
    const release = holdStill(deckElement);
    deck = {
      rect: measure(deckElement),
      place: DECK_PLACE,
      element: deckElement,
    };
    release();
  }

  for (const release of releases) {
    release();
  }
  return {
    cards,
    deck,
  };
}

/**
 * Animates every card that moved, from its old place to its new one. When the game moves forward, a
 * card that was not on the table before was just drawn, so it fades in at the left of its hand.
 * When the game moves back, a card that left a hand was put back in the deck, so it fades out to
 * the left.
 */
export function animateCardMoves(
  root: HTMLElement,
  before: CardPositions,
  after: CardPositions,
  forward: boolean,
  effects: MoveEffects,
): void {
  for (const element of cardElements(root)) {
    const order = getCardOrder(element);
    if (order === undefined) {
      continue;
    }
    const now = after.cards.get(order);
    const was = before.cards.get(order);
    if (now === undefined || now.rect.width === 0 || was?.place === now.place) {
      continue;
    }
    // A card that still moves from the last turn starts its new move from where it shows.
    stopMovesOf(element);

    const to = now.rect;
    // A card that was not on the table before was just drawn, if the game moved forward.
    const from = was?.rect;
    if (from === undefined) {
      if (forward) {
        animateDraw(element, getSlotStep(after, now));
      }
      continue;
    }

    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
      continue;
    }

    if (animateSpecialMove(root, element, order, was, from, to, effects)) {
      continue;
    }

    if (
      now.place === HOLE_PLACE
      && !store.getState().session.settings.reducedMotion
    ) {
      animateIntoHole(element, from, to);
      continue;
    }
    if (Object.hasOwn(element.dataset, "playStack")) {
      animateToss(element, from, to, PLAY_LOOK);
      continue;
    }
    if (
      was?.place.startsWith(HAND_PLACE_PREFIX) === true
      && now.place.startsWith(DISCARD_PLACE_PREFIX)
    ) {
      animateToss(element, from, to, DISCARD_LOOK);
      continue;
    }

    // A card that slides to another slot of its hand crosses no panel, so it is not raised. It
    // stays under the clue markers of the other cards.
    const slides =
      was?.place.startsWith(HAND_PLACE_PREFIX) === true
      && now.place.startsWith(HAND_PLACE_PREFIX);
    const restore = slides ? undefined : raiseMovingCard(element);

    // The card also changes size between a hand and the smaller cards on the table.
    const animation = element.animate(
      [
        {
          transformOrigin: "top left",
          transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`,
        },
        {
          transformOrigin: "top left",
          transform: "none",
        },
      ],
      {
        id: CARD_MOVE_ANIMATION_ID,
        duration: CARD_MOVE_MILLISECONDS,
        easing: "ease-out",
      },
    );
    trackCardMove(element, animation);
    if (restore !== undefined) {
      onEnd(animation, restore);
    }
  }

  if (!forward) {
    for (const [order, was] of before.cards) {
      if (
        !after.cards.has(order)
        && was.place.startsWith(HAND_PLACE_PREFIX)
        && !was.element.isConnected
      ) {
        animateReturnToDeck(was, getSlotStep(before, was));
      }
    }
  }
}

/** How long the outline and the tab of a card that just moved take to fade in, in milliseconds. */
const MOVED_CARD_MARKER_FADE_MILLISECONDS = 200;

/**
 * The last reveal of each outline, tab, and moving face, so that an older reveal does not show a
 * marker that a newer move hides again. React can keep the same element for the next card on a
 * stack.
 */
const markerReveals = new WeakMap<HTMLElement, object>();

/** Shows the outline or the tab of a card that has landed. */
function showMarker(marker: HTMLElement) {
  marker.style.opacity = "";
  // The fade only decorates the outline, so "Reduced motion" leaves it out.
  if (!store.getState().session.settings.reducedMotion) {
    marker.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: MOVED_CARD_MARKER_FADE_MILLISECONDS,
      easing: "ease-out",
    });
  }
}

/**
 * Hides the outline and the tab of the card that moved on the turn that shows until the card has
 * landed on its stack or in the discard pile. Then they fade in. A card that does not move, such as
 * after a jump in a replay, shows them at once. A discard in colorblind mode keeps its suit's
 * letter until it lands.
 */
export function revealMovedCardMarkers(root: HTMLElement): void {
  revealOnLanding(root, "[data-moved-card-marker]", "0", showMarker);

  // The face of a moving discard that shows the suit's letter stays until the card lands. It starts
  // hidden, so that a card that does not move shows the face of the discard pile at once.
  revealOnLanding(root, "[data-moving-card-face]", "1", (face) => {
    face.style.opacity = "";
  });
}

/**
 * Gives the elements that a selector finds an opacity while their card moves, and calls `land` on
 * each when its card has landed. An element whose card does not move gets its own opacity at once.
 */
function revealOnLanding(
  root: HTMLElement,
  selector: string,
  movingOpacity: string,
  land: (element: HTMLElement) => void,
) {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const reveal = {};
    markerReveals.set(element, reveal);
    const moves = getUnfinishedMoves(element);
    if (moves.length === 0) {
      element.style.opacity = "";
      continue;
    }

    element.style.opacity = movingOpacity;
    onMovesEnd(moves, () => {
      if (markerReveals.get(element) === reveal) {
        land(element);
      }
    });
  }
}

/** The moves of the card around an element that have not finished. */
function getUnfinishedMoves(element: HTMLElement): readonly Animation[] {
  const card = element.closest<HTMLElement>("[data-card-order]");
  return (card?.getAnimations({ subtree: true }) ?? []).filter(
    (animation) =>
      isCardMotion(animation) && animation.playState !== "finished",
  );
}

/** Calls a function when all of the moves have ended. */
function onMovesEnd(moves: readonly Animation[], end: () => void) {
  const moving = new Set(moves);
  for (const move of moves) {
    onEnd(move, () => {
      moving.delete(move);
      if (moving.size === 0) {
        end();
      }
    });
  }
}

/** How a misplayed card bounces off its stack into the discard pile. */
interface Bounce {
  /** The stack slot that the card bounces off. */
  readonly stackSlot: DOMRect;
  /** Whether the game is in progress. */
  readonly live: boolean;
}

/** A step of a play's animation: a value at a time, and the easing toward the next step. */
interface Step {
  readonly time: number;
  readonly value: string;
  readonly easing?: string;
}

/** Turns the steps of an animation into its keyframes, with offsets from their times. */
function stepKeyframes(
  property: "translate" | "transform",
  steps: readonly Step[],
  duration: number,
): readonly Keyframe[] {
  return steps.map(({ time, value, easing }) => ({
    offset: time / duration,
    [property]: value,
    ...(easing !== undefined && { easing }),
  }));
}

/**
 * Moves a played card to its stack, or a discarded card to the discard pile. The move takes longer
 * the farther the card goes, so that a card dropped near its place snaps into place.
 *
 * A misplayed card that does not show the whole misplay moves the same way. Then it bounces off its
 * stack, as on the classic screen, and goes to the discard pile as a discarded card does. This
 * happens in a replay, and in a game in progress with the "Reduced motion" setting. In a game in
 * progress, the next update of the game does not finish the move, as it does not finish a normal
 * misplay.
 *
 * @param element The card, where it rests.
 * @param from Where the card was.
 * @param to Where the card rests.
 * @param look How the card looks as it moves.
 * @param bounce How a misplayed card bounces off its stack, if the card was misplayed.
 */
function animateToss(
  element: HTMLElement,
  from: DOMRect,
  to: DOMRect,
  look: TossLook,
  bounce?: Bounce,
) {
  // The growth, the tilt, and the landing only decorate the move, so "Reduced motion" leaves them
  // out.
  const decorated = !store.getState().session.settings.reducedMotion;
  const id =
    bounce?.live === true ? PLAY_EFFECT_ANIMATION_ID : CARD_MOVE_ANIMATION_ID;
  const rest = rectCenter(to);

  // The card moves on its "translate" property, so that its changes of size do not scale its path.
  function offset(rect: DOMRect): string {
    const { x, y } = rectCenter(rect);
    return point(x, y);
  }

  function point(x: number, y: number): string {
    return `${x - rest.x}px ${y - rest.y}px`;
  }

  // The card also changes size between a hand, the smaller cards on the stacks, and the discard
  // pile. Every card has the same shape, so its width gives its scale.
  function scale(factor: number, rect: DOMRect, rotation = 0): string {
    return `rotate(${rotation}deg) scale(${(factor * rect.width) / to.width})`;
  }

  const pathSteps: Step[] = [];
  const sizeSteps: Step[] = [];
  /** When each leg of the move travels, for the flight of the card's shadows. */
  const flightLegs: FlightLeg[] = [];

  /**
   * Adds the path of a leg that arcs upward. With `settles`, the card goes a little past its end
   * before it settles there (see `TOSS_ARC`). The path is a list of points, since the arc's height
   * follows how far along the path the card is, not the time.
   */
  function addArc(
    start: number,
    travel: number,
    landEnd: number,
    a: Point,
    b: Point,
    cardWidth: number,
    settles: boolean,
  ) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) {
      pathSteps.push({
        time: start,
        value: `${a.x - rest.x}px ${a.y - rest.y}px`,
      });
      return;
    }
    // The normal of the path that points up the screen.
    let nx = dy / length;
    let ny = -dx / length;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const bow = Math.min(
      TOSS_ARC.bow * length,
      TOSS_ARC.maxBowCards * cardWidth,
    );
    const overshoot = settles
      ? Math.min(
          TOSS_ARC.overshoot * length,
          TOSS_ARC.maxOvershootCards * cardWidth,
        )
      : 0;
    const points = getSampleSteps(travel);
    for (let i = 0; i <= points; i++) {
      const t = i / points;
      const progress = playEase(t);
      // The card goes past its slot in the last part of its travel.
      const past = overshoot * t * t * t;
      const lift = bow * getArcHeight(progress);
      pathSteps.push({
        time: start + travel * t,
        value: point(
          a.x + dx * progress + nx * lift + (dx / length) * past,
          a.y + dy * progress + ny * lift + (dy / length) * past,
        ),
        ...(i === points && { easing: "ease-out" }),
      });
    }
    pathSteps.push({
      time: start + landEnd,
      value: point(b.x, b.y),
    });
  }

  /**
   * Adds a leg of the move, from one place to another, that starts at a time. Returns when the card
   * has reached its new place and settled to its size there.
   */
  function addLeg(
    start: number,
    legFrom: DOMRect,
    legTo: DOMRect,
    legLook: TossLook,
  ): number {
    const a = rectCenter(legFrom);
    const b = rectCenter(legTo);
    const travel = getTravelSeconds(a, b) * SECOND_IN_MILLISECONDS;
    const landEnd = decorated
      ? travel + PLAY_MOTION.landSeconds * SECOND_IN_MILLISECONDS
      : travel;

    if (decorated) {
      // A short toss flies only as high as its arc bows, so that a card dropped next to its place
      // does not jump into the air.
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      flightLegs.push({
        start,
        travel,
        height: Math.min(
          1,
          (TOSS_ARC.bow * length) / (TOSS_ARC.maxBowCards * legFrom.width),
        ),
      });
      addArc(
        start,
        travel,
        landEnd,
        a,
        b,
        legFrom.width,
        legLook !== PLAY_LOOK,
      );
    } else {
      pathSteps.push(
        {
          time: start,
          value: offset(legFrom),
          easing: PLAY_MOTION.ease,
        },
        {
          time: start + travel,
          value: offset(legTo),
        },
      );
    }

    if (decorated) {
      // The card tilts toward the side that it goes to.
      const tilt = (b.x < a.x ? -1 : 1) * legLook.tiltDegrees;
      sizeSteps.push(
        {
          time: start,
          value: scale(1, legFrom),
          easing: "ease-out",
        },
        {
          time: start + PLAY_MOTION.growSeconds * SECOND_IN_MILLISECONDS,
          value: scale(legLook.growScale, legFrom, tilt),
        },
        {
          time: start + travel,
          value: scale(legLook.growScale, legFrom, tilt),
          easing: legLook.landEasing,
        },
      );
    } else {
      sizeSteps.push({
        time: start,
        value: scale(1, legFrom),
        easing: PLAY_MOTION.ease,
      });
    }
    sizeSteps.push({
      time: start + landEnd,
      value: scale(1, legTo),
    });

    if (legLook === PLAY_LOOK && bounce === undefined) {
      playLandings.set(element, start + travel);
    }
    return start + landEnd;
  }

  // A misplayed card bounces off its stack once it has reached it and settled to its size there. It
  // goes on to the discard pile as a discarded card does.
  if (bounce === undefined) {
    addLeg(0, from, to, look);
  } else {
    const settled = addLeg(0, from, bounce.stackSlot, look);
    addLeg(settled, bounce.stackSlot, to, DISCARD_LOOK);
  }

  // The card goes over the hand cards that move into its old place. They move at the same time, and
  // the hands come after the play stacks in the page, so at the same height they would cover it. It
  // stays over them until both of its animations end.
  for (const [property, steps] of [
    ["translate", pathSteps],
    ["transform", sizeSteps],
  ] as const) {
    const restore = raiseMovingCard(element, PLAYED_CARD_Z_INDEX);
    const duration = steps.at(-1)!.time;
    const animation = element.animate(
      stepKeyframes(property, steps, duration).map((keyframe) => ({
        ...keyframe,
        transformOrigin: "center",
      })),
      {
        id,
        duration,
        // The card keeps any "translate" of its own.
        composite: property === "translate" ? "add" : "replace",
      },
    );
    trackCardMove(element, animation);
    onEnd(animation, restore);
  }

  addFlightShadow(element, flightLegs, to.width);
}

/** A leg of a tossed card's move, for its shadow in the air. */
interface FlightLeg {
  /** When the leg starts, in milliseconds. */
  readonly start: number;
  /** How long the card travels, in milliseconds. */
  readonly travel: number;
  /** How high the card flies, as a share of `TOSS_ARC.height`. */
  readonly height: number;
}

/**
 * Adds the shadow of a tossed card while it is in the air (see `TOSS_ARC`). The card's own shadow
 * stays close under it, as the 3D card's canvas has room only for a card that rises a little. This
 * shadow drifts away from the card, away from the lamp, as the card rises in its arc, and comes
 * back under it as it lands. It is in the card, behind its art, so that it moves and grows with the
 * card.
 *
 * @param element The card, where it rests.
 * @param legs The legs of the card's move.
 * @param width The width of the card where it rests.
 */
function addFlightShadow(
  element: HTMLElement,
  legs: readonly FlightLeg[],
  width: number,
) {
  const lastLeg = legs.at(-1);
  if (lastLeg === undefined) {
    return;
  }
  const duration = lastLeg.start + lastLeg.travel;

  // How high the card is, from 0 on the table to 1 at the top of the arc of a long toss.
  function height(time: number): number {
    let total = 0;
    for (const { start, travel, height: legHeight } of legs) {
      const t = (time - start) / travel;
      if (t <= 0 || t >= 1) {
        continue;
      }
      total += legHeight * getArcHeight(playEase(t));
    }
    return total;
  }

  // A shadow falls away from the lamp, by the height over the felt.
  const rise = TOSS_ARC.height * width;
  const dx = (-LAMP_DIRECTION.x / LAMP_DIRECTION.z) * rise;
  const dy = (LAMP_DIRECTION.y / LAMP_DIRECTION.z) * rise;

  const shadow = addOverlay(
    element,
    {
      zIndex: "-1",
      borderRadius: `${getCardCornerRadius(width)}px`,
      background: SHADOW_COLOR,
      filter: `blur(${width * TOSS_ARC.shadowBlur}px)`,
      opacity: "0",
    },
    true,
  );
  const points = getSampleSteps(duration);
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= points; i++) {
    const h = height((duration * i) / points);
    keyframes.push({
      translate: `${dx * h}px ${dy * h}px`,
      // The shadow fades in as it comes out from under the card, so that it does not pop in.
      opacity: TOSS_ARC.shadowOpacity * Math.min(1, 4 * h),
    });
  }
  const animation = shadow.animate(keyframes, { duration });
  onEnd(animation, () => {
    shadow.remove();
  });
  // A card that starts a new move ends this one, and its shadow.
  for (const move of element.getAnimations()) {
    if (isCardMotion(move)) {
      onEnd(move, () => {
        animation.cancel();
      });
    }
  }
}

/** How far into its move into the hole a card starts to fade out, from 0 to 1. */
const HOLE_FADE_START = 0.7;

/**
 * Moves a played card into the hole of a "Throw It in a Hole" variant: to the middle of the play
 * stacks, where it fades out, since the players cannot see the cards in the hole. The fade only
 * decorates the move, so with "Reduced motion" the card moves as other played cards do.
 */
function animateIntoHole(element: HTMLElement, from: DOMRect, to: DOMRect) {
  const rest = rectCenter(to);
  const start = rectCenter(from);
  const duration = PLAY_ANIMATION_SECONDS * SECOND_IN_MILLISECONDS;
  const restore = raiseMovingCard(element, PLAYED_CARD_Z_INDEX);
  const animation = element.animate(
    [
      {
        transformOrigin: "center",
        transform: `translate(${start.x - rest.x}px, ${start.y - rest.y}px) scale(${from.width / to.width})`,
        opacity: 1,
      },
      {
        offset: HOLE_FADE_START,
        opacity: 1,
      },
      {
        transformOrigin: "center",
        transform: "none",
        opacity: 0,
      },
    ],
    {
      id: CARD_MOVE_ANIMATION_ID,
      duration,
      easing: "ease-out",
    },
  );
  trackCardMove(element, animation);
  onEnd(animation, restore);
}

/**
 * How long until a card that was just played reaches its stack, in seconds, so that the effects of
 * the play start when it lands.
 */
export function getPlayLandingSeconds(card: HTMLElement | undefined): number {
  const landing = card === undefined ? undefined : playLandings.get(card);
  return (landing ?? 0) / SECOND_IN_MILLISECONDS;
}

/** The distance from a slot of a hand to the slot on its left. */
interface SlotStep {
  readonly x: number;
  readonly y: number;
}

/**
 * Returns the distance from the slot of a card in a hand to the slot on its left, from another card
 * of the same hand. A drawn card slides in by this distance, as far as the other cards of its hand
 * slide to make room for it, so that it does not land on them. A hand with no other card has no
 * card to land on, so its card slides in by its own width.
 */
function getSlotStep(positions: CardPositions, card: CardPosition): SlotStep {
  const { rect, place } = card;
  const fallback = {
    x: -rect.width,
    y: 0,
  };
  if (!place.startsWith(HAND_PLACE_PREFIX)) {
    return fallback;
  }
  const separator = place.lastIndexOf("-");
  const hand = place.slice(0, separator + 1);
  const slot = Number(place.slice(separator + 1));
  for (const other of positions.cards.values()) {
    if (!other.place.startsWith(hand) || other.place === place) {
      continue;
    }
    const otherSlot = Number(other.place.slice(hand.length));
    // The places count from the chop, on the right.
    const slots = otherSlot - slot;
    if (slots !== 0 && Number.isSafeInteger(slots)) {
      return {
        x: (other.rect.left - rect.left) / slots,
        y: (other.rect.top - rect.top) / slots,
      };
    }
  }
  return fallback;
}

/** The keyframes of a drawn card that fades in as it slides in from the slot on its left. */
function drawKeyframes(step: SlotStep): readonly Keyframe[] {
  return [
    {
      opacity: 0,
      transform: `translate(${step.x}px, ${step.y}px)`,
    },
    {
      opacity: 1,
      transform: "none",
    },
  ];
}

/** Fades a drawn card in at its slot, as it slides in from the slot on its left. */
function animateDraw(element: HTMLElement, step: SlotStep) {
  const animation = element.animate([...drawKeyframes(step)], {
    id: CARD_MOVE_ANIMATION_ID,
    duration: CARD_MOVE_MILLISECONDS,
    easing: "ease-out",
  });
  trackCardMove(element, animation);
}

/**
 * Fades out a card that left a hand and went back to the deck, to the left of its slot: a draw
 * played backward. The card is no longer in the page, so a copy of its old element fades, and is
 * removed when it is gone.
 *
 * The copy has none of the old element's moves. A move that was still going when the card left the
 * hand, such as its draw, restores the element's position when it ends, and would drop the card at
 * the corner of the window.
 */
function animateReturnToDeck(was: CardPosition, step: SlotStep) {
  const { rect: from } = was;
  const element = was.element.cloneNode(true) as HTMLElement;
  copyCanvases(was.element, element);
  Object.assign(element.style, {
    position: "fixed",
    // The card is outside of the zoomed game screen, so it takes the same zoom.
    zoom: getScreenScale().toString(),
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: MOVING_CARD_Z_INDEX,
  });
  document.body.append(element);

  // The card has the same easing as the other cards of its hand, which slide back at the same time.
  // With another easing, the card next to it would catch up with it.
  const animation = element.animate(drawKeyframes(step).toReversed(), {
    id: CARD_MOVE_ANIMATION_ID,
    duration: CARD_MOVE_MILLISECONDS,
    easing: "ease-out",
    fill: "forwards",
  });
  trackCardMove(element, animation);
  onEnd(animation, () => {
    element.remove();
  });
}

/** Shows a misplay from a hand, if the card made one. Returns whether it did. */
function animateSpecialMove(
  root: HTMLElement,
  element: HTMLElement,
  order: CardOrder,
  was: CardPosition | undefined,
  from: DOMRect,
  to: DOMRect,
  effects: MoveEffects,
): boolean {
  if (was?.place.startsWith(HAND_PLACE_PREFIX) !== true) {
    return false;
  }
  if (isShowingPlay(element)) {
    return true;
  }

  const misplay = effects.misplays.get(order);
  if (misplay !== undefined) {
    const stackSlot = root.querySelector<HTMLElement>(
      `[data-stack-slot="${CSS.escape(misplay.suitIndex.toString())}"]`,
    );
    if (stackSlot === null) {
      return false;
    }
    if (effects.live && !store.getState().session.settings.reducedMotion) {
      const strikeBox =
        misplay.strikeIndex === undefined
          ? undefined
          : (root.querySelector<HTMLElement>(
              `[data-strike-box="${CSS.escape(misplay.strikeIndex.toString())}"]`,
            ) ?? undefined);
      animateMisplay(
        root,
        element,
        from,
        to,
        stackSlot,
        strikeBox,
        misplay.strikeIndex === MAX_STRIKES - 1,
      );
    } else {
      animateToss(element, from, to, PLAY_LOOK, {
        stackSlot: measure(stackSlot),
        live: effects.live,
      });
    }
    return true;
  }

  return false;
}
