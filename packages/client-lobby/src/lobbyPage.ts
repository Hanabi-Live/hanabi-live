// Full pages in the lobby (such as "Create Game" and "Resources"), which replace the lobby until
// the user submits them or returns. "LobbyPages.tsx" shows the page that the store names.

import { lobbyPageChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import type { LobbyPage } from "@hanabi-live/client-core/types/LobbyPage.ts";

/** Shows a page from the lobby or from the pre-game screen, which it returns to. */
export function show(page: LobbyPage): void {
  store.dispatch(lobbyPageChanged(page));
}

export function hide(): void {
  store.dispatch(lobbyPageChanged(undefined));
}

export function isShown(): boolean {
  return store.getState().session.lobbyPage !== undefined;
}
