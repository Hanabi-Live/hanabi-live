// What a click on a card does, on both game screens. These functions only decide; each screen
// carries out the result (see "newUi/GameScreen.tsx", "oldUi/HanabiCardClick.ts", and
// "oldUi/HanabiCardClickSpeedrun.ts").

import type {
  CardIdentity,
  CardOrder,
  Clue,
  ClueType,
  PlayerIndex,
  Variant,
} from "@hanabi-live/game";
import {
  START_CARD_RANK,
  getClueCost,
  isCardDiscarded,
  isCardPlayed,
  isDiscardAllowed,
  newColorClue,
  newRankClue,
} from "@hanabi-live/game";
import { isStackBase, takesNote } from "./cardOrders.ts";
import {
  LEFT_MOUSE_BUTTON,
  MIDDLE_MOUSE_BUTTON,
  RIGHT_MOUSE_BUTTON,
} from "./constants.ts";
import { movesInHypothetical } from "./controlsHypothetical.ts";
import { getLastClueType, isClueTypeAllowed } from "./isClueAllowed.ts";
import {
  getColorForSpeedrunClue,
  getRankForSpeedrunClue,
} from "./speedrunClue.ts";
import type { State } from "./types/State.ts";

/** The button and the keys of a mouse click. */
export interface CardClick {
  readonly button: number;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

export type CardCommand =
  /** Opens the box to type our note on the card in. */
  | { readonly type: "editNote" }
  /** Changes the card into another, in a hypothetical. */
  | { readonly type: "morph" }
  /** Shows a turn in the replay. */
  | { readonly type: "showSegment"; readonly segment: number }
  /** Shows a turn in the replay, and points the arrow at the card, so that it is easy to find. */
  | { readonly type: "showCard"; readonly segment: number }
  /**
   * Shows the turn on which a card was drawn, and then the next turn, so that the card moves into
   * its hand. The arrow points at the card.
   */
  | { readonly type: "showDraw"; readonly segment: number }
  | { readonly type: "play" | "discard" }
  | {
      readonly type: "clue";
      readonly receiverIndex: PlayerIndex;
      readonly clue: Clue;
    }
  /** The clue tokens, or the type of the last clue, do not allow the move. */
  | { readonly type: "refuse"; readonly reason: "clueTokens" | "clueType" };

export interface CardClickContext {
  readonly state: State;
  readonly variant: Variant;

  /** The identity of each card, as the screen shows it. */
  readonly identities: readonly CardIdentity[];

