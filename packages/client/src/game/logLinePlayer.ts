import type { PlayerIndex } from "@hanabi-live/game";
import { HYPO_PREFIX, isTeamLogText } from "@hanabi-live/game";

/**
 * The player whose action wrote a line of the action log, if any. Each such line starts with the
 * name of the player who acted. When one name starts with another (such as "Al" and "Alice"), the
 * line belongs to the longer name that it starts with. The line of a vote by several players starts
 * with a list of names, so it belongs to no one. So does a line about the whole team, even when a
 * name starts it (such as "Player").
 */
export function getLogLinePlayerIndex(
  text: string,
  playerNames: readonly string[],
): PlayerIndex | undefined {
  // A line of a hypothetical has a prefix before the name.
  const line = text.startsWith(HYPO_PREFIX)
    ? text.slice(HYPO_PREFIX.length)
    : text;

  if (isTeamLogText(line)) {
    return undefined;
  }

  let longest: number | undefined;
  for (const [i, name] of playerNames.entries()) {
    if (
      line.startsWith(name)
      && (longest === undefined || name.length > playerNames[longest]!.length)
    ) {
      longest = i;
    }
  }

  if (longest === undefined) {
    return undefined;
  }

  const rest = line.slice(playerNames[longest]!.length);
  return rest.startsWith(",") || rest.startsWith(" and ")
    ? undefined
    : (longest as PlayerIndex);
}
