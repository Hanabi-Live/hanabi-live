import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";

const BOT_TOOLTIP = "This account is a bot.";

const ROBOT_EMOJI = "\u{1F916}";

/**
 * The mark of a bot account, which goes next to its name. By default, it fits the slot of the
 * online users list.
 */
export function BotIcon({
  className = "tw:relative tw:-top-[0.125em] tw:text-[0.7em]",
}: {
  readonly className?: string;
}): React.JSX.Element {
  const ref = tooltipRef(BOT_TOOLTIP, { instant: true });

  return (
    <span
      aria-label="Bot"
      className={`${className} tw:leading-none`}
      ref={ref}
      role="img"
    >
      {ROBOT_EMOJI}
    </span>
  );
}
