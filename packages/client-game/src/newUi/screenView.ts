// What the redesigned game screen shows, from the game's state, the settings, and the variant.
// Unlike "tableView.ts", these functions read the notes.

import type { Settings } from "@hanabi-live/data";
import type {
  CardIdentity,
  CardOrder,
  CardState,
  GameState,
  PlayerIndex,
  Rank,
  StateClue,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import {
  StackDirection,
  getCardSlot,
  getClueName,
  getDeckPossibilities,
  isCardClued,
  isCardOnChop,
} from "@hanabi-live/game";
import { movesInHypothetical } from "../controlsHypothetical.ts";
import { getShownGameEnd } from "../gameEnd.ts";
import { getVisibleMetadata } from "../hypotheticalState.ts";
import { getNewestState } from "../hypotheticalTimeline.ts";
import { getLogLine } from "../logText.ts";
import { getViewPlayerIndex } from "../ourSeat.ts";
import {
  getStackDirectionLabel,
  getSudokuStackLabels,
} from "../stackLabels.ts";
import { getTurnWarning } from "../turnWarning.ts";
import type { State } from "../types/State.ts";
import { getClueMarker } from "./clueMarkers.ts";
import { getNoteSectionsHtml } from "./noteSectionsHtml.ts";
import { getLogSegments, getLogStates } from "./playerLog.ts";
import { getSuitDisplayOrder, sortBySuitDisplayOrder } from "./suitOrder.ts";
import type { CardView } from "./tableView.ts";
import {
  BLANK_NOTE,
  getCardView,
  getDoubleDiscardText,
  getNotedStackBase,
  getStackBase,
} from "./tableView.ts";
import type {
  ActionLogEntry,
  ClueLogEntry,
  DeckEmpathy,
  DiscardView,
  HandView,
  HoleView,
  MovedCardLabel,
  Seat,
  SeatClock,
  StackView,
} from "./viewTypes.ts";

/**
 * The identity of each card, as the screen shows it. In a hypothetical, an edited card shows its
 * new identity, and a drawn card shows nothing while the drawn cards are hidden.
 */
export function getShownIdentities(state: State): readonly CardIdentity[] {
  const morphs = state.replay.hypothetical?.morphedIdentities;
  if (morphs === undefined || morphs.every((morph) => morph === undefined)) {
    return state.cardIdentities;
  }

  const identities = [...state.cardIdentities];
  for (const [order, morph] of morphs.entries()) {
    if (morph !== undefined) {
      identities[order] = morph;
    }
  }
  return identities;
}

/** The cards of a player's hand as they would be after a clue that the viewer is choosing. */
export interface CluePreview {
  readonly target: PlayerIndex;
  readonly deck: readonly CardState[];
}

/**
 * The cards of each hand that `getSeats` made from a state, by the options that change them.
 * Holding the pointer down on a hand changes only that hand, so the other hands keep their cards.
 */
const handCardsCache = new WeakMap<State, Map<string, readonly CardView[]>>();

/**
 * Returns the seats in the order that the screen shows them. The hands of the players in
 * `empathyPlayers` show their player's view of them, as the viewer's own hand always does. The
 * viewer's own hand always applies the viewer's notes. With `cluePreview`, a hand shows its
 * player's view of it after a clue that the viewer is choosing.
 */
export function getSeats(
  state: State,
  settings: Settings,
  variant: Variant,
  empathyPlayers: ReadonlySet<PlayerIndex>,
  connections: readonly boolean[],
  cluePreview?: CluePreview,
): readonly Seat[] {
  const visibleState = state.visibleState!;
  const { metadata } = state;
  const { numPlayers } = metadata.options;
  const hasSeat = state.playing || state.shadowing;
  // In the replay of a game that we played, our hand stays first.
  const firstPlayerIndex = getViewPlayerIndex(metadata);
  const timed = metadata.options.timeControl !== undefined;
  // The clocks belong to the game as it stands. They keep running during the in-game replay of a
  // game that goes on, as on the classic screen, so that the players see the time that they have.
  const showClock = (timed || settings.showTimerInUntimed) && !state.finished;
  const gameEnd = getShownGameEnd(state);
  const hypo = state.replay.hypothetical;
  const controlsHypo = movesInHypothetical(state);
  const identities = getShownIdentities(state);
  // The warnings show only to players who follow the H-Group conventions. The clue tokens already
  // show when the team cannot clue.
  const warning = settings.hGroupConventions
    ? getTurnWarning(visibleState, variant, true)
    : undefined;
  const turnWarning = warning === "noClues" ? undefined : warning;
  const doubleDiscardText =
    turnWarning === "doubleDiscard"
      ? getDoubleDiscardText(visibleState, variant, metadata.playerNames)
      : undefined;

  const seats: Seat[] = [];
  for (let i = 0; i < numPlayers; i++) {
    const playerIndex = ((firstPlayerIndex + i) % numPlayers) as PlayerIndex;
    const you = hasSeat && playerIndex === metadata.ourPlayerIndex;
    // In a hypothetical that hides the drawn cards, the player who started it sees their own hand
    // only as the clues show it, as in the game.
    const previewDeck =
      cluePreview?.target === playerIndex ? cluePreview.deck : undefined;
    const empathy =
      you
      || previewDeck !== undefined
      || empathyPlayers.has(playerIndex)
      || (hypo !== undefined
        && !hypo.showDrawnCards
        && playerIndex === hypo.startingPlayerIndex);
    // The preview of a clue shows only what the clues tell the player, as on the classic screen.
    const includesNotes =
      previewDeck === undefined && you && !empathyPlayers.has(playerIndex);
    function getCards(): readonly CardView[] {
      const hand = visibleState.hands[playerIndex] ?? [];
      const cards: CardView[] = [];
      // The game stores the oldest card first, but the newest card (slot 1) goes on the left.
      for (const order of hand.toReversed()) {
        const deck = previewDeck ?? visibleState.deck;
        const cardState = deck[order];
        if (cardState === undefined) {
          continue;
        }

        cards.push(
          getCardView({
            gameState: visibleState,
            cardState,
            cardIdentity: identities[order] ?? {
              suitIndex: undefined,
              rank: undefined,
            },
            morphedIdentity:
              state.replay.hypothetical?.morphedIdentities[order],
            note: state.notes.ourNotes[order] ?? BLANK_NOTE,
            variant,
            empathy,
            // Our own notes apply to our own hand, as on the classic screen: a note can show a
            // card's identity and remove possibilities. Holding the pointer down on the hand shows
            // it without them.
            empathyIncludesNotes: includesNotes,
            showsRevealedIdentity: includesNotes,
            finished: state.finished,
            hGroupConventions:
              settings.hGroupConventions && !metadata.hardVariant,
            onChop: isCardOnChop(hand, deck, cardState),
          }),
        );
      }
      return cards;
    }

    // A preview's cards are new each time, so they are not kept.
    let cards: readonly CardView[];
    if (previewDeck === undefined) {
      const key = [
        playerIndex,
        empathy,
        includesNotes,
        settings.hGroupConventions,
      ].join(",");
      let stateCache = handCardsCache.get(state);
      if (stateCache === undefined) {
        stateCache = new Map();
        handCardsCache.set(state, stateCache);
      }
      const cached = stateCache.get(key);
      if (cached === undefined) {
        cards = getCards();
        stateCache.set(key, cards);
      } else {
        cards = cached;
      }
    } else {
      cards = getCards();
    }

    const active = visibleState.turn.currentPlayerIndex === playerIndex;
    // Every player's name has their clock: the time left in a timed game, or the time taken in an
    // untimed one. On the turn on which the game ended, each clock shows the player's time at the
    // end, which the classic screen writes in its action log.
    const endTime = gameEnd?.playerTimesMs?.[playerIndex];
    const clock: SeatClock | undefined =
      endTime === undefined && !showClock
        ? undefined
        : {
            endTime,
            timed,
            // The clocks do not run while the game is paused.
            paused: state.pause.pausingPlayerIndex !== undefined,
            // With the speedrun controls, the players move fast, so the tooltips would only get in
            // their way, as on the classic screen.
            tooltip: !settings.speedrunFeatures,
          };

    seats.push({
      playerIndex,
      name: metadata.playerNames[playerIndex] ?? "",
      active,
      you,
      acting: hypo === undefined ? you : controlsHypo && active,
      cards,
      view: getHandView(empathy, includesNotes),
      drawnCardsShown: hypo?.showDrawnCards === true,
      clock,
      // A player counts as connected until the server says otherwise, and in a replay, which has no
      // players to wait for.
      disconnected: !state.finished && connections[playerIndex] === false,
      turnWarnings: settings.hGroupConventions,
      turnWarning: active ? turnWarning : undefined,
      doubleDiscardText,
    });
  }

  return seats;
}

export function getStacks(
  state: State,
  variant: Variant,
): readonly StackView[] {
  const visibleState = state.visibleState!;
  const identities = getShownIdentities(state);
  const sudokuLabels = variant.sudoku
    ? getSudokuStackLabels(
        variant,
        visibleState.playStacks,
        visibleState.playStackStarts,
      )
    : undefined;
  const stacks = variant.suits.map((_suit, i) => {
    const suitIndex = i as SuitIndex;
    const stack = visibleState.playStacks[suitIndex] ?? [];
    function rankOf(order: CardOrder | undefined) {
      return order === undefined
        ? undefined
        : (identities[order]?.rank ?? visibleState.deck[order]?.rank);
    }

    const top = stack.at(-1);
    return {
      suitIndex,
      topOrder: top,
      topRank: rankOf(top),
      belowRank: rankOf(stack.at(-2)),
      count: stack.length,
      baseRank:
        identities[getStackBase(variant, suitIndex)]?.rank
        ?? getNotedBaseRank(state, variant, suitIndex),
      label:
        sudokuLabels?.[i]
        ?? getStackDirectionLabel(
          variant,
          suitIndex,
          visibleState.playStackDirections[suitIndex]
            ?? StackDirection.Undecided,
        ),
    };
  });
  return sortBySuitDisplayOrder(variant, stacks, (stack) => stack.suitIndex);
}

/**
 * The rank that the viewer's note gives a stack base, when every card that the note names has that
 * rank. Only stack bases in "Throw It in a Hole" variants take notes.
 */
function getNotedBaseRank(
  state: State,
  variant: Variant,
  suitIndex: SuitIndex,
): Rank | undefined {
  const order = getNotedStackBase(variant, suitIndex);
  if (order === undefined || state.finished) {
    return undefined;
  }
  const ranks = (state.notes.ourNotes[order]?.possibilities ?? []).map(
    ([, rank]) => rank,
  );
  const [rank] = ranks;
  return ranks.every((other) => other === rank) ? rank : undefined;
}

/**
 * Whether the players cannot see the score, the maximum score, or the strikes, as in "Throw It in a
 * Hole" variants. Players and those who shadow them see the game from a seat, and the cards that
 * they play go into the hole. Spectators and replays see everything.
 */
export function isScoreHidden(state: State, variant: Variant): boolean {
  return (
    variant.throwItInAHole
    && (state.playing || state.shadowing)
    && !state.finished
  );
}

/**
 * The hole of a "Throw It in a Hole" variant. It is `undefined` in other variants, and while the
 * hole is empty.
 */
export function getHole(state: State, variant: Variant): HoleView | undefined {
  if (!variant.throwItInAHole) {
    return undefined;
  }

  const topOrder = state.visibleState!.hole.at(-1);
  if (topOrder === undefined) {
    return undefined;
  }
  const identity = getShownIdentities(state)[topOrder];
  return {
    topOrder,
    topSuitIndex: identity?.suitIndex,
    topRank: identity?.rank,
  };
}

/**
 * The suits and ranks that the cards left in the deck can still be, from the viewer's point of
 * view. The classic screen shows them on the deck while the viewer holds the mouse button on it.
 */
export function getDeckEmpathy(state: State, variant: Variant): DeckEmpathy {
  const possibilities = getDeckPossibilities(
    state.visibleState!.deck,
    getVisibleMetadata(state),
  );
  return {
    possibleSuitIndexes: getSuitDisplayOrder(variant).filter((suitIndex) =>
      possibilities.some(([possibleSuit]) => possibleSuit === suitIndex),
    ),
    possibleRanks: variant.ranks.filter((rank) =>
      possibilities.some(([, possibleRank]) => possibleRank === rank),
    ),
    possibleCards: {
      suits: getSuitDisplayOrder(variant)
        .map((i) => ({
          suitIndex: i,
          ruledOutBy: undefined,
          positive: false,
          ranks: variant.ranks.filter((rank) =>
            possibilities.some(
              ([possibleSuit, possibleRank]) =>
                possibleSuit === i && possibleRank === rank,
            ),
          ),
          // The deck has no clues or note, so it shows only the cards that it can be.
          removed: [],
        }))
        .filter((suit) => suit.ranks.length > 0),
    },
  };
}

/** Discarded cards go in order of rank, with cards of unknown rank last. */
function compareDiscards(a: DiscardView, b: DiscardView): number {
  return (
    (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER)
  );
}

export function getDiscardRows(
  state: State,
  variant: Variant,
): ReadonlyArray<readonly DiscardView[]> {
  const visibleState = state.visibleState!;
  const identities = getShownIdentities(state);
  const rows = visibleState.discardStacks.map((stack) =>
    stack
      .map((order): DiscardView => {
        const identity = identities[order];
        return {
          order,
          suitIndex: identity?.suitIndex,
          rank: identity?.rank,
        };
      })
      .toSorted(compareDiscards),
  );
  // Each row is the discard stack of a suit, and its index is the suit's.
  return sortBySuitDisplayOrder(
    variant,
    rows.map((row, suitIndex) => ({
      row,
      suitIndex,
    })),
    ({ suitIndex }) => suitIndex,
  )
    .map(({ row }) => row)
    .filter((row: readonly DiscardView[]) => row.length > 0);
}

/**
 * The notes that the tooltip of each card shows, for the cards that have notes. They are in the
 * larger text, since players wrote them. The lines are closer together than the site's body text,
 * so that the notes of many players stay compact. A long note wraps as in a paragraph. A word that
 * is too long for the line breaks, because the tooltip closes when the pointer leaves the card, so
 * it cannot be scrolled.
 */
export function getNotesHtml(
  state: State,
  orders: Iterable<CardOrder>,
): ReadonlyMap<CardOrder, string> {
  const notesHtml = new Map<CardOrder, string>();
  for (const order of orders) {
    const html = getNoteSectionsHtml(state, order);
    if (html !== "") {
      notesHtml.set(
        order,
        `<div class="large-tooltip-text tw:max-w-[30em] tw:leading-tight tw:wrap-break-word">${html}</div>`,
      );
    }
  }
  return notesHtml;
}

/** The clue that led to the turn that shows, if the last move was a clue. */
export function getClueForTurn(gameState: GameState): StateClue | undefined {
  const { segment } = gameState.turn;
  return segment === undefined
    ? undefined
    : gameState.clues.findLast((clue) => clue.segment === segment - 1);
}

/** The card that a player played or discarded on the last move, and where it came from. */
export interface ShownMove {
  readonly order: CardOrder;

  /** The player who held the card. It is absent for a card played from the deck. */
  readonly player: PlayerIndex | undefined;

  /** The card's slot in their hand, where slot 1 is the newest card. */
  readonly slot: number | undefined;

  /**
   * What the tab on the card adds after the slot: "misplayed" for a misplayed card, "blind" for a
   * card that was played without a clue on it, and "clued" for a discarded card that had a clue on
   * it. Playing a clued card and discarding an unclued card are the normal moves, so they add
   * nothing.
   */
  readonly label: MovedCardLabel | undefined;
}

/**
 * The card that led to the turn that shows, if the last move was a play, a misplay, or a discard.
 * The hand that held the card is in the state of the segment before. In a hypothetical, that is one
 * of its own states.
 */
export function getMoveForTurn(state: State): ShownMove | undefined {
  const gameState = state.visibleState;
  const segment = gameState?.turn.segment;
  if (gameState === undefined || segment === undefined) {
    return undefined;
  }

  const lastSegment = segment - 1;
  const card = gameState.deck.find(
    (cardState) =>
      cardState.segmentPlayed === lastSegment
      || cardState.segmentDiscarded === lastSegment,
  );
  if (card === undefined) {
    return undefined;
  }

  const previousState =
    state.replay.hypothetical?.states.findLast(
      (hypotheticalState) => hypotheticalState.turn.segment === lastSegment,
    ) ?? state.replay.states[lastSegment];
  const previousCard = previousState?.deck[card.order];
  const player = previousCard?.location;
  if (
    previousState === undefined
    || previousCard === undefined
    || typeof player !== "number"
  ) {
    return {
      order: card.order,
      player: undefined,
      slot: undefined,
      label: undefined,
    };
  }

  const hand = previousState.hands[player] ?? [];
  return {
    order: card.order,
    player,
    slot: getCardSlot(card.order, hand),
    label: card.isMisplayed
      ? "misplayed"
      : getMovedCardLabel(
          card.segmentPlayed === lastSegment,
          isCardClued(previousCard),
        ),
  };
}

function getMovedCardLabel(
  played: boolean,
  clued: boolean,
): MovedCardLabel | undefined {
  if (played) {
    return clued ? undefined : "blind";
  }
  return clued ? "clued" : undefined;
}

/**
 * The lines of the game's log so far, for the action log. The line that says who goes first comes
 * from the deal, so it belongs to the start of the game and has no turn.
 */
export function getActionLogEntries(state: State): readonly ActionLogEntry[] {
  const { metadata } = state;
  const { log } = state.visibleState!;
  const segments = getLogSegments(log, getLogStates(state), metadata);
  return log.map((entry) => {
    const line = getLogLine(entry, metadata);
    return entry.type === "goesFirst"
      ? {
          segment: 0,
          turn: undefined,
          text: line.text,
        }
      : {
          segment: segments.get(entry) ?? line.turn,
          turn: line.turn,
          text: line.text,
        };
  });
}

/** The clues of the game so far, for the clue log. */
export function getClueLogEntries(
  state: State,
  variant: Variant,
  colorblindMode: boolean,
): readonly ClueLogEntry[] {
  const { playerNames } = state.metadata;
  return state.visibleState!.clues.map((clue) => ({
    segment: clue.segment,
    turn: clue.segment + 1,
    giverName: playerNames[clue.giver] ?? "",
    targetName: playerNames[clue.target] ?? "",
    clueName: getClueName(clue, variant),
    marker: getClueMarker(variant, clue, colorblindMode),
    touchedCards: clue.list,
    missedCards: clue.negativeList,
  }));
}

/**
 * For each strike box, the segment of its strike, as the classic screen's strike boxes have them.
 * In a replay, the boxes also stand for the strikes that come later, except in a spoiler-free
 * review. The strikes are hidden from the players in "Throw It in a Hole" variants. A hypothetical
 * has a timeline, so its boxes stand for its own strikes.
 */
export function getStrikeSegments(
  state: State,
  variant: Variant,
): ReadonlyArray<number | undefined> {
  if (isScoreHidden(state, variant)) {
    return [];
  }

  const { strikes } =
    state.replay.shared?.spoilerFree === true
      ? state.visibleState!
      : getNewestState(state.replay, state.ongoingGame);
  return strikes.map((strike) => strike.segment);
}

function getHandView(empathy: boolean, includesNotes: boolean): HandView {
  if (!empathy) {
    return "viewer";
  }
  return includesNotes ? "notes" : "player";
}
