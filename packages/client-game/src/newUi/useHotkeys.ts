// The keyboard shortcuts of the redesigned game screen, as on the classic screen.

import { isModalVisible } from "@hanabi-live/client-core/modals.ts";
import type { Clue, PlayerIndex, Variant } from "@hanabi-live/game";
import { newColorClue, newRankClue } from "@hanabi-live/game";
import type { RefObject } from "react";
import { useEffect, useState } from "react";
import { getColorKeyIndex, getRankKeyRank } from "../clueKeys.ts";

/** Whether a key press goes into a text box, such as the chat, rather than to the game. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement
    && (target.isContentEditable
      || target instanceof HTMLInputElement
      || target instanceof HTMLTextAreaElement)
  );
}

/**
 * Whether a key press goes to the game: not into a text box, and not while a dialog covers the
 * screen, as on the classic screen.
 */
export function isGameKey(event: KeyboardEvent): boolean {
  return !isTyping(event.target) && !isModalVisible();
}

/** Holding the spacebar shows every hand as its player sees it, as on the classic screen. */
export function useSpacebarEmpathy(): boolean {
  const [globalEmpathy, setGlobalEmpathy] = useState(false);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== " " || !isGameKey(event)) {
        return;
      }
      // Otherwise, the spacebar would also press the button that has the focus.
      event.preventDefault();
      setGlobalEmpathy(true);
    }

    function onKeyUp(event: KeyboardEvent) {
      if (event.key !== " ") {
        return;
      }
      if (!isTyping(event.target)) {
        event.preventDefault();
      }
      setGlobalEmpathy(false);
    }

    // A window that loses the focus never gets the key's release.
    function onBlur() {
      setGlobalEmpathy(false);
    }

    globalThis.addEventListener("keydown", onKeyDown);
    globalThis.addEventListener("keyup", onKeyUp);
    globalThis.addEventListener("blur", onBlur);
    return () => {
      globalThis.removeEventListener("keydown", onKeyDown);
      globalThis.removeEventListener("keyup", onKeyUp);
      globalThis.removeEventListener("blur", onBlur);
    };
  }, []);

  return globalEmpathy;
}

export interface ClueHotkeys {
  /** Whether the player may give a clue now. */
  readonly canClue: boolean;
  readonly variant: Variant;
  /** The players who can get a clue, in the order that Tab goes through them. */
  readonly clueTargets: ReadonlyArray<{ readonly playerIndex: PlayerIndex }>;
  readonly clueTarget: PlayerIndex | undefined;
  readonly onChooseTarget: (playerIndex: PlayerIndex) => void;
  readonly onChooseClue: (clue: Clue) => void;
  readonly onGive: () => void;
}

/**
 * The clue hotkeys of the classic screen: Tab or ";" picks the next player, "1" to "5" pick a rank
 * (see `getRankKeyRank`), "q" to "y" pick a color (see `getColorKeyIndex`), and Ctrl + Enter gives
 * the clue. The listener stays the same, so it reads the latest screen from `hotkeys`, which each
 * render of the screen replaces. They do nothing while it is empty.
 */
export function useClueHotkeys(
  hotkeys: RefObject<ClueHotkeys | undefined>,
): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (hotkeys.current !== undefined) {
        onClueKey(event, hotkeys.current);
      }
    }
    globalThis.addEventListener("keydown", onKeyDown);
    return () => {
      globalThis.removeEventListener("keydown", onKeyDown);
    };
  }, [hotkeys]);
}

function onClueKey(event: KeyboardEvent, hotkeys: ClueHotkeys) {
  const { canClue, variant, clueTargets, clueTarget } = hotkeys;
  if (!canClue || !isGameKey(event)) {
    return;
  }

  if (event.ctrlKey && event.key === "Enter") {
    event.preventDefault();
    hotkeys.onGive();
    return;
  }
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
    return;
  }

  if (event.key === "Tab" || event.key === ";") {
    event.preventDefault();
    const index = clueTargets.findIndex(
      (player) => player.playerIndex === clueTarget,
    );
    const next = clueTargets[(index + 1) % clueTargets.length];
    if (next !== undefined) {
      hotkeys.onChooseTarget(next.playerIndex);
    }
    return;
  }

  const keyRank = getRankKeyRank(event);
  const rank = variant.clueRanks.find((clueRank) => clueRank === keyRank);
  if (rank !== undefined) {
    hotkeys.onChooseClue(newRankClue(rank));
    return;
  }
  const colorIndex = getColorKeyIndex(event);
  const color =
    colorIndex === undefined ? undefined : variant.clueColors[colorIndex];
  if (color !== undefined) {
    hotkeys.onChooseClue(newColorClue(color));
  }
}
