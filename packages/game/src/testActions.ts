// Helper functions to build actions with a compact syntax, for use in tests. They take plain
// numbers, because we do not want to force the consumer to brand their numbers.

import { identityField } from "./cardEventIdentity.ts";
import type { CardOrder } from "./types/CardOrder.ts";
import type { ClueRank } from "./types/ClueRank.ts";
import type { ColorIndex } from "./types/ColorIndex.ts";
import type { PlayerIndex } from "./types/PlayerIndex.ts";
import type { Rank } from "./types/Rank.ts";
import type { SuitIndex } from "./types/SuitIndex.ts";
import type {
  ActionClue,
  ActionDiscard,
  ActionDraw,
  ActionMisplay,
  ActionPlay,
} from "./types/gameActions.ts";

export function colorClue(
  value: ColorIndex,
  giver: PlayerIndex,
  list: readonly number[],
  target: PlayerIndex,
): ActionClue {
  return clueAction(
    {
      type: "color",
      color: value,
    },
    giver,
    list,
    target,
  );
}

export function rankClue(
  value: ClueRank,
  giver: PlayerIndex,
  list: readonly number[],
  target: PlayerIndex,
): ActionClue {
  return clueAction(
    {
      type: "rank",
      rank: value,
    },
    giver,
    list,
    target,
  );
}

export function draw(
  playerIndex: PlayerIndex,
  order: number,
  suitIndex?: SuitIndex,
  rank?: Rank,
): ActionDraw {
  return cardAction("draw", playerIndex, order, suitIndex, rank);
}

export function discard(
  playerIndex: PlayerIndex,
  order: number,
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
): ActionDiscard {
  return cardAction("discard", playerIndex, order, suitIndex, rank);
}

export function misplay(
  playerIndex: PlayerIndex,
  order: number,
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
): ActionMisplay {
  return cardAction("misplay", playerIndex, order, suitIndex, rank);
}

export function play(
  playerIndex: PlayerIndex,
  order: number,
  suitIndex: SuitIndex,
  rank: Rank,
): ActionPlay {
  return cardAction("play", playerIndex, order, suitIndex, rank);
}

function clueAction(
  clue: ActionClue["clue"],
  giver: PlayerIndex,
  list: readonly number[],
  target: PlayerIndex,
): ActionClue {
  return {
    type: "clue",
    clue,
    playerIndex: giver,
    orders: list as CardOrder[],
    receiverIndex: target,
    ignoreNegative: false,
  };
}

function cardAction<Type extends "draw" | "discard" | "misplay" | "play">(
  type: Type,
  playerIndex: PlayerIndex,
  order: number,
  suitIndex: SuitIndex | undefined,
  rank: Rank | undefined,
) {
  return {
    type,
    playerIndex,
    order: order as CardOrder,
    ...identityField({
      suitIndex,
      rank,
    }),
  };
}
