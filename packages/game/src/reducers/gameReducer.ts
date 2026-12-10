// Functions for building a game state for every turn.

/* eslint-disable no-param-reassign */

import { assertDefined } from "complete-common";
import type { Draft } from "immer";
import { castDraft, current, original, produce } from "immer";
import { VALID_PLAYER_INDEXES } from "../constants.ts";
import { getVariantByRecipe } from "../gameData.ts";
import type { GameMetadata } from "../interfaces/GameMetadata.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { Variant } from "../interfaces/Variant.ts";
import {
  getCardStatusMap,
  isCardCritical,
  isCardNeededForMaxScore,
} from "../rules/card.ts";
import { isCardClued } from "../rules/cardState.ts";
import {
  getClueCost,
  getNewClueTokensAfterAction,
} from "../rules/clueTokens.ts";
import { isInitialDealFinished } from "../rules/deck.ts";
import {
  getStackDirectionAfterPlay,
  getStackStartRank,
} from "../rules/playStacks.ts";
import { hasReversedSuits } from "../rules/variants/variantIdentity.ts";
import type { CardOrder } from "../types/CardOrder.ts";
import type {
  ActionDiscard,
  ActionMisplay,
  ActionPlay,
  GameAction,
} from "../types/gameActions.ts";
import type { Perspective } from "../types/Perspective.ts";
import { cardsReducer } from "./cardsReducer.ts";
import { ddaReducer } from "./ddaReducer.ts";
import { knownTrashReducer } from "./knownTrashReducer.ts";
import { cardCountsStatsReducer, statsReducer } from "./statsReducer.ts";
import { turnReducer } from "./turnReducer.ts";

/** Computes the next game state from a given action. */
export function gameReducer(
  gameState: GameState,
  action: GameAction,
  perspective: Perspective,
  metadata: GameMetadata,
): GameState {
  return produce(gameState, (draft) => {
    gameReducerFunction(draft, action, perspective, metadata);
  });
}

