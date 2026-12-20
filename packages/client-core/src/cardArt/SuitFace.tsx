// A card of a suit, face up, as the lobby draws it, such as in the deck of the variant builder and
// on an achievement.

import type { Suit, Variant } from "@hanabi-live/game";
import { CARD_CORNER_PER_WIDTH, CARD_HEIGHT_PER_WIDTH } from "./constants.ts";
import { Pip } from "./Pip.tsx";
import { getCardBackgroundCss } from "./suitGradient.ts";

/**
 * The width of the area that a card's pip is drawn in, as a fraction of the card's width. The pip
 * itself fills about half of it.
 */
const PIP_PER_CARD_WIDTH = 1.2;

const FACE_CLASS =
  "tw:flex tw:items-center tw:justify-center tw:shadow-[0_1px_3px_rgb(0_0_0/0.35)] tw:ring-1 tw:ring-black/30";

/**
 * A card of a suit, face up, with the suit's color. It shows a white pip, or `children` in place of
 * the pip.
 */
export function SuitFace({
  cardWidth,
  children,
  className,
  style,
  suit,
  variant,
}: {
  /** In CSS pixels. */
  readonly cardWidth: number;
  readonly children?: React.ReactNode;
  /** More classes for the card. */
  readonly className?: string;
  readonly style?: React.CSSProperties;
  readonly suit: Suit;
  readonly variant: Variant;
}): React.JSX.Element {
  return (
    <div
      className={
        className === undefined ? FACE_CLASS : `${FACE_CLASS} ${className}`
      }
      style={{
        ...style,
        width: cardWidth,
        height: cardWidth * CARD_HEIGHT_PER_WIDTH,
        borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
        background: getCardBackgroundCss(suit),
      }}
    >
      {children ?? (
        <Pip
          fill="white"
          shadow
          size={cardWidth * PIP_PER_CARD_WIDTH}
          suit={suit}
          variant={variant}
        />
      )}
    </div>
  );
}
