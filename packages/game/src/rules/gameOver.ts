import { getVariantByRecipe } from "../gameData.ts";
import { MAX_STRIKES } from "../generated/protocol.ts";
import type { CardState } from "../interfaces/CardState.ts";
import type { GameMetadata } from "../interfaces/GameMetadata.ts";
import type { GameState } from "../interfaces/GameState.ts";
import type { Clue } from "../types/Clue.ts";
import { newColorClue, newRankClue } from "../types/Clue.ts";
import type { EndCondition } from "../types/EndCondition.ts";
import type { PlayerIndex } from "../types/PlayerIndex.ts";
import type { SuitRankTuple } from "../types/SuitRankTuple.ts";
import { isCardPotentiallyNextOnPlayStack } from "./card.ts";
import { getClueCost } from "./clueTokens.ts";
import { doesCardMatchClue, getVisibleClueType } from "./clues.ts";
import { getNextPlayerIndex } from "./turn.ts";

/**
 * Whether a game ends with this condition only by a termination, such as a timeout or a vote,
 * mirroring `ends_by_termination` in the server engine. A termination is not a move, so its game
 * over gets a replay segment of its own. The other conditions follow from the last move, so their
 * game over shares its segment.
 */
export function endsByTermination(endCondition: EndCondition): boolean {
  switch (endCondition) {
    case "timeout":
    case "terminatedByPlayer":
    case "terminatedByVote":
    case "idleTimeout": {
      return true;
    }

    case "normal":
    case "strikeout":
    case "allOrNothingFail":
    case "allOrNothingSoftlock": {
      return false;
    }
  }
}

/**
 * Whether the game ends in this state, mirroring `check_end` in the server engine. (Terminations
 * are decided by the server alone.) By default, a card in a hand could be played when any of its
 * possible identities is the next card of its play stack; `isPlayable` can decide this instead.
 */
export function isGameOver(
  gameState: GameState,
  metadata: GameMetadata,
  isPlayable: (card: CardState) => boolean = (card) =>
    isCardPotentiallyNextOnPlayStack(
      card,
      gameState.deck,
      gameState.playStacks,
      gameState.playStackDirections,
      gameState.playStackStarts,
      getVariantByRecipe(metadata.options.variantRecipe),
    ),
): boolean {
  const { options } = metadata;
  const variant = getVariantByRecipe(options.variantRecipe);
  const { turnNum, currentPlayerIndex, endTurnNum } = gameState.turn;
  if (currentPlayerIndex === undefined) {
    return true;
  }

  if (
    gameState.strikes.length >= MAX_STRIKES
    || (variant.allOrNothing && gameState.stats.maxScore < variant.maxScore)
    || (variant.allOrNothing
      && gameState.hands[currentPlayerIndex]?.length === 0
      && !hasLegalClue(gameState, metadata, currentPlayerIndex))
    || gameState.score >= gameState.stats.maxScore
  ) {
    return true;
  }

  // Everyone gets one more turn after the final card is drawn. The game also ends early when none
  // of the players left to take their final turn can play a card.
  if (endTurnNum === undefined || variant.allOrNothing) {
    return false;
  }

  let playerIndex: typeof currentPlayerIndex | undefined = currentPlayerIndex;
  for (
    let turn = turnNum;
    playerIndex !== undefined && turn < endTurnNum;
    turn++
  ) {
    const hand = gameState.hands[playerIndex] ?? [];
    const canPlay = hand.some((order) => {
      const card = gameState.deck[order];
      return card !== undefined && isPlayable(card);
    });
    if (canPlay) {
      return false;
    }

    playerIndex = getNextPlayerIndex(playerIndex, options.numPlayers);
  }

  return true;
}

/**
 * Whether the player can give a clue, mirroring the clue checks of `validate_action` in the server
 * engine. A card that the state does not know could be any of its possible identities.
 */
function hasLegalClue(
  gameState: GameState,
  metadata: GameMetadata,
  giverIndex: PlayerIndex,
): boolean {
  const { options } = metadata;
  const variant = getVariantByRecipe(options.variantRecipe);
  if (gameState.clueTokens < getClueCost(variant)) {
    return false;
  }

  const lastClue = gameState.clues.at(-1);
  const lastClueType =
    lastClue === undefined ? undefined : getVisibleClueType(lastClue);
  const clues: readonly Clue[] = [
    ...variant.clueColors.map((color) => newColorClue(color)),
    ...variant.clueRanks.map((rank) => newRankClue(rank)),
  ];

  return clues.some((clue) => {
    if (variant.alternatingClues && clue.type === lastClueType) {
      return false;
    }

    if (variant.emptyClues) {
      return true;
    }

    return gameState.hands.some(
      (hand, playerIndex) =>
        playerIndex !== giverIndex
        && hand.some((order) => {
          const card = gameState.deck[order];
          if (card === undefined) {
            return false;
          }

          const identities: readonly SuitRankTuple[] =
            card.suitIndex === undefined || card.rank === undefined
              ? card.possibleCards
              : [[card.suitIndex, card.rank]];
          return identities.some(([suitIndex, rank]) =>
            doesCardMatchClue(variant, clue, suitIndex, rank),
          );
        }),
    );
  });
}
