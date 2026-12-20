// Opens the Hanabi Engine's analysis of the turn that a replay shows. The engine runs in the
// browser, on a page that the engine's repository publishes ("/engine" sends the browser there).

import { SITE_URL } from "@hanabi-live/data";
import { DEFAULT_VARIANT_RECIPE } from "@hanabi-live/game";
import { getShownGame } from "./createReplayJson.ts";
import { currentState } from "./gameSession.ts";

/** Whether the engine can analyze this game. It plays only No Variant. */
export function canAnalyzeWithEngine(): boolean {
  const state = currentState();
  return (
    state.finished
    && state.metadata.options.variantRecipe === DEFAULT_VARIANT_RECIPE
  );
}

/**
 * Opens the engine's page in a new tab, with the game in the link: gzipped JSON in base64url after
 * "#game=". The browser does not send a fragment to a server. The turn is the one on the screen, or
 * the end of a hypothetical.
 */
export function openEngineAnalysis(): void {
  const { replay } = currentState();
  if (!canAnalyzeWithEngine() || replay.segment === undefined) {
    return;
  }
  const game = getShownGame(replay.segment, true);
  if (typeof game === "string") {
    return;
  }
  const turn =
    (replay.hypothetical === undefined
      ? replay.segment
      : (game.actions ?? []).length) + 1;
  // Open the tab during the click, so that the browser does not block it as a pop-up.
  const tab = window.open("", "_blank");
  if (tab === null) {
    return;
  }
  tab.opener = null;
  compress(JSON.stringify(game))
    .then((data) => {
      tab.location.href = `${SITE_URL}/engine?turn=${turn}#game=${data}`;
    })
    .catch((error: unknown) => {
      tab.close();
      throw error;
    });
}

async function compress(text: string): Promise<string> {
  const stream = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  // Base64url, without the padding.
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
