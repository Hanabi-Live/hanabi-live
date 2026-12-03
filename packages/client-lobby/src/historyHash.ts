import { HISTORY_HASH } from "@hanabi-live/client-core/constants.ts";

/** The lobby address hash of the other scores of a seed, before the encoded seed. */
const HISTORY_OTHER_SCORES_HASH_PREFIX = `${HISTORY_HASH}-other-scores-`;

/** Returns the lobby address hash of a seed's other scores. */
export function getOtherScoresHash(seed: string): string {
  return `${HISTORY_OTHER_SCORES_HASH_PREFIX}${encodeURIComponent(seed)}`;
}

/** Returns the seed in the address hash of a seed's other scores, if it is one. */
export function getOtherScoresSeed(hash: string): string | undefined {
  if (!hash.startsWith(HISTORY_OTHER_SCORES_HASH_PREFIX)) {
    return undefined;
  }
  const encodedSeed = hash.slice(HISTORY_OTHER_SCORES_HASH_PREFIX.length);
  if (encodedSeed === "") {
    return undefined;
  }
  try {
    return decodeURIComponent(encodedSeed);
  } catch {
    // Someone can type a hash that is not a valid encoding, such as one that ends with "%".
    return undefined;
  }
}
