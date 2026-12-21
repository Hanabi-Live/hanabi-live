import { getNameClassName } from "@hanabi-live/client-core/nameClassName.ts";
import { spectatorsIconHtml } from "@hanabi-live/client-core/SpectatorsIcon.tsx";
import { store } from "@hanabi-live/client-core/store.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { Spectator } from "@hanabi-live/data";
import { assertDefined } from "complete-common";
import { currentState } from "./gameSession.ts";

/**
 * The tooltip that lists the people watching a game, one per line. Our own name and our friends'
 * names have their colors. In an ongoing game, a spectator who shadows a player has the player's
 * name beside theirs. (Perspective shifts in replays are inconsequential.) The title leads the
 * list, so that it uses the same word as the element that shows the tooltip.
 */
export function getSpectatorsTooltip(
  spectators: readonly Spectator[],
  finished: boolean,
  title: string,
): string {
  const state = currentState();
  let nameEntries = "";
  for (const spectator of spectators) {
    const name = escapeHtml(spectator.username);
    const nameClass = getNameClassName(
      spectator.username,
      state.metadata.ourUsername,
      store.getState().session.friends,
    );
    let nameEntry = "<li>";
    nameEntry +=
      nameClass === undefined
        ? name
        : `<span class="${nameClass}">${name}</span>`;

    if (!finished && spectator.shadowingPlayerIndex !== undefined) {
      const playerName =
        state.metadata.playerNames[spectator.shadowingPlayerIndex];
      assertDefined(
        playerName,
        `Failed to find the player name at index: ${spectator.shadowingPlayerIndex}`,
      );

      nameEntry += ` (${spectatorsIconHtml()} <em>${escapeHtml(playerName)}</em>)`;
    }
    nameEntry += "</li>";
    nameEntries += nameEntry;
  }

  return `<strong>${title}:</strong><ol class="game-tooltips-ol">${nameEntries}</ol>`;
}