  /**
   * The clue chosen in the open clue menu, if any. A speedrun click gives it when it touches the
   * card, as the classic screen does with its pressed clue button.
   */
  readonly chosenClue?: Clue;
}

function hasModifier(click: CardClick): boolean {
  return click.ctrlKey || click.shiftKey || click.altKey || click.metaKey;
}

function isOnlyCtrl(click: CardClick): boolean {
  return click.ctrlKey && !click.shiftKey && !click.altKey && !click.metaKey;
}

function isOnlyAlt(click: CardClick): boolean {
  return click.altKey && !click.ctrlKey && !click.shiftKey && !click.metaKey;
}

/**
 * Whether clicks on cards make moves at once, as the speedrun controls do: a left-click plays our
 * card or gives a teammate a color clue, and a right-click discards our card or gives a teammate a
 * rank clue. It applies only to the players of a game.
 */
export function usesSpeedrunClicks(
  state: State,
  speedrunFeatures: boolean,
): boolean {
  return speedrunFeatures && state.playing;
}

/** A speedrun click on a teammate's card that no clue of its type touches, such as a brown card. */
interface NoClue {
  readonly type: "noClue";
}

/**
 * The move that a speedrun click makes when the mouse button goes down, if any (see
 * `usesSpeedrunClicks`). It applies to the cards in the hands of the game as it stands. The classic
 * screen does nothing after a click that gives no clue, and the New UI edits the card's note (see
 * `getSpeedrunCommand`).
 */
export function getSpeedrunMove(
  click: CardClick,
  order: CardOrder,
  { state, variant, identities, chosenClue }: CardClickContext,
): CardCommand | NoClue | undefined {
  const { ongoingGame, metadata } = state;
  // In the in-game replay, a click still makes a move. The location below is from the game as it
  // stands, so a card that has left its hand since makes none.
  if (hasModifier(click) || state.replay.hypothetical !== undefined) {
    return undefined;
  }

  const location = ongoingGame.deck[order]?.location;
  if (typeof location !== "number") {
    return undefined;
  }

  if (location === metadata.ourPlayerIndex) {
    if (click.button === LEFT_MOUSE_BUTTON) {
      return { type: "play" };
    }
    if (click.button === RIGHT_MOUSE_BUTTON) {
      return isDiscardAllowed(ongoingGame.clueTokens, variant)
        ? { type: "discard" }
        : {
            type: "refuse",
            reason: "clueTokens",
          };
    }
    return undefined;
  }

  const identity = identities[order];
  let clue: Clue | undefined;
  if (click.button === LEFT_MOUSE_BUTTON) {
    const refusal = getClueRefusal("color", state, variant);
    if (refusal !== undefined) {
      return refusal;
    }
    const color = getColorForSpeedrunClue(
      variant,
      identity?.suitIndex,
      identity?.rank,
      chosenClue?.type === "color" ? chosenClue.value : undefined,
    );
    clue = color === undefined ? undefined : newColorClue(color);
  } else {
    // It is not possible to clue a START card with a rank clue. A card of unknown rank gets no
    // clue, so that a right-click edits its note instead.
    if (
      click.button !== RIGHT_MOUSE_BUTTON
      || identity?.rank === undefined
      || identity.rank === START_CARD_RANK
    ) {
      return undefined;
    }
    const refusal = getClueRefusal("rank", state, variant);
    if (refusal !== undefined) {
      return refusal;
    }
    const rank = getRankForSpeedrunClue(
      variant,
      identity.suitIndex,
      identity.rank,
      chosenClue?.type === "rank" ? chosenClue.value : undefined,
    );
    clue = rank === undefined ? undefined : newRankClue(rank);
  }

  return clue === undefined
    ? { type: "noClue" }
    : {
        type: "clue",
        receiverIndex: location,
        clue,
      };
}

/** Why the clue tokens or the type of the last clue do not allow a clue, if they do not. */
function getClueRefusal(
  clueType: ClueType,
  { ongoingGame }: State,
  variant: Variant,
): CardCommand | undefined {
  if (ongoingGame.clueTokens < getClueCost(variant)) {
    return {
      type: "refuse",
      reason: "clueTokens",
    };
  }
  return isClueTypeAllowed(
    clueType,
    getLastClueType(ongoingGame.clues),
    variant,
  )
    ? undefined
    : {
        type: "refuse",
        reason: "clueType",
      };
}

/**
 * The move that a speedrun click makes on the New UI, if any. A right-click that gives no clue
 * edits the card's note there (see "newUi/rightClickNote.ts").
 */
export function getSpeedrunCommand(
  click: CardClick,
  order: CardOrder,
  context: CardClickContext,
): CardCommand | undefined {
  const move = getSpeedrunMove(click, order, context);
  return move?.type === "noClue" ? undefined : move;
}

/**
 * What a click on a card does, after the mouse button comes up: a left-click (or a tap), a middle
 * click, or a right-click. A right-click that this does not handle edits the card's note (see
 * "newUi/rightClickNote.ts").
 */
export function getCardClickCommand(
  click: CardClick,
  order: CardOrder,
  { state, variant }: CardClickContext,
  speedrunClicks: boolean,
): CardCommand | undefined {
  const stackBase = isStackBase(order, variant);

  // Ctrl + left-click also edits the note, since some Mac computers have no right-click.
  if (
    click.button === LEFT_MOUSE_BUTTON
    && isOnlyCtrl(click)
    && !state.finished
    && takesNote(order, variant)
  ) {
    return { type: "editNote" };
  }

  // Speedrun clicks replace the other clicks.
  if (speedrunClicks) {
    return undefined;
  }

  if (click.button === RIGHT_MOUSE_BUTTON) {
    return isOnlyAlt(click) && movesInHypothetical(state)
      ? { type: "morph" }
      : undefined;
  }

  const cardState = state.visibleState?.deck[order];
  if (stackBase || cardState === undefined) {
    return undefined;
  }

  // A middle click shows the turn on which the card was first clued. The turn after the clue shows
  // it.
  if (click.button === MIDDLE_MOUSE_BUTTON) {
    return hasModifier(click) || cardState.segmentFirstClued === undefined
      ? undefined
      : {
          type: "showSegment",
          segment: cardState.segmentFirstClued + 1,
        };
  }

  if (
    click.button !== LEFT_MOUSE_BUTTON
    || click.ctrlKey
    || click.shiftKey
    || click.metaKey
  ) {
    return undefined;
  }

  // Alt + click shows the card being drawn into its hand. A card of the first deal was drawn before
  // the first turn.
  if (click.altKey) {
    return cardState.segmentDrawn === undefined
      ? {
          type: "showCard",
          segment: 0,
        }
      : {
          type: "showDraw",
          segment: cardState.segmentDrawn,
        };
  }

  // A click on a played or discarded card shows the turn on which it left its hand.
  if (isCardPlayed(cardState) && cardState.segmentPlayed !== undefined) {
    return {
      type: "showCard",
      segment: cardState.segmentPlayed,
    };
  }
  if (isCardDiscarded(cardState) && cardState.segmentDiscarded !== undefined) {
    return {
      type: "showCard",
      segment: cardState.segmentDiscarded,
    };
  }

  return undefined;
}
