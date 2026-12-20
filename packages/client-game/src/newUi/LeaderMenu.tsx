import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import { store } from "@hanabi-live/client-core/store.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { Spectator } from "@hanabi-live/data";
import { useLayoutEffect, useRef, useState } from "react";
import { isLeaderAway, setLeader } from "../leader.ts";
import { useCloseOnOutsideClick } from "./hooks.ts";
import { Menu, MENU_BUTTON_CLASS, MenuCaret } from "./Menu.tsx";
import { SLIDE } from "./motion.ts";
import {
  MENU_ITEM_CLASS,
  MENU_ITEM_COLOR_CLASS,
  MENU_LABEL_CLASS,
  REPLAY_BAR_BUTTON_CLASS,
} from "./surfaces.ts";

const BUTTON_CLASS = `${REPLAY_BAR_BUTTON_CLASS} ${MENU_BUTTON_CLASS} tw:w-full tw:min-w-0`;

/** How long the crown pulses when the leader changes, in milliseconds. */
const CROWN_PULSE_MILLISECONDS = 1000;

/** The smallest size of the leader's name, as a fraction of its full size. */
const LEADER_NAME_MIN_SCALE = 0.75;

/** A person to set as the new leader. */
const ITEM_CLASS = `tw:group tw:flex tw:items-center tw:gap-2.5 ${MENU_ITEM_CLASS} ${MENU_ITEM_COLOR_CLASS}`;

/**
 * The shared replay's leader menu, which shows who leads and sets a new leader. Everyone in the
 * replay has it, so a follower can also make themselves the leader. The list follows the people in
 * the replay while it is open.
 */
export function LeaderMenu({
  spectators,
  leader,
  amLeader,
}: {
  readonly spectators: readonly Spectator[];
  /** The username of the leader. */
  readonly leader: string;
  readonly amLeader: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useCloseOnOutsideClick(open, containerRef, setOpen);

  // The crown pulses when the leader changes, so that everyone sees it. It does not pulse when the
  // menu first shows, such as when the game ends. It only decorates.
  const crownRef = useRef<HTMLElement>(null);
  const previousLeaderRef = useRef(leader);
  useLayoutEffect(() => {
    const previousLeader = previousLeaderRef.current;
    previousLeaderRef.current = leader;
    const crown = crownRef.current;
    if (
      crown === null
      || previousLeader === leader
      || store.getState().session.settings.reducedMotion
    ) {
      return undefined;
    }

    const animation = crown.animate(
      [
        { transform: "scale(1)" },
        {
          transform: "scale(1.6)",
          filter: "drop-shadow(0 0 6px var(--game-screen-mode))",
          offset: 0.35,
        },
        { transform: "scale(1)" },
      ],
      {
        duration: CROWN_PULSE_MILLISECONDS,
        easing: SLIDE.easing,
      },
    );
    return () => {
      animation.cancel();
    };
  }, [leader]);

  const others = spectators.filter(
    (spectator) => spectator.username !== leader,
  );
  // A leader who is away has a broken link and a red name, as a disconnected player has in a game.
  const away = !amLeader && isLeaderAway(leader, spectators);
  const { tooltip, nameClass } = leaderLook(leader, amLeader, away);

  return (
    <div className="tw:relative tw:flex tw:min-w-0" ref={containerRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        // The crown says that the name is the leader's, so the text leaves out "Leader:" to save
        // room in the bar.
        aria-label={`Leader: ${leader}${away ? " (disconnected)" : ""}`}
        className={BUTTON_CLASS}
        onClick={() => {
          setOpen(!open);
        }}
        // The tooltip would cover the open menu, so it closes when the menu opens.
        ref={tooltipRefHtml(open ? undefined : tooltip)}
        type="button"
      >
        <i
          aria-hidden="true"
          className="fas fa-crown tw:inline-block tw:text-game-mode"
          ref={crownRef}
        />
        {/* A long name makes the text smaller, so that the button does not push the steps in the
            middle of the bar to the side. */}
        {/* The leader's name is orange when it is ours, as in the list of people watching. */}
        <FitText
          // Smaller text would be hard to read. A longer name is cut off, and the tooltip names the
          // leader in full.
          minScale={LEADER_NAME_MIN_SCALE}
          text={<span className={nameClass}>{leader}</span>}
        />
        {away && (
          <i
            aria-hidden="true"
            className="fas fa-link-slash tw:text-game-error"
            data-leader-away
          />
        )}
        {/* The caret points the way that the menu opens. */}
        <MenuCaret open={open} />
      </button>
      {open && (
        <Menu align="left" className="tw:min-w-52">
          <span className={MENU_LABEL_CLASS}>
            {others.length === 0 ? "No one else is here." : "Set new leader to"}
          </span>
          {others.map((spectator) => (
            <button
              className={ITEM_CLASS}
              key={spectator.userId}
              onClick={() => {
                setOpen(false);
                setLeader(spectator.userId);
              }}
              role="menuitem"
              type="button"
            >
              {/* The crown lights up on the person that it would make the leader. */}
              <i
                aria-hidden="true"
                className="fas fa-crown tw:text-[13px] tw:text-game-muted tw:group-hover:text-game-mode"
              />
              {spectator.username}
            </button>
          ))}
        </Menu>
      )}
    </div>
  );
}

/** The tooltip of the leader menu, and the color of the leader's name. */
function leaderLook(
  leader: string,
  amLeader: boolean,
  away: boolean,
): { tooltip: string; nameClass: string | undefined } {
  if (amLeader) {
    return {
      tooltip:
        "You lead the shared replay. Set someone else as the new leader.",
      nameClass: "tw:text-name-me",
    };
  }

  const name = `<strong>${escapeHtml(leader)}</strong>`;
  if (away) {
    return {
      tooltip: `${name} leads the shared replay, but is disconnected. If they do not come back soon, the lead passes to someone who is here. Set a new leader, such as yourself.`,
      nameClass: "tw:text-game-error",
    };
  }

  return {
    tooltip: `${name} leads the shared replay. Set a new leader, such as yourself.`,
    nameClass: undefined,
  };
}
