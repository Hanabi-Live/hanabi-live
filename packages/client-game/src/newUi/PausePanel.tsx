import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { useRef } from "react";
import { useAppeared, useFade } from "./motion.ts";
import { RAISED_BUTTON_CLASS } from "./surfaces.ts";

/** The shadow and the outline of a card that holds a message over the hands. */
export const MESSAGE_CARD_CLASS =
  "tw:shadow-[0_12px_32px_rgb(0_0_0/55%)] tw:ring-1 tw:ring-game-line";

/**
 * The text of a message over the hands: a large icon in the color of the turn, a title, and a line
 * that says more.
 */
export function MessageText({
  icon,
  iconRef,
  label,
  textClassName,
  children,
}: {
  /** The Font Awesome class of the icon. */
  readonly icon: string;
  readonly iconRef?: React.Ref<HTMLElement>;
  readonly label: string;

  /** The classes of the line that says more, such as its widest width. */
  readonly textClassName: string;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <i
        aria-hidden="true"
        className={`fas ${icon} tw:mb-2 tw:text-4xl tw:text-game-turn`}
        ref={iconRef}
      />
      <div className="tw:text-2xl tw:font-bold tw:text-game-text">{label}</div>
      <p className={`tw:m-0 tw:text-sm tw:text-game-muted ${textClassName}`}>
        {children}
      </p>
    </>
  );
}

interface PausePanelProps {
  readonly pausedBy: string;

  /** Whether the server has not yet answered our unpause, which disables the button. */
  readonly unpauseSent: boolean;

  /** Unpauses the game. It is `undefined` for a spectator, who cannot unpause it. */
  readonly onUnpause: (() => void) | undefined;
}

/**
 * The panel that covers the hands while the game is paused. It says who paused the game, and a
 * player can unpause it from here. The chat and the way back to the lobby stay in their usual
 * places. It is `undefined` while the game is not paused.
 */
export function PausePanel({
  pausedBy,
  ...props
}: Omit<PausePanelProps, "pausedBy"> & {
  readonly pausedBy: string | undefined;
}): React.JSX.Element | undefined {
  const appeared = useAppeared(pausedBy !== undefined);
  return pausedBy === undefined ? undefined : (
    <Panel {...props} fadesIn={appeared} pausedBy={pausedBy} />
  );
}

function Panel({
  pausedBy,
  unpauseSent,
  onUnpause,
  fadesIn,
}: PausePanelProps & {
  /** Whether the panel fades in, which it does only when the game pauses while the screen shows. */
  readonly fadesIn: boolean;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);

  // The panel fades in as fast as a tooltip opens, so that the pause reads as something that just
  // happened. The hands under it hide only once it has faded in. When the game goes on, a copy of
  // it fades out over the hands as fast as a tooltip closes (see `fadeOutCopy`).
  useFade(panelRef, {
    reducedMotion,
    fadesIn,
  });

  return (
    // Over all of the hands, so that no one studies the cards while the game is paused. The hands
    // keep their size under it.
    <div
      className={`tw:absolute tw:inset-0 tw:z-20 tw:flex tw:items-center tw:justify-center tw:phone:items-start tw:rounded-game-panel tw:bg-game-panel ${MESSAGE_CARD_CLASS}`}
      data-pause-panel
      ref={panelRef}
      role="status"
    >
      {/* On a narrow screen, the hands can be taller than the window, so the text stays in view
          while the player scrolls. */}
      <div className="tw:flex tw:flex-col tw:items-center tw:gap-1 tw:px-8 tw:text-center tw:phone:sticky tw:phone:top-0 tw:phone:py-12">
        <MessageText
          icon="fa-pause"
          label="Game paused"
          textClassName="tw:max-w-72 tw:truncate"
        >
          {pausedBy} paused the game.
        </MessageText>
        {onUnpause !== undefined && (
          <button
            className={`tw:mt-4 tw:flex tw:h-11 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-game-control tw:border-0 tw:bg-game-text tw:px-5 tw:text-[15px] tw:font-bold tw:text-card-ink tw:hover:brightness-110 tw:disabled:cursor-default tw:disabled:opacity-40 tw:disabled:hover:brightness-100 ${RAISED_BUTTON_CLASS}`}
            disabled={unpauseSent}
            onClick={onUnpause}
            type="button"
          >
            <i aria-hidden="true" className="fas fa-play" />
            Unpause
          </button>
        )}
      </div>
    </div>
  );
}
