import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  getOpacityFadeStyle,
  getOpacityTransition,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import { useState } from "react";
import * as restart from "../restart.ts";
import type { SharedReplayState } from "../types/SharedReplayState.ts";
import {
  Menu,
  MENU_BUTTON_CLASS,
  MenuCaret,
  MenuDetailItem,
  MenuHeading,
  useMenu,
} from "./Menu.tsx";
import {
  BOTTOM_BAR_BUTTON_CLASS,
  BOTTOM_BAR_BUTTON_COLOR_CLASS,
} from "./surfaces.ts";

const BUTTON_CLASS = `${BOTTOM_BAR_BUTTON_CLASS} ${MENU_BUTTON_CLASS} ${BOTTOM_BAR_BUTTON_COLOR_CLASS}`;

/**
 * The button to play the game again, in place of "End game" once the game is over. The leader
 * chooses how to play again. The other players say whether they are ready to.
 */
export function PlayAgain({
  shared,
  ourUsername,
  playerNames,
}: {
  readonly shared: SharedReplayState;
  readonly ourUsername: string;
  readonly playerNames: readonly string[];
}): React.JSX.Element {
  return shared.amLeader ? (
    <PlayAgainMenu playerNames={playerNames} shared={shared} />
  ) : (
    <ReadyToggle ourUsername={ourUsername} shared={shared} />
  );
}

/** Tells the leader whether we will play again. It stays pressed while we will. */
function ReadyToggle({
  shared,
  ourUsername,
}: {
  readonly shared: SharedReplayState;
  readonly ourUsername: string;
}): React.JSX.Element {
  const ready = !shared.restartDeclined.includes(ourUsername);
  // From the click until the server answers, the button is disabled. A second click would send the
  // same answer again, since the state has not changed yet.
  const [waiting, setWaiting] = useState(false);

  return (
    <button
      aria-disabled={waiting}
      aria-pressed={ready}
      // It is not "disabled", so that its tooltip still shows.
      className={`${BUTTON_CLASS} tw:aria-disabled:cursor-default tw:aria-disabled:opacity-40 tw:aria-disabled:shadow-none tw:aria-disabled:hover:bg-button-translucent`}
      onClick={() => {
        if (waiting) {
          return;
        }
        setWaiting(true);
        restart.decline(ready, () => {
          setWaiting(false);
        });
      }}
      ref={tooltipRef(
        "Whether you will play again if the leader restarts the game.",
      )}
      type="button"
    >
      <Checkbox checked={ready} />
      Ready
    </button>
  );
}

/** The leader's button, with the choices of how to play again. */
function PlayAgainMenu({
  shared,
  playerNames,
}: {
  readonly shared: SharedReplayState;
  readonly playerNames: readonly string[];
}): React.JSX.Element {
  const { open, toggle, close, containerRef } = useMenu();

  // From the request to play again until the server answers, the button waits instead.
  const pending = useAppSelector((root) => root.game.restartSent);

  const reducedMotion = useReducedMotion();
  // When the button goes back from the wait to its label, the label fades in, as the wait did.
  const [waited, setWaited] = useState(false);
  if (pending && !waited) {
    setWaited(true);
  }

  if (pending) {
    // It is not "disabled", so that its tooltip still shows.
    return (
      <button
        aria-disabled="true"
        className={`${BOTTOM_BAR_BUTTON_CLASS} tw:aria-disabled:cursor-default tw:bg-button-translucent tw:opacity-60`}
        ref={tooltipRef("Waiting for the server to answer.")}
        type="button"
      >
        {/* The new label fades in. */}
        <span
          className={`tw:flex tw:items-center tw:gap-2 ${reducedMotion ? "" : "tw:starting:opacity-0"}`}
          style={{
            transition: reducedMotion ? undefined : getOpacityTransition(true),
          }}
        >
          <i aria-hidden="true" className="fas fa-user-clock" />
          Waiting...
        </span>
      </button>
    );
  }

  const declined = restart.declinedPlayers(shared);
  const canRestart = restart.canRestart(shared, playerNames);

  return (
    <div className="tw:relative" ref={containerRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className={BUTTON_CLASS}
        onClick={toggle}
        type="button"
      >
        <span
          className={`tw:flex tw:items-center tw:gap-2 ${waited && !reducedMotion ? "tw:starting:opacity-0" : ""}`}
          style={{
            transition:
              waited && !reducedMotion ? getOpacityTransition(true) : undefined,
          }}
        >
          <i aria-hidden="true" className="fas fa-arrow-rotate-right" />
          Play again
        </span>
        <MenuCaret open={open} />
      </button>
      {open && (
        <Menu align="right" className="tw:w-64">
          <MenuHeading
            detail={
              declined.length > 0
                ? `Not ready: ${declined.join(", ")}`
                : undefined
            }
            label="Play again?"
          />
          <MenuDetailItem
            detail="Starts right away, with the same players and options"
            disabled={declined.length > 0}
            label="Restart game"
            onClick={() => {
              close();
              restart.request(true);
            }}
          />
          <MenuDetailItem
            detail="So that people can join or leave first"
            disabled={!canRestart}
            label="Remake table"
            onClick={() => {
              close();
              restart.request(false);
            }}
          />
        </Menu>
      )}
    </div>
  );
}

/**
 * A check box for a button that stays pressed while its setting is on. The site only bundles the
 * solid icons, so the box is drawn instead of using an icon.
 */
function Checkbox({
  checked,
}: {
  readonly checked: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  // The checked box is a layer over the empty one, with the check. It fades in and out. Only its
  // opacity animates, never a color.
  return (
    <span
      aria-hidden="true"
      className="tw:relative tw:box-border tw:flex tw:size-4 tw:rounded tw:border-2 tw:border-solid tw:border-game-muted"
    >
      <span
        className="tw:absolute tw:-inset-[2px] tw:flex tw:items-center tw:justify-center tw:rounded tw:bg-game-text tw:text-card-ink"
        style={getOpacityFadeStyle(checked, reducedMotion)}
      >
        <i className="fas fa-check tw:text-[9px]" />
      </span>
    </span>
  );
}
