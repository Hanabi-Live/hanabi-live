/**
 * The fonts of emoji, such as the animals of hidden clues. Without them, a text font that has a
 * black-and-white copy of an emoji (such as DejaVu Sans, which has the cow but not the pig) draws
 * it.
 */
const EMOJI_FONT_FAMILY =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/** An emoji in a color emoji font. */
export function AnimalEmoji({
  emoji,
  fontSize,
}: {
  readonly emoji: string;
  /** In CSS pixels. */
  readonly fontSize: number;
}): React.JSX.Element {
  return (
    <span
      className="tw:block tw:font-normal tw:leading-none"
      style={{
        fontFamily: EMOJI_FONT_FAMILY,
        fontSize,
      }}
    >
      {emoji}
    </span>
  );
}
