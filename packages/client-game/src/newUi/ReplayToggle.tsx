// The button that goes into the in-game replay and back out.

import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { FadeInLabel } from "@hanabi-live/client-core/FadeLayer.tsx";
import { useLayoutEffect, useRef } from "react";
import { getVisibilityTransition } from "./motion.ts";
import { STATUS_BAR_BUTTON_CLASS } from "./surfaces.ts";

/** How many times the replay button pulses when it becomes our turn while we look back. */
const OUR_TURN_PULSES = 3;

/** How long one pulse of the replay button takes, in milliseconds. */
const OUR_TURN_PULSE_MILLISECONDS = 1200;

/** How far the ring of a pulse grows out from the replay button, in CSS pixels. */
const OUR_TURN_PULSE_REACH = 12;

export interface ReplayToggleProps {
  readonly inReplay: boolean;
  /** Whose turn it is in the game now, which the screen does not show while we look back. */
  readonly currentName: string | undefined;
  readonly ourTurn: boolean;
  readonly onToggle: () => void;
}

/**
 * One button goes into the in-game replay and back out, so that a player finds the way out where
 * they went in. In the replay, it is lit and says whose turn it is in the game. When it is our
 * turn, it is in the color that marks our turn. When our turn comes while we look back, a ring also
 * pulses out of it a few times, so that we do not keep the other players waiting. Both labels hold
 * their space, so the button keeps its size, and the buttons beside it do not move.
 */
export function ReplayToggle({
  inReplay,
  currentName,
  ourTurn,
  onToggle,
}: ReplayToggleProps): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const ringRef = useRef<HTMLSpanElement>(null);
  const wasOurTurn = useRef(ourTurn);
  useLayoutEffect(() => {
    const ring = ringRef.current;
    const turnCame = ourTurn && !wasOurTurn.current;
    wasOurTurn.current = ourTurn;
    if (ring === null || !turnCame || !inReplay || reducedMotion) {
      return undefined;
    }
    // The ring is an outline, which grows by its offset. A scaled ring would make the panel's tab
    // overflow and show a scroll bar for a moment, which wraps the buttons again. An outline does
    // not make an element overflow.
    const pulse = ring.animate(
      [
        {
          opacity: 0.8,
          outlineOffset: "0px",
        },
        {
          opacity: 0,
          outlineOffset: `${OUR_TURN_PULSE_REACH}px`,
        },
      ],
      {
        duration: OUR_TURN_PULSE_MILLISECONDS,
        easing: "ease-out",
        iterations: OUR_TURN_PULSES,
      },
    );
    return () => {
      pulse.cancel();
    };
  }, [ourTurn, inReplay, reducedMotion]);

  // In the replay, the button is lit, in the color of our turn when it is our turn. Each color is a
  // layer that fades in and out over the button, and one label fades into the other. Only opacities
  // animate, never a color (see `useModeFade`).
  function getFadeStyle(shown: boolean): React.CSSProperties {
    return {
      opacity: shown ? 1 : 0,
      transition: reducedMotion ? undefined : getVisibilityTransition(shown),
    };
  }

  return (
    <div className="tw:relative tw:shrink-0">
      <span
        aria-hidden="true"
        className="tw:pointer-events-none tw:absolute tw:inset-0 tw:rounded-game-control tw:opacity-0 tw:outline-2 tw:outline-game-turn"
        ref={ringRef}
      />
      <button
        className={`${STATUS_BAR_BUTTON_CLASS} tw:group/replay tw:relative tw:isolate tw:grid tw:leading-tight`}
        onClick={onToggle}
        type="button"
      >
        <span
          aria-hidden="true"
          className="tw:pointer-events-none tw:absolute tw:inset-0 tw:-z-10 tw:rounded-[inherit] tw:bg-game-text tw:inset-shadow-[0_1px_0_rgb(255_255_255/18%)] tw:group-hover/replay:bg-white"
          style={getFadeStyle(inReplay)}
        />
        <span
          aria-hidden="true"
          className="tw:pointer-events-none tw:absolute tw:inset-0 tw:-z-10 tw:rounded-[inherit] tw:bg-game-turn tw:inset-shadow-[0_1px_0_rgb(255_255_255/18%)] tw:group-hover/replay:brightness-110"
          style={getFadeStyle(inReplay && ourTurn)}
        />
        <span
          className={`tw:flex tw:items-center tw:justify-center tw:gap-2 tw:[grid-area:1/1] ${inReplay ? "tw:invisible" : ""}`}
          style={getFadeStyle(!inReplay)}
        >
          <i aria-hidden="true" className="fas fa-arrow-rotate-left" />
          Replay
        </span>
        <span
          className={`tw:flex tw:items-center tw:justify-center tw:gap-2 tw:font-bold tw:text-card-ink tw:[grid-area:1/1] ${inReplay ? "" : "tw:invisible"}`}
          style={getFadeStyle(inReplay)}
        >
          {/* The arrow sits beside both lines, as on the lobby's "Return" buttons. */}
          <i aria-hidden="true" className="fas fa-arrow-left" />
          <span className="tw:flex tw:flex-col tw:items-center">
            {/* On a narrow window, the button says only "Back", which is easy to read and lets
                all of the buttons fit in one row on a phone. */}
            <span className="tw:phone:hidden">Back to the game</span>
            <span className="tw:hidden tw:phone:inline">Back</span>
            {/* The name does not widen the button. A long one is cut off. */}
            {currentName !== undefined && (
              <span
                className={`tw:w-0 tw:min-w-full tw:truncate tw:text-center tw:text-xs tw:phone:hidden ${ourTurn ? "tw:font-bold" : "tw:font-medium tw:opacity-70"}`}
                data-live-turn
              >
                <FadeInLabel
                  label={ourTurn ? "Your turn" : `${currentName}'s turn`}
                  reducedMotion={reducedMotion}
                />
              </span>
            )}
          </span>
        </span>
      </button>
    </div>
  );
}
