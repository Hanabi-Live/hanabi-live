import type { Tuple } from "complete-common";
import { getVariantByRecipe } from "./gameData.ts";
import {
  DEFAULT_PLAYER_NAMES,
  DEFAULT_VARIANT_RECIPE,
} from "./generated/protocol.ts";
import type { GameMetadata } from "./interfaces/GameMetadata.ts";
import type { Options } from "./interfaces/Options.ts";
import { defaultOptions } from "./interfaces/Options.ts";
import type { Variant } from "./interfaces/Variant.ts";
import { getCardCounts } from "./rules/deck.ts";
import { getCardsPerHand } from "./rules/hand.ts";
import { getMinEfficiency } from "./rules/stats.ts";
import { getEndGameLength } from "./rules/turn.ts";
import { isHardVariant } from "./rules/variants/hGroup.ts";
import type { NumPlayers } from "./types/NumPlayers.ts";

/** The efficiency that a game needs, and whether that makes its variant a hard one. */
export function getEfficiencyMetadata(
  variant: Variant,
  options: Options,
): Pick<GameMetadata, "minEfficiency" | "hardVariant"> {
  const minEfficiency = getMinEfficiency(
    options.numPlayers,
    getEndGameLength(options),
    variant,
    getCardsPerHand(options),
  );
  return {
    minEfficiency,
    hardVariant: isHardVariant(variant, minEfficiency),
  };
}

/**
 * This function is not used by the client, because the corresponding metadata for a game will
 * always come from the server.
 *
 * Thus, this function is useful for tests and bots.
 */
export function getDefaultMetadata(
  numPlayers: NumPlayers,
  variantRecipe: string = DEFAULT_VARIANT_RECIPE,
): GameMetadata {
  const variant = getVariantByRecipe(variantRecipe);
  const options = {
    ...defaultOptions,
    numPlayers,
    variantRecipe: variant.recipe,
  };
  const playerNames = DEFAULT_PLAYER_NAMES.slice(0, numPlayers) as Tuple<
    string,
    NumPlayers
  >;
  return {
    ourUsername: DEFAULT_PLAYER_NAMES[0],
    options,
    playerNames,
    ourPlayerIndex: 0,

    cardCounts: getCardCounts(variant),
    ...getEfficiencyMetadata(variant, options),

    customDeal: false,
    seed: undefined,
  };
}
