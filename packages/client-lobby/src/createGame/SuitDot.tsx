import { getCardBackgroundCss } from "@hanabi-live/client-core/cardArt/suitGradient.ts";
import type { Suit } from "@hanabi-live/game";

/**
 * A dot in the colors of a suit, next to its name. A part without a suit, such as Deceptive, has an
 * outlined dot with a mark, so that its name lines up with the others and the dot does not look
 * missing.
 */
export function SuitDot({
  size,
  suit,
}: {
  /** A Tailwind class that sets the width and the height. */
  readonly size: string;
  readonly suit: Suit | undefined;
}): React.JSX.Element {
  if (suit === undefined) {
    return (
      <span
        aria-hidden
        className={`tw:flex ${size} tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:border tw:border-solid tw:border-current tw:opacity-70`}
      >
        <span className="tw:text-[0.6em] tw:leading-none tw:font-bold">?</span>
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={`tw:block ${size} tw:shrink-0 tw:rounded-full tw:border tw:border-solid tw:border-black/40`}
      style={{ background: getCardBackgroundCss(suit) }}
    />
  );
}
