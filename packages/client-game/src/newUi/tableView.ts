// What the redesigned game screen shows, worked out from the game state. These functions do not
// touch React or the page, so that they can be tested on their own.

import type {
  CardIdentity,
  CardOrder,
  CardState,
  Clue,
  ColorIndex,
  GameMetadata,
  GameState,
  MsgClue,
  PlayerIndex,
  Rank,
  StackDirection,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import {
  CardStatus,
  MAX_CLUES,
  START_CARD_RANK,
  cardsReducer,
  getClueCost,
  getTotalCardsInDeck,
  isCardClued,
  isCardInverted,
  isCardTouchedByClue,
  isDiscardAllowed,
  isHandLocked,
} from "@hanabi-live/game";
import {
  PipState,
  getCardBorderPresentation,
  getCardIdentityToShow,
  getCardPipPresentation,
  isCardIdentityFromNote,
} from "../cardPresentation.ts";
import { shouldFadeTrash } from "../fadeTrash.ts";
import type { CardNote } from "../types/CardNote.ts";
import { sortBySuitDisplayOrder } from "./suitOrder.ts";

/**
 * A large mark over a card, from a keyword in the viewer's note, as on the classic screen. A note
 * with several keywords shows each of their marks, in this order.
 */
const NOTE_MARKS = [
  "trash",
  "fix",
  "spook",
  "exclamationMark",
  "questionMark",
] as const;

export type NoteMark = (typeof NOTE_MARKS)[number];

/** The keyword in a note that shows each mark. */
const NOTE_MARK_KEYWORDS = {
  trash: "knownTrash",
  fix: "needsFix",
  spook: "spook",
  exclamationMark: "exclamationMark",
  questionMark: "questionMark",
} as const satisfies Record<NoteMark, keyof CardNote>;

/** A border in another color than the clue color, from a keyword in the viewer's note. */
export type NoteBorder = "chopMoved" | "finessed" | "discardPermission";

/** How a card in a hand looks. */
export interface CardView {
  readonly order: CardOrder;

  /**
   * The suit and rank on the card's face; either is `undefined` when the viewer does not know it.
   */
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;

  /**
   * Whether the card shows as clued: it is raised and has a border in the clue color. As on the
   * classic screen, a "clued" note marks an unclued card as clued, and an "unclued" note does the
   * opposite.
   */
  readonly clued: boolean;

  /** The border that a note gives a card that does not show as clued. */
  readonly noteBorder: NoteBorder | undefined;

  /** The last copy of a card that still needs to be played. */
  readonly critical: boolean;

  /** Whether the card shows faded, because it can no longer be played (see `shouldFadeTrash`). */
  readonly trash: boolean;

  /** The large marks that the viewer's note shows over the card. */
  readonly noteMarks: readonly NoteMark[];

  /**
   * Whether the card shows a trash badge, because the clues prove to its holder that it is trash.
   * As on the classic screen, it shows with or without the empathy view.
   */
  readonly trashIcon: boolean;

  /**
   * For a card that its holder cannot see: what the clues and the other cards tell them about it.
   * It is `undefined` when it would tell the holder nothing that the card face does not.
   */
  readonly pips: CardPipsView | undefined;

  /** Whether the viewer's note changes the suit or rank that the card face shows. */
  readonly identityFromNote: boolean;

  /** Whether a "blank" note makes the card look like the back of a card, as in the deck. */
  readonly blank: boolean;

  /**
   * Whether the viewer cannot see a card that is not in an empathy view, such as a card drawn in a
   * hypothetical that hides the drawn cards. It shows its back.
   */
  readonly hidden: boolean;

  /**
   * Whether the card shows a question mark, because discarding it now would discard the second copy
   * of a card that the team still needs (the H-Group's "double discard avoidance").
   */
  readonly doubleDiscard: boolean;

  /**
   * Whether the card shows a yellow exclamation mark, because it is an unclued card of an inverted
   * suit on chop: a discard would play it. It shows with the H-Group conventions setting.
   */
  readonly invertedChop: boolean;

  /** The direction of the play stack of the suit that the card face shows. */
  readonly stackDirection: StackDirection | undefined;
}

/**
 * What the face of a card takes from its view: every field but `order`. Each place that draws a
 * card of a hand spreads it into `CardFace`, so that a new field reaches all of them.
 */
export function getCardFaceProps(card: CardView): Omit<CardView, "order"> {
  const { order: _order, ...face } = card;
  return face;
}

/** A suit or a rank that a card can be, as a pip on the card. */
interface PipView {
  /**
   * What rules out every card that the pip would make, though the clues allow them: "seen" when the
   * holder sees every copy of them, and "note" when the identity in the note on the card is needed
   * to rule them out. It is `undefined` when the card can still be one of them.
   */
  readonly ruledOutBy: RuledOutBy | undefined;

  /** Whether a clue of this color or rank touched the card. */
  readonly positive: boolean;
}

export interface SuitPipView extends PipView {
  readonly suitIndex: SuitIndex;
}

export interface RankPipView extends PipView {
  readonly rank: Rank;
}

/**
 * What a card that its holder cannot see shows about it. The lists of suits and ranks are empty
 * when the card face already shows that part. When the clues leave a set of cards that separate
 * suits and ranks cannot show, such as "any red card, or a blue 1", the card shows rows instead:
 * each row lists suits with the ranks that they can be.
 */
export interface CardPipsView {
  readonly suits: readonly SuitPipView[];
  readonly ranks: readonly RankPipView[];
  /**
   * The bubble that shows every card that this card can be, while the viewer holds the pointer down
   * on the card or holds Space over it.
   */
  readonly bubble: PossibleCardsView | undefined;
}

/** A suit that the clues allow, with the ranks that the card can be and the ones that it cannot. */
interface PossibleSuitView extends SuitPipView {
  /** The ranks that the card can be in this suit. */
  readonly ranks: readonly Rank[];

  /** The cards of this suit that the clues allow, but that the card cannot be. */
  readonly removed: readonly RemovedCardView[];
}

/** What rules out a card that the clues allow. */
export type RuledOutBy = "seen" | "note";

/** A card that the clues allow, but that the card cannot be. */
interface RemovedCardView {
  readonly rank: Rank;

  /**
   * What rules it out: "seen" when the holder sees every copy of it, and "note" when the identity
   * in the note on the card leaves it out.
   */
  readonly by: RuledOutBy;
}

export interface PossibleCardsView {
  /**
   * The suits that the clues allow, in the variant's order. A suit is ruled out when the card
   * cannot be any of its cards.
   */
  readonly suits: readonly PossibleSuitView[];
}

interface CardViewOptions {
  readonly gameState: GameState;
  readonly cardState: CardState;
  readonly cardIdentity: CardIdentity;

  /** The identity that a hypothetical shows the card as. A blank one keeps the card blank. */
  readonly morphedIdentity?: CardIdentity;

  readonly note: CardNote;
  readonly variant: Variant;

  /**
   * Whether the card is in the viewer's own hand, so that they see only what its clues tell them.
   */
  readonly empathy: boolean;

  /** Whether the empathy view also applies the viewer's note, as it does on the viewer's hand. */
  readonly empathyIncludesNotes?: boolean;

  /**
   * Whether the card shows its identity once the game reveals it, even on a turn before that. As on
   * the classic screen, the viewer's own hand does this, so that a replay shows what each card was.
   */
  readonly showsRevealedIdentity?: boolean;

  readonly finished: boolean;

  /**
   * Whether the viewer turned on the H-Group conventions setting, in a variant that is not hard.
   */
  readonly hGroupConventions?: boolean;

  /** Whether the card is the chop of its hand: its oldest unclued card. */
  readonly onChop?: boolean;
}

export function getCardView({
  gameState,
  cardState,
  cardIdentity,
  morphedIdentity,
  note,
  variant,
  empathy,
  empathyIncludesNotes = false,
  showsRevealedIdentity = false,
  finished,
  hGroupConventions = false,
  onChop = false,
}: CardViewOptions): CardView {
  const identityOptions = {
    cardIdentity,
    state: cardState,
    note,
    empathy: empathy && !showsRevealedIdentity,
    empathyIncludesNotes,
    morphedIdentity,
    isStackBase: false,
    finished,
  };
  // As on the classic screen, the marks of a note stay off an empathy view that leaves out notes,
  // and off a finished game.
  const showsNoteMarks = (!empathy || empathyIncludesNotes) && !finished;

  // A "blank" note shows the card as one that nobody knows.
  const blank = showsNoteMarks && note.blank;
  const shownIdentity = blank
    ? undefined
    : getCardIdentityToShow(identityOptions);
  const identity = shownIdentity ?? {
    suitIndex: undefined,
    rank: undefined,
  };
  const { suitIndex, rank } = identity;
  // As on the classic screen, a card that a hypothetical keeps blank (such as a hidden drawn card)
  // shows its back, also in an empathy view.
  const morphedBlank =
    morphedIdentity !== undefined
    && morphedIdentity.suitIndex === undefined
    && morphedIdentity.rank === undefined;
  const hidden =
    morphedBlank
    || (!empathy && !blank && suitIndex === undefined && rank === undefined);

  const status =
    suitIndex === undefined || rank === undefined
      ? CardStatus.NeedsToBePlayed
      : gameState.cardStatus[suitIndex][rank];

  // As on the classic screen, a card shows no pips when a "blank" note asks for the card to look
  // like the deck.
  const pips =
    empathy && !blank && !morphedBlank
      ? getPipsView(variant, cardState, note, {
          suitIndex,
          rank,
        })
      : undefined;

  const clued = isCardClued(cardState);
  const border = getCardBorderPresentation(cardState, note, finished);
  const noteMarks = showsNoteMarks
    ? NOTE_MARKS.filter((mark) => note[NOTE_MARK_KEYWORDS[mark]])
    : [];
  const markedTrash = noteMarks.includes("trash");
  const trashIcon = !markedTrash && cardState.isKnownTrashFromEmpathy;
  const critical = status === CardStatus.Critical;
  // The critical badge says more, so it wins.
  const invertedChop =
    hGroupConventions
    && onChop
    && !clued
    && !critical
    && suitIndex !== undefined
    && rank !== undefined
    && isCardInverted(variant, suitIndex, rank);

  return {
    order: cardState.order,
    suitIndex,
    rank,
    clued: border.clued,
    noteBorder: getNoteBorder(border),
    critical,
    // As on the classic screen, a card fades only for what it shows or for a note that marks it as
    // trash. A card whose identity does not show stays at full strength, even when the holder knows
    // that it is trash: its badge says so.
    trash: shouldFadeTrash({
      trash: status === CardStatus.Trash,
      markedTrash,
      markedFix: noteMarks.includes("fix"),
      clued,
      positivelyClued: cardState.numPositiveClues > 0,
      note,
      throwItInAHole: variant.throwItInAHole,
    }),
    noteMarks,
    trashIcon,
    pips,
    identityFromNote:
      shownIdentity !== undefined && isCardIdentityFromNote(identityOptions),
    blank,
    hidden,
    // As on the classic screen, the question mark leaves out the cards that already show a reason
    // to keep or discard them.
    doubleDiscard:
      hGroupConventions
      && cardState.inDoubleDiscard
      && !critical
      && !trashIcon
      && !markedTrash
      && !border.clued
      && !invertedChop,
    invertedChop,
    stackDirection:
      suitIndex === undefined
        ? undefined
        : gameState.playStackDirections[suitIndex],
  };
}

/** Returns what a card shows about what its holder knows (see `CardPipsView`). */
function getPipsView(
  variant: Variant,
  cardState: CardState,
  note: CardNote,
  {
    suitIndex,
    rank,
  }: {
    readonly suitIndex: SuitIndex | undefined;
    readonly rank: Rank | undefined;
  },
): CardPipsView | undefined {
  // The pips are the suits and ranks that the clues allow. The note fades the ones that it rules
  // out, as the bubble does, instead of hiding them.
  const presentation = getCardPipPresentation(variant, cardState, note, true);
  const ruledOut = getRuledOutCards(cardState, note);
  const suits =
    suitIndex === undefined
      ? sortBySuitDisplayOrder(
          variant,
          getShownPips(presentation.suitPips),
          (pip) => pip.suitIndex,
        ).map((pip) => ({
          ruledOutBy: getPipRuledOutBy(
            cardState.possibleCardsFromClues
              .filter(([cardSuitIndex]) => cardSuitIndex === pip.suitIndex)
              .map(([cardSuitIndex, cardRank]) =>
                ruledOut(cardSuitIndex, cardRank),
              ),
          ),
          positive: pip.positive,
          suitIndex: pip.suitIndex as SuitIndex,
        }))
      : [];
  const ranks =
    rank === undefined
      ? getShownPips(presentation.rankPips).map((pip) => ({
          ruledOutBy: getPipRuledOutBy(
            cardState.possibleCardsFromClues
              .filter(([, cardRank]) => cardRank === pip.rank)
              .map(([cardSuitIndex, cardRank]) =>
                ruledOut(cardSuitIndex, cardRank),
              ),
          ),
          positive: pip.positive,
          rank: pip.rank,
        }))
      : [];

  return suits.length === 0 && ranks.length === 0
    ? undefined
    : {
        suits,
        ranks,
        bubble: getPossibleCardsView(variant, cardState, note),
      };
}

/**
 * Returns the bubble of every card that a card can be (see `PossibleCardsView`). It shows the cards
 * that the clues allow, and marks the ones that the holder sees every copy of. It also applies the
 * identity in the card's note, unless that leaves no card.
 */
function getPossibleCardsView(
  variant: Variant,
  cardState: CardState,
  note: CardNote,
): PossibleCardsView {
  const fromClues = cardState.possibleCardsFromClues;
  const ruledOut = getRuledOutCards(cardState, note);

  // The rows leave out the note, so that a suit that only the note rules out keeps its row.
  const rows =
    getCardPipPresentation(variant, cardState, note, true, {
      rowPerSuit: true,
    }).possibilityRows ?? [];

  return {
    suits: sortBySuitDisplayOrder(
      variant,
      rows.flatMap((row) => row.suitPips),
      (pip) => pip.suitIndex,
    )
      .map((pip) => {
        const ranks: Rank[] = [];
        const removed: RemovedCardView[] = [];
        for (const [suitIndex, rank] of fromClues) {
          if (suitIndex !== pip.suitIndex) {
            continue;
          }
          const by = ruledOut(suitIndex, rank);
          if (by === undefined) {
            ranks.push(rank);
          } else {
            removed.push({
              rank,
              by,
            });
          }
        }
        return {
          suitIndex: pip.suitIndex as SuitIndex,
          ruledOutBy:
            ranks.length > 0
              ? undefined
              : getPipRuledOutBy(removed.map((card) => card.by)),
          positive: pip.positive,
          ranks,
          removed,
        };
      })
      .filter((suit) => suit.ranks.length > 0 || suit.removed.length > 0),
  };
}

/**
 * Returns what rules out a pip, from what rules out each card that it would make (see
 * `PipView.ruledOutBy`). The cards that the holder sees are a fact, so they win when they alone
 * rule out the pip.
 */
function getPipRuledOutBy(
  cards: ReadonlyArray<RuledOutBy | undefined>,
): RuledOutBy | undefined {
  if (cards.includes(undefined)) {
    return undefined;
  }
  return cards.every((by) => by === "seen") ? "seen" : "note";
}

/**
 * Returns what rules out a card that the clues allow: "seen" when the holder sees every copy of it,
 * "note" when the identity in the note on the card leaves it out, or `undefined` when the card can
 * be it. The note applies only when it leaves at least one card and rules out at least one.
 */
function getRuledOutCards(
  cardState: CardState,
  note: CardNote,
): (suitIndex: number, rank: Rank) => RuledOutBy | undefined {
  const holderCards = new Set(
    cardState.possibleCardsForEmpathy.map(([suitIndex, rank]) =>
      cardKey(suitIndex, rank),
    ),
  );
  const noteCards = new Set(
    note.possibilities.map(([suitIndex, rank]) => cardKey(suitIndex, rank)),
  );
  const fromVisibleCards = cardState.possibleCardsFromClues.filter(
    ([suitIndex, rank]) => holderCards.has(cardKey(suitIndex, rank)),
  );
  const fromNote = fromVisibleCards.filter(([suitIndex, rank]) =>
    noteCards.has(cardKey(suitIndex, rank)),
  );
  const appliesNote =
    fromNote.length > 0 && fromNote.length < fromVisibleCards.length;

  return (suitIndex, rank) => {
    const key = cardKey(suitIndex, rank);
    if (!holderCards.has(key)) {
      return "seen";
    }
    if (appliesNote && !noteCards.has(key)) {
      return "note";
    }
    return undefined;
  };
}

function cardKey(suitIndex: number, rank: Rank): string {
  return `${suitIndex},${rank}`;
}

/**
 * The pips that a card shows: the ones that the clues allow, with the ones that the holder ruled
 * out. One pip alone tells the holder nothing that the clues did not, so it does not show.
 */
function getShownPips<T extends { readonly state: PipState }>(
  pips: readonly T[],
): readonly T[] {
  const shown = pips.filter((pip) => pip.state !== PipState.Hidden);
  return shown.length > 1 ? shown : [];
}

function getNoteBorder(
  border: ReturnType<typeof getCardBorderPresentation>,
): NoteBorder | undefined {
  if (border.finessed) {
    return "finessed";
  }
  if (border.discardPermission) {
    return "discardPermission";
  }
  if (border.chopMoved) {
    return "chopMoved";
  }
  return undefined;
}

/**
 * Returns the cards in a hand that a clue would touch, from the identities that we can see.
 * `isTouched` decides whether the clue touches an identity.
 */
export function getTouchedCards(
  variant: Variant,
  hand: readonly CardOrder[],
  cardIdentities: readonly CardIdentity[],
  clue: Clue,
  isTouched: typeof isCardTouchedByClue = isCardTouchedByClue,
): readonly CardOrder[] {
  return hand.filter((order) => {
    const identity = cardIdentities[order];
    return (
      identity?.suitIndex !== undefined
      && identity.rank !== undefined
      && isTouched(variant, clue, identity.suitIndex, identity.rank)
    );
  });
}

/**
 * Returns the cards of the game as they would be after a clue that the viewer is choosing, so that
 * the target's hand can show what the clue would tell them, as on the classic screen.
 */
export function getCluePreviewDeck(
  gameState: GameState,
  metadata: GameMetadata,
  variant: Variant,
  {
    giver,
    target,
    clue,
    touched,
  }: {
    readonly giver: PlayerIndex;
    readonly target: PlayerIndex;
    readonly clue: Clue;
    readonly touched: readonly CardOrder[];
  },
): readonly CardState[] {
  const msgClue: MsgClue =
    clue.type === "color"
      ? {
          type: "color",
          color: variant.clueColors.findIndex(
            (color) => color.name === clue.value.name,
          ) as ColorIndex,
        }
      : {
          type: "rank",
          rank: clue.value,
        };
  return cardsReducer(
    gameState.deck,
    {
      type: "clue",
      clue: msgClue,
      playerIndex: giver,
      orders: touched,
      receiverIndex: target,
      ignoreNegative: false,
    },
    gameState,
    metadata,
  );
}

/** The note on a card that has none. */
export const BLANK_NOTE = {
  possibilities: [],
  knownTrash: false,
  needsFix: false,
  questionMark: false,
  exclamationMark: false,
  spook: false,
  chopMoved: false,
  finessed: false,
  discardPermission: false,
  blank: false,
  unclued: false,
  clued: false,
  text: "",
} as const satisfies CardNote;

/**
 * A warning for the current player, from the H-Group conventions: the team has the most clues, so
 * they cannot discard; their hand is locked, so they may not be able to discard; or the last player
 * discarded a card that may be the other copy of a card in their hand. The classic screen shows the
 * last two under the current player's name.
 */
export type TurnWarning = "maxClues" | "locked" | "doubleDiscard";

/**
 * Returns the warning for the current player. There is none when the team cannot clue, which the
 * clue tokens already show.
 */
export function getTurnWarning(
  gameState: GameState,
  variant: Variant,
): TurnWarning | undefined {
  const { currentPlayerIndex } = gameState.turn;
  const hand =
    currentPlayerIndex === undefined
      ? undefined
      : gameState.hands[currentPlayerIndex];
  if (hand === undefined || gameState.clueTokens < getClueCost(variant)) {
    return undefined;
  }

  // The player cannot discard, so a warning about a discard does not matter.
  if (!isDiscardAllowed(gameState.clueTokens, variant)) {
    return "maxClues";
  }

  if (isHandLocked(hand, gameState.deck)) {
    return "locked";
  }

  return gameState.stats.doubleDiscardCard === undefined
    ? undefined
    : "doubleDiscard";
}

/**
 * Returns why a player cannot discard at the maximum clues, such as "The team has all 8 clue
 * tokens, so Alice cannot discard.". The tooltips of the discard pile and of the "8 Clues" warning
 * show it.
 */
export function getNoDiscardText(name: string): string {
  return `The team has all ${MAX_CLUES} clue tokens, so ${name} cannot discard.`;
}

/** The letters that take "an" before a card's name, such as "an orange 3". */
const VOWELS: ReadonlySet<string> = new Set(["a", "e", "i", "o", "u"]);

/**
 * Returns the warning of a "Double Discard" situation, such as "Alice discarded a yellow 3, which
 * may be in Bob's hand: a "Double Discard" situation.". A misplayed card also goes to the discard
 * pile. The tooltips of the discard pile and of the "Double Discard" warning show it.
 */
export function getDoubleDiscardText(
  gameState: GameState,
  variant: Variant,
  playerNames: readonly string[],
): string | undefined {
  const { doubleDiscardCard } = gameState.stats;
  const { currentPlayerIndex } = gameState.turn;
  if (doubleDiscardCard === undefined || currentPlayerIndex === undefined) {
    return undefined;
  }

  // The last turn was the discard.
  const numPlayers = playerNames.length;
  const name =
    playerNames[(currentPlayerIndex + numPlayers - 1) % numPlayers] ?? "";
  const turnPlayerName = playerNames[currentPlayerIndex] ?? "";
  const card = gameState.deck[doubleDiscardCard];
  const verb = card?.isMisplayed === true ? "misplayed" : "discarded";
  const cardName = getCardName(card, variant);
  return `${name} ${verb} ${cardName}, which may be in ${getPossessive(turnPlayerName)} hand: a "Double Discard" situation.`;
}

/** Returns a card's name with its article, such as "an orange 3", or "a card" if it is unknown. */
function getCardName(card: CardState | undefined, variant: Variant): string {
  const suit =
    card?.suitIndex === undefined ? undefined : variant.suits[card.suitIndex];
  if (suit === undefined || card?.rank === undefined) {
    return "a card";
  }

  const rankName = card.rank === START_CARD_RANK ? "START" : card.rank;
  const cardName = `${suit.displayName.toLowerCase()} ${rankName}`;
  const article = VOWELS.has(cardName.charAt(0)) ? "an" : "a";
  return `${article} ${cardName}`;
}

/** Returns the possessive of a name, such as "Alice's" or "James'". */
function getPossessive(name: string): string {
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}

/**
 * The order of the stack base of a suit. Stack bases use the orders after the final card in the
 * deck.
 */
export function getStackBase(
  variant: Variant,
  suitIndex: SuitIndex,
): CardOrder {
  return (getTotalCardsInDeck(variant) + suitIndex) as CardOrder;
}

/**
 * The order of the stack base of a suit, when it takes notes: only in "Throw It in a Hole"
 * variants, as on the classic screen.
 */
export function getNotedStackBase(
  variant: Variant,
  suitIndex: SuitIndex,
): CardOrder | undefined {
  return variant.throwItInAHole ? getStackBase(variant, suitIndex) : undefined;
}
