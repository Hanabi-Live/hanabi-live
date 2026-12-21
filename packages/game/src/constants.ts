import {
  DEFAULT_CARD_RANKS,
  MAX_RANK,
  START_CARD_RANK,
  colorIndexSchema,
  numPlayersSchema,
  playerIndexSchema,
  suitIndexSchema,
} from "./generated/protocol.ts";
import type { CardIdentity } from "./interfaces/CardIdentity.ts";

/** The identity of a card that no one knows anything about, such as a blank morph. */
export const BLANK_IDENTITY = {
  suitIndex: undefined,
  rank: undefined,
} as const satisfies CardIdentity;

/** Whether an identity is blank, as `BLANK_IDENTITY` is. An identity that does not exist is not. */
export function isBlankIdentity(identity: CardIdentity | undefined): boolean {
  return (
    identity !== undefined
    && identity.suitIndex === undefined
    && identity.rank === undefined
  );
}

/** The suit used to draw cards whose suit is not known. */
export const UNKNOWN_SUIT_NAME = "Unknown";

export const BLACK_SUIT_NAME = "Black";
export const OMNI_SUIT_NAME = "Omni";
export const DARK_OMNI_SUIT_NAME = "Dark Omni";

export const ALL_CARD_RANKS = [...DEFAULT_CARD_RANKS, START_CARD_RANK] as const;

/** Rank clues name the normal ranks. */
export const DEFAULT_CLUE_RANKS = DEFAULT_CARD_RANKS;

/** The odd ranks, which the odd rank clue touches in an Odds and Evens variant. */
export const ODD_CARD_RANKS: ReadonlyArray<
  (typeof DEFAULT_CARD_RANKS)[number]
> = DEFAULT_CARD_RANKS.filter((rank) => rank % 2 === 1);

/** The even ranks, which the even rank clue touches in an Odds and Evens variant. */
export const EVEN_CARD_RANKS: ReadonlyArray<
  (typeof DEFAULT_CARD_RANKS)[number]
> = DEFAULT_CARD_RANKS.filter((rank) => rank % 2 === 0);

/**
 * The number of cards that need to be played on a play stack in order for it to be considered
 * finished. In a "No Variant" game, this is 5 because we need to play 1, 2, 3, 4, and 5.
 */
export const DEFAULT_FINISHED_STACK_LENGTH = MAX_RANK;

/** The valid number of players that can be in a game, from fewest to most. */
export const VALID_NUM_PLAYERS = [...numPlayersSchema.values] as const;

/** The seat index of each player in the largest game, from first to last. */
export const VALID_PLAYER_INDEXES = [...playerIndexSchema.values] as const;

/** The index of each suit in the largest deck, from first to last. */
export const VALID_SUIT_INDEXES = [...suitIndexSchema.values] as const;

/** The index of each clue color in the variant with the most colors, from first to last. */
export const VALID_CLUE_COLOR_INDEXES = [...colorIndexSchema.values] as const;
