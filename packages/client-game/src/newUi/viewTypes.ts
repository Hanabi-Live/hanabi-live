// The types of what the redesigned game screen shows. The view functions (see "screenView.ts" and
// "tableView.ts") make them from the game state, and the components draw them.

import type {
  CardOrder,
  CardState,
  PlayerIndex,
  Rank,
  StackDirection,
  Suit,
  SuitIndex,
  Variant,
} from "@hanabi-live/game";
import type { TurnWarning as GameTurnWarning } from "../turnWarning.ts";

/**
 * What colorblind mode shows on a clue color, as the classic screen does: the pip of the color's
 * suit, or the color's abbreviation in a dual-color variant, where a color stands for many suits.
 */
export type ColorSymbol =
  | { readonly type: "pip"; readonly suit: Suit; readonly variant: Variant }
  | { readonly type: "text"; readonly text: string };

/** What a badge on the edge of a clue token shows. */
export type ClueBadgeView =
  | { readonly type: "mark"; readonly mark: string }
  | { readonly type: "fill"; readonly fill: string };

/**
 * The clue that a marker on a card shows: a color, a rank, or the animal of a clue that the viewer
 * may not see (in some variants).
 */
export type ClueMarkerView =
  | {
      readonly type: "color";
      readonly name: string;
      readonly fill: string;

      /** The symbol on the color in colorblind mode. */
      readonly symbol?: ColorSymbol;
    }
  | { readonly type: "rank"; readonly label: string }
  | {
      readonly type: "sound";
      readonly emoji: string;

      /**
       * The badge on the token's edge that says which type of clue the animal stands for: a mark,
       * such as "#" for "some number", or a fill, such as every color for "some color". The clue
       * log's discs are too small to show it.
       */
      readonly badge?: ClueBadgeView;
    };

/** The token of a clue on a card that the clue touched. */
export interface CardClueMarker {
  readonly marker: ClueMarkerView;

  /** Whether an earlier clue touched the card too. Then the token is a dot, without a point. */
  readonly touchedBefore: boolean;

  /**
   * Whether the viewer's note marks the card as chop moved, with the H-Group conventions setting. A
   * token that touches it for the first time has a dashed ring, between the solid ring of a new
   * card and the dot of a card touched before, as the classic screen's arrow is a lighter gray, so
   * that the viewer sees that the clue may only confirm the chop move.
   */
  readonly chopMoved?: boolean;
}

export interface ClueLogEntry {
  /** The segment on which the clue was given. */
  readonly segment: number;
  readonly turn: number;
  readonly giverName: string;
  readonly targetName: string;

  /** The clue as words, such as "Red" or "3". */
  readonly clueName: string;
  readonly marker: ClueMarkerView;

  /** The cards that the clue touched. */
  readonly touchedCards: readonly CardOrder[];

  /** The other cards in the hand that got the clue. */
  readonly missedCards: readonly CardOrder[];
}

/** A line of the action log. */
export interface ActionLogEntry {
  /** The segment that shows the game just after the action. */
  readonly segment: number;

  /** The turn of the action, or nothing for a line about the start of the game. */
  readonly turn: number | undefined;
  readonly text: string;
}

/**
 * How a hand shows its cards: as the viewer sees them, as their player sees them ("empathy"), or as
 * their player sees them with the viewer's notes, as the viewer's own hand does.
 */
export type HandView = "viewer" | "player" | "notes";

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

export interface StackView {
  readonly suitIndex: SuitIndex;

  /** The rank on top of the stack, or `undefined` before the stack starts. */
  readonly topRank: Rank | undefined;

  /** The card on top of the stack, so that a card can move between a hand and the stack. */
  readonly topOrder: CardOrder | undefined;

  /**
   * The rank of the card under the top card, or `undefined` when the top card is the first. It
   * shows while a newly played card moves onto the stack.
   */
  readonly belowRank: Rank | undefined;

  /** The number of cards on the stack. */
  readonly count: number;

  /**
   * The rank that the stack base shows, as on the classic screen. In a hypothetical, it is the rank
   * that the stack base was changed into. Otherwise, it is the rank that the viewer's note gives
   * the stack base, in a game that is still going: in "Throw It in a Hole" variants, players note
   * what they think the hole holds.
   */
  readonly baseRank: Rank | undefined;

  /**
   * The label on the stack, or an empty string: which way it goes in "Up or Down" variants and for
   * a reversed suit, or which ranks it can start with in "Sudoku" variants (see "stackLabels.ts").
   */
  readonly label: string;
}

/**
 * The hole of a "Throw It in a Hole" variant, where the players' played cards go: the card that
 * went into it last, and what the viewer knows of it.
 */
export interface HoleView {
  readonly topOrder: CardOrder;
  readonly topSuitIndex: SuitIndex | undefined;
  readonly topRank: Rank | undefined;
}

/** The suits and ranks that the cards left in the deck can still be. */
export interface DeckEmpathy {
  /** The pips on the deck's face. They have no bubble: the deck has its own (`possibleCards`). */
  readonly pips: CardPipsView;

  /** The exact cards that the deck can still hold, for the bubble of possible cards. */
  readonly possibleCards: PossibleCardsView;
}

export interface DiscardView {
  readonly order: CardOrder;
  readonly suitIndex: SuitIndex | undefined;
  readonly rank: Rank | undefined;
}

/**
 * The note after the slot on a moved card's tab: "misplayed" for a misplayed card, "blind" for a
 * card that was played without a clue, and "clued" for a discarded card that had a clue.
 */
export type MovedCardLabel = "misplayed" | "blind" | "clued";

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

/**
 * A large mark over a card, from a keyword in the viewer's note, as on the classic screen. A note
 * with several keywords shows each of their marks, in this order.
 */
export const NOTE_MARKS = [
  "trash",
  "fix",
  "spook",
  "exclamationMark",
  "questionMark",
] as const;

export type NoteMark = (typeof NOTE_MARKS)[number];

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
export interface RemovedCardView {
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

/**
 * A warning for the current player, from the H-Group conventions (see "../turnWarning.ts"). The
 * clue tokens already show when the team cannot clue.
 */
export type TurnWarning = Exclude<GameTurnWarning, "noClues">;

/** The cards of a player's hand as they would be after a clue that the viewer is choosing. */
export interface CluePreview {
  readonly target: PlayerIndex;
  readonly deck: readonly CardState[];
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
