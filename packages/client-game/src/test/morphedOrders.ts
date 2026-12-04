import type { CardIdentity } from "@hanabi-live/game";

/** The card orders that a hypothetical shows as another identity. */
export function morphedOrders(
  morphedIdentities: ReadonlyArray<CardIdentity | undefined> | undefined,
): readonly number[] {
  return [...(morphedIdentities ?? []).entries()]
    .filter(([, identity]) => identity !== undefined)
    .map(([order]) => order);
}