function gameReducerFunction(
  gameState: Draft<GameState>,
  action: GameAction,
  perspective: Perspective,
  metadata: GameMetadata,
) {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const { cardCounts } = metadata;

  switch (action.type) {
    /**
     * A player just gave a clue:
     *
     * ```ts
     * {
     *   type: "clue",
     *   clue: { type: 0, value: 1 },
     *   playerIndex: 1,
     *   orders: [11],
     *   receiverIndex: 2,
     *   turn: 0,
     * }
     * ```
     */
    case "clue": {
      gameState.clueTokens -= getClueCost(variant);

      assertDefined(
        gameState.turn.segment,
        `A "${action.type}" action happened before all of the initial cards were dealt.`,
      );

      const targetHand = gameState.hands[action.receiverIndex];
      assertDefined(
        targetHand,
        `Failed to find the hand at index: ${action.receiverIndex}`,
      );

      const negativeList =
        action.ignoreNegative === true
          ? []
          : targetHand.filter((i) => !action.orders.includes(i));

      // Even though the objects for each clue type are the exact same, a switch statement is needed
      // to satisfy the TypeScript compiler.
      switch (action.clue.type) {
        case undefined: {
          gameState.clues.push(
            castDraft({
              type: undefined,
              value: undefined,
              visibleType: action.clue.visibleType,
              giver: action.playerIndex,
              target: action.receiverIndex,
              segment: gameState.turn.segment,
              list: action.orders,
              negativeList,
            }),
          );
          break;
        }

        case "color": {
          const clue = castDraft({
            type: action.clue.type,
            color: action.clue.color,
            giver: action.playerIndex,
            target: action.receiverIndex,
            segment: gameState.turn.segment,
            list: action.orders,
            negativeList,
          });
          gameState.clues.push(clue);
          break;
        }

        case "rank": {
          const clue = castDraft({
            type: action.clue.type,
            rank: action.clue.rank,
            giver: action.playerIndex,
            target: action.receiverIndex,
            segment: gameState.turn.segment,
            list: action.orders,
            negativeList,
          });
          gameState.clues.push(clue);
          break;
        }
      }

      gameState.log.push(
        castDraft({
          type: "clue",
          turn: gameState.turn.turnNum + 1,
          action,
          targetHand: [...targetHand],
          perspective,
        }),
      );

      break;
    }

    /**
     * A player just discarded a card, or failed to play it.
     *
     * ```ts
     * {
     *   type: "discard",
     *   playerIndex: 0,
     *   order: 4,
     *   identity: { suitIndex: 2, rank: 1 },
     * }
     * ```
     */
    case "discard":
    case "misplay": {
      // Remove it from the hand.
      const hand = gameState.hands[action.playerIndex];
      assertDefined(
        hand,
        `Failed to find the hand at index: ${action.playerIndex}`,
      );

      const handIndex = hand.indexOf(action.order);
      let slot: number | undefined;
      if (handIndex !== -1) {
        if (!isDeckMove(gameState, action.order)) {
          slot = hand.length - handIndex;
        }
        hand.splice(handIndex, 1);
      }

      if (action.type === "misplay") {
        // We intentionally do not validate the size of the strikes array because we allow more than
        // 3 strikes in hypotheticals.
        gameState.strikes.push({
          order: action.order,
          segment: gameState.turn.segment ?? 1,
        });
      }

      if (
        !throwItInAHolePlayedOrMisplayed(
          gameState,
          action,
          variant,
          perspective,
        )
      ) {
        if (action.identity === undefined) {
          throw new Error("The identity of a discarded card is unknown.");
        }

        // Add it to the discard stacks.
        const discardStack = gameState.discardStacks[action.identity.suitIndex];
        assertDefined(
          discardStack,
          `Failed to find the discard stack at index: ${action.identity.suitIndex}`,
        );

        discardStack.push(action.order);

        // Discarding cards grants clue tokens under certain circumstances.
        gameState.clueTokens = getNewClueTokensAfterAction(
          action,
          gameState.clueTokens,
          variant,
        );
      }

      const cardState = gameState.deck[action.order];
      assertDefined(
        cardState,
        `Failed to find the card state at order: ${action.order}`,
      );

      const touched = isCardClued(cardState);

      // We do not want to include the "(critical)" text for dead suits.
      const critical =
        isCardCritical(
          action.identity?.suitIndex,
          action.identity?.rank,
          gameState.deck,
          gameState.playStackDirections,
          gameState.playStackStarts,
          variant,
          cardCounts,
        )
        && isCardNeededForMaxScore(
          action.identity?.suitIndex,
          action.identity?.rank,
          gameState.deck,
          gameState.playStacks,
          gameState.playStackDirections,
          gameState.playStackStarts,
          variant,
          cardCounts,
        );

      gameState.log.push(
        castDraft(
          action.type === "misplay"
            ? {
                type: "play",
                turn: gameState.turn.turnNum + 1,
                action,
                slot,
                touched,
                perspective,
              }
            : {
                type: "discard",
                turn: gameState.turn.turnNum + 1,
                action,
                slot,
                touched,
                critical,
                perspective,
              },
        ),
      );

      break;
    }

    /**
     * A player just drew a card from the deck.
     *
     * ```ts
     * {
     *   type: "draw",
     *   playerIndex: 0,
     *   order: 0,
     *   rank: 1,
     *   suitIndex: 4,
     * }
     * ```
     */
    case "draw": {
      // A skipped or repeated card order would leave a hole in the deck that breaks later rules.
      if (action.order !== gameState.deck.length) {
        throw new Error(
          `Received a draw for card order ${action.order}, but the next card order in the deck is: ${gameState.deck.length}`,
        );
      }

      gameState.cardsRemainingInTheDeck--;
      const hand = gameState.hands[action.playerIndex];
      if (hand !== undefined) {
        hand.push(action.order);
      }

      if (isInitialDealFinished(gameState.cardsRemainingInTheDeck, metadata)) {
        gameState.log.push(
          castDraft({
            type: "goesFirst",
            turn: gameState.turn.turnNum + 1,
            playerIndex: gameState.turn.currentPlayerIndex,
          }),
        );
      }

      break;
    }

    /**
     * The game has ended, either by normal means (such as max score), or someone ran out of time in
     * a timed game, someone terminated, etc.
     *
     * ```ts
     * {
     *   type: "gameOver",
     *   endCondition: "normal",
     *   playerIndex: 0,
     * }
     * ```
     */
    case "gameOver": {
      if (action.endCondition !== "normal") {
        gameState.score = 0;
      }

      gameState.log.push(
        castDraft({
          type: "gameOver",
          turn: gameState.turn.turnNum + 1,
          endCondition: action.endCondition,
          playerIndex: action.playerIndex,
          score: gameState.score,
          voters: action.voters,
        }),
      );

      if (action.timing !== undefined) {
        for (const playerIndex of VALID_PLAYER_INDEXES) {
          const playerTime = action.timing.playerTimesMs[playerIndex];
          if (playerTime === undefined) {
            break;
          }

          gameState.log.push(
            castDraft({
              type: "playerTime",
              turn: gameState.turn.turnNum + 1,
              playerIndex,
              milliseconds: playerTime,
            }),
          );
        }

        gameState.log.push(
          castDraft({
            type: "gameDuration",
            turn: gameState.turn.turnNum + 1,
            milliseconds: action.timing.durationMs,
          }),
        );
      }

      break;
    }

    /**
     * A player just played a card.
     *
     * ```ts
     * {
     *   type: "play",
     *   playerIndex: 0,
     *   order: 4,
     *   suitIndex: 2,
     *   rank: 1,
     * }
     * ```
     */
    case "play": {
      // Remove it from the hand.
      const hand = gameState.hands[action.playerIndex];
      assertDefined(
        hand,
        `Failed to find the hand at index: ${action.playerIndex}`,
      );

      const handIndex = hand.indexOf(action.order);
      let slot: number | undefined;
      if (handIndex !== -1) {
        if (!isDeckMove(gameState, action.order)) {
          slot = hand.length - handIndex;
        }
        hand.splice(handIndex, 1);
      }

      // Add it to the play stacks.
      if (
        !throwItInAHolePlayedOrMisplayed(
          gameState,
          action,
          variant,
          perspective,
        )
      ) {
        if (action.identity === undefined) {
          throw new Error("The identity of a played card is unknown.");
        }

        const playStack = gameState.playStacks[action.identity.suitIndex];
        assertDefined(
          playStack,
          `Failed to find the play stack at index: ${action.identity.suitIndex}`,
        );

        playStack.push(action.order);

        // Playing cards grants clue tokens under certain circumstances.
        gameState.clueTokens = getNewClueTokensAfterAction(
          action,
          gameState.clueTokens,
          variant,
          playStack.length === variant.stackSize,
        );
      }

      // Gain a point.
      gameState.score++;

      const cardState = gameState.deck[action.order];
      assertDefined(
        cardState,
        `Failed to find the card state at order: ${action.order}`,
      );

      const touched = isCardClued(cardState);
      gameState.log.push(
        castDraft({
          type: "play",
          turn: gameState.turn.turnNum + 1,
          action,
          slot,
          touched,
          perspective,
        }),
      );

      break;
    }

    // Some actions do not affect the main state or are handled by another reducer.
    case "turn": {
      break;
    }
  }

  // Use a sub-reducer to calculate changes on cards.
  const originalDeck = original(gameState.deck);
  gameState.deck = castDraft(
    cardsReducer(originalDeck, action, gameState, metadata),
  );

  // Resolve the stack start in Sudoku variants and the stack direction. We have to wait until the
  // deck is updated with the information of the card that we played.
  if (action.type === "play" && (hasReversedSuits(variant) || variant.sudoku)) {
    const playedCard = gameState.deck[action.order];
    const suitIndex = action.identity?.suitIndex ?? playedCard?.suitIndex;
    const rank = action.identity?.rank ?? playedCard?.rank;

    if (suitIndex !== undefined) {
      if (variant.sudoku) {
        const playStack = gameState.playStacks[suitIndex];
        assertDefined(
          playStack,
          `Failed to find the play stack at index: ${suitIndex}`,
        );

        gameState.playStackStarts[suitIndex] = getStackStartRank(
          playStack,
          gameState.deck,
        );
      }

      const direction = gameState.playStackDirections[suitIndex];
      if (direction !== undefined && rank !== undefined) {
        gameState.playStackDirections[suitIndex] = getStackDirectionAfterPlay(
          direction,
          rank,
          gameState.playStackStarts[suitIndex],
          variant,
        );
      }
    }
  }

  // Discarding or playing cards can make other cards in that suit not playable anymore and can make
  // other cards critical.
  if (
    (action.type === "play"
      || action.type === "discard"
      || action.type === "misplay")
    && action.identity !== undefined
  ) {
    // For a "No Variant" game, we would only have to iterate over cards of the same suit to check
    // for non-playability. But other variants become more complicated, so we iterate over the
    // entire deck to be safe.
    gameState.cardStatus = castDraft(
      getCardStatusMap(
        gameState.deck,
        gameState.playStacks,
        gameState.playStackDirections,
        gameState.playStackStarts,
        variant,
        cardCounts,
      ),
    );
  }

  // Use a sub-reducer to calculate the turn.
  gameState.turn = turnReducer(
    original(gameState.turn),
    action,
    gameState,
    metadata,
  );

  // Use a sub-reducer to calculate some game statistics.
  const originalState = original(gameState);
  gameState.stats = castDraft(
    statsReducer(
      original(gameState.stats),
      action,
      originalState,
      gameState,
      perspective,
      metadata,
    ),
  );

  // After stats are calculated, compute DDA property on all card states.
  gameState.deck = castDraft(
    ddaReducer(
      gameState.deck,
      gameState.stats.doubleDiscardCard,
      gameState.turn.currentPlayerIndex,
    ),
  );

  // Finally, mark cards as known-trash.
  gameState.deck = castDraft(
    // Plain copies are much faster to read than drafts, and this reads them many times.
    knownTrashReducer(
      gameState.deck,
      current(gameState.playStacks),
      current(gameState.playStackDirections),
      current(gameState.playStackStarts),
      variant,
      metadata.cardCounts,
    ),
  );
}

