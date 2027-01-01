// The views that show while the viewer holds the pointer down on a hand or on the deck.

import type { PlayerIndex } from "@hanabi-live/game";
import { useEffect, useState } from "react";

interface HeldEmpathy {
  readonly deckEmpathy: boolean;
  readonly setDeckEmpathy: (held: boolean) => void;
  readonly heldEmpathy: PlayerIndex | undefined;

  /** Whether a finger holds the hand. */
  readonly fingerHold: boolean;

  /** Starts a hold on a player's hand, or ends it with `undefined`. */
  readonly holdHandEmpathy: (
    playerIndex: PlayerIndex | undefined,
    byFinger?: boolean,
  ) => void;
}

/** Keeps what the viewer holds the pointer down on, until the pointer goes up. */
export function useHeldEmpathy(): HeldEmpathy {
  // Whether the viewer holds the pointer down on the deck, to see which cards can still be in it.
  const [deckEmpathy, setDeckEmpathy] = useState(false);
  // The hand that shows its player's view of it, while the viewer holds the pointer down on it.
  const [heldEmpathy, setHeldEmpathy] = useState<PlayerIndex>();
  const [fingerHold, setFingerHold] = useState(false);
  // The deck and the hands end a hold when the pointer goes up on them. They can miss that: the
  // screen can replace the deck while it is held, such as when the game ends, and a window that
  // loses the focus never gets the release. So the window ends every hold too.
  const empathyHeld = deckEmpathy || heldEmpathy !== undefined;
  useEffect(() => {
    if (!empathyHeld) {
      return undefined;
    }

    function endHolds() {
      setDeckEmpathy(false);
      setHeldEmpathy(undefined);
      setFingerHold(false);
    }
    globalThis.addEventListener("pointerup", endHolds);
    globalThis.addEventListener("pointercancel", endHolds);
    globalThis.addEventListener("blur", endHolds);
    return () => {
      globalThis.removeEventListener("pointerup", endHolds);
      globalThis.removeEventListener("pointercancel", endHolds);
      globalThis.removeEventListener("blur", endHolds);
    };
  }, [empathyHeld]);

  function holdHandEmpathy(
    playerIndex: PlayerIndex | undefined,
    byFinger = false,
  ) {
    setHeldEmpathy(playerIndex);
    setFingerHold(playerIndex !== undefined && byFinger);
  }

  return {
    deckEmpathy,
    setDeckEmpathy,
    heldEmpathy,
    fingerHold,
    holdHandEmpathy,
  };
}
