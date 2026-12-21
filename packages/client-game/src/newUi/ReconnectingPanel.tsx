import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  breathe,
  useOnline,
  useShownAfterDelay,
} from "@hanabi-live/client-core/reconnecting.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { useLayoutEffect, useRef } from "react";
import { useFade } from "./motion.ts";

/**
 * The panel over the hands while the connection to the server is down. Until the game reloads, the
 * server receives no move, so the panel also stops clicks on the cards. The cards show through it,
 * so that the player can keep thinking about the game.
 */
export function ReconnectingPanel(): React.JSX.Element {
  const shown = useShownAfterDelay();
  return (
    // Before the message shows, the panel is still there and empty, so that no click reaches the
    // cards.
    <div
      className="tw:absolute tw:inset-0 tw:z-30"
      data-reconnecting-panel
      role="status"
    >
      {shown && <ReconnectingMessage />}
    </div>
  );
}

/**
 * The shaded cover of `ReconnectingPanel` and its message. The cards show through the cover, and
 * the text sits on a card of its own.
 */
function ReconnectingMessage(): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const online = useOnline();
  const serverRestarting = useAppSelector(
    (root) => root.session.serverRestarting,
  );
  const coverRef = useRef<HTMLDivElement>(null);
  const iconRef = useRef<HTMLElement>(null);

  // The message fades in, and the icon breathes while the client tries again. When the connection
  // comes back, a copy of it fades out (see `fadeOutCopy`). All of it only decorates.
  useFade(coverRef, {
    reducedMotion,
    fadesIn: true,
  });
  useLayoutEffect(() => {
    const icon = iconRef.current;
    if (icon === null || reducedMotion) {
      return undefined;
    }
    const breathing = breathe(icon);
    return () => {
      breathing.cancel();
    };
  }, [reducedMotion]);

  return (
    <div
      className="tw:absolute tw:inset-0 tw:flex tw:items-center tw:justify-center tw:phone:items-start tw:rounded-game-panel tw:bg-game-panel/60"
      ref={coverRef}
    >
      <div className="tw:flex tw:flex-col tw:items-center tw:gap-1 tw:rounded-game-panel tw:bg-game-panel tw:px-8 tw:py-6 tw:text-center tw:shadow-[0_12px_32px_rgb(0_0_0/55%)] tw:ring-1 tw:ring-game-line tw:phone:sticky tw:phone:top-12">
        <i
          aria-hidden="true"
          className={`fas ${serverRestarting ? "fa-server" : "fa-plug"} tw:mb-2 tw:text-4xl tw:text-game-turn`}
          ref={iconRef}
        />
        <div className="tw:text-2xl tw:font-bold tw:text-game-text">
          Reconnecting...
        </div>
        <p className="tw:m-0 tw:max-w-80 tw:text-sm tw:text-game-muted">
          {getText(online, serverRestarting)}
        </p>
      </div>
    </div>
  );
}

function getText(online: boolean, serverRestarting: boolean): string {
  if (!online) {
    return "Your device is offline. The game reconnects when the network is back.";
  }
  if (serverRestarting) {
    return "The server is doing a planned restart. Your game is safe. You can move again when the game reloads.";
  }
  return "The connection to the server dropped. You can move again when the game reloads.";
}