/**
 * Whether a player moves the bottom card of the deck (with the "Bottom-Deck Blind Plays" option).
 * The server draws that card and then moves it, so the card is in the hand, but it never had a
 * slot. Any other card was drawn at the end of an earlier turn, which is an earlier segment.
 */
function isDeckMove(gameState: Draft<GameState>, order: CardOrder): boolean {
  const segmentDrawn = gameState.deck[order]?.segmentDrawn;
  return (
    gameState.cardsRemainingInTheDeck === 0
    && segmentDrawn !== undefined
    && segmentDrawn === gameState.turn.segment
  );
}

function throwItInAHolePlayedOrMisplayed(
  gameState: Draft<GameState>,
  action: ActionPlay | ActionDiscard | ActionMisplay,
  variant: Variant,
  perspective: Perspective,
) {
  if (perspective !== "seat" || !variant.throwItInAHole) {
    return false;
  }

  if (action.type === "misplay" || action.type === "play") {
    // In "Throw It in a Hole" variants, plays and unknown misplayed cards go into the hole instead
    // of the play stack / discard pile.
    gameState.hole.push(action.order);

    return true;
  }

  return false;
}

/**
 * Recalculates what depends on how many copies of each card the deck has: the card statuses, the
 * stats, and the cards known to be trash. In a hypothetical, a morph changes the copies.
 */
export function cardCountsReducer(
  gameState: GameState,
  perspective: Perspective,
  metadata: GameMetadata,
): GameState {
  const variant = getVariantByRecipe(metadata.options.variantRecipe);
  const { cardCounts } = metadata;
  const { playStacks, playStackDirections, playStackStarts } = gameState;
  const deck = knownTrashReducer(
    gameState.deck,
    playStacks,
    playStackDirections,
    playStackStarts,
    variant,
    cardCounts,
  );
  const newGameState: GameState = {
    ...gameState,
    deck,
    cardStatus: getCardStatusMap(
      deck,
      playStacks,
      playStackDirections,
      playStackStarts,
      variant,
      cardCounts,
    ),
  };

  return {
    ...newGameState,
    stats: cardCountsStatsReducer(
      gameState.stats,
      newGameState,
      perspective,
      metadata,
    ),
  };
}
