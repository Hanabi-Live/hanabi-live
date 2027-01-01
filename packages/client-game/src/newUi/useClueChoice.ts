// The clue that the viewer is choosing on the redesigned game screen: whose clue menu is open, and
// the clue chosen in it.

import type { Clue, PlayerIndex } from "@hanabi-live/game";
import type { Dispatch, SetStateAction } from "react";
import { useCallback, useState } from "react";
import { getActionState } from "../isOurTurn.ts";
import type { State } from "../types/State.ts";

interface ClueChoice {
  /** The player whose clue menu the viewer opened. */
  readonly clueTarget: PlayerIndex | undefined;
  readonly setClueTarget: Dispatch<SetStateAction<PlayerIndex | undefined>>;

  /** Whether the viewer closed the clue menu that opens by itself in a 2-player game. */
  readonly clueMenuClosed: boolean;
  readonly setClueMenuClosed: Dispatch<SetStateAction<boolean>>;
  readonly clue: Clue | undefined;
  readonly setClue: Dispatch<SetStateAction<Clue | undefined>>;
  readonly lastClueTarget: PlayerIndex | undefined;
  readonly setLastClueTarget: Dispatch<SetStateAction<PlayerIndex | undefined>>;
  readonly cluePreview: boolean;
  readonly setCluePreview: Dispatch<SetStateAction<boolean>>;

  /** Opens the clue menu of a player, or closes the menu. */
  readonly chooseClueTarget: (playerIndex: PlayerIndex | undefined) => void;
  readonly closeClueMenu: () => void;
}

/**
 * Keeps the clue that the viewer is choosing, and clears it on each new turn. `onNewTurn` runs
 * during the render of a new turn, so it must only set the state of the component that calls this
 * hook.
 */
export function useClueChoice(
  state: State | undefined,
  onNewTurn: () => void,
): ClueChoice {
  // The player whose clue menu is open, and the clue chosen in it.
  const [clueTarget, setClueTarget] = useState<PlayerIndex>();
  // In a 2-player game, the other player's clue menu opens by itself on each turn, until the viewer
  // closes it.
  const [clueMenuClosed, setClueMenuClosed] = useState(false);
  const [clue, setClue] = useState<Clue>();
  // The player that the viewer last gave a clue to. As on the classic screen, a clue key opens
  // their menu again on a later turn.
  const [lastClueTarget, setLastClueTarget] = useState<PlayerIndex>();
  // Whether the target's hand shows what the chosen clue would tell them. It turns off on each new
  // turn, as on the classic screen.
  const [cluePreview, setCluePreview] = useState(false);
  const chooseClueTarget = useCallback(
    (playerIndex: PlayerIndex | undefined) => {
      setClueTarget(playerIndex);
      setClueMenuClosed(playerIndex === undefined);
      if (playerIndex === undefined) {
        setClue(undefined);
      }
    },
    [],
  );
  const closeClueMenu = useCallback(() => {
    chooseClueTarget(undefined);
  }, [chooseClueTarget]);

  // A new turn clears the clue being chosen and any open note popup. In a hypothetical, its own
  // turns count. In a 2-player game, the clue menu also opens again when the viewer leaves the
  // in-game replay, and when a hypothetical starts or ends. The first turn of a hypothetical can be
  // the turn on which the viewer closed the menu, such as with a click on "Replay". The state
  // changes during the render, so that the first frame of the turn already shows it.
  const turnNum =
    state === undefined ? undefined : getActionState(state).turn.turnNum;
  const replaying = state?.replay.segment !== undefined;
  const inHypothetical = state?.replay.hypothetical !== undefined;
  const [shownTurn, setShownTurn] = useState({
    turnNum,
    replaying,
    inHypothetical,
  });
  if (
    turnNum !== shownTurn.turnNum
    || replaying !== shownTurn.replaying
    || inHypothetical !== shownTurn.inHypothetical
  ) {
    setShownTurn({
      turnNum,
      replaying,
      inHypothetical,
    });
    if (
      !replaying
      || turnNum !== shownTurn.turnNum
      || inHypothetical !== shownTurn.inHypothetical
    ) {
      setClueMenuClosed(false);
    }
    if (turnNum !== shownTurn.turnNum) {
      setClueTarget(undefined);
      setClue(undefined);
      onNewTurn();
      setCluePreview(false);
    }
  }

  return {
    clueTarget,
    setClueTarget,
    clueMenuClosed,
    setClueMenuClosed,
    clue,
    setClue,
    lastClueTarget,
    setLastClueTarget,
    cluePreview,
    setCluePreview,
    chooseClueTarget,
    closeClueMenu,
  };
}
