/**
 * The fonts of emoji, such as the animals of hidden clues. Without them, a text font that has a
 * black-and-white copy of an emoji (such as DejaVu Sans, which has the cow but not the pig) draws
 * it.
 */
const EMOJI_FONT_FAMILY =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/**
 * How many canvas pixels stand for one CSS pixel when an emoji is drawn to find its ink, so that
 * the ink's center is exact to a fraction of a pixel.
 */
const MEASURE_SCALE = 4;

/** The alpha above which a pixel counts as ink, from 0 to 255. */
const INK_ALPHA = 20;

interface Offset {
  readonly x: number;
  readonly y: number;
}

const NO_OFFSET = {
  x: 0,
  y: 0,
} as const;

/** The offsets that were measured, by emoji and font size. */
const inkOffsets = new Map<string, Offset>();

/**
 * How far the center of an emoji's ink is from the center of its line box, in CSS pixels. An emoji
 * font centers the glyph's box, not its drawing, and each font places its drawings in a different
 * spot. The offset is measured at each font size, since the browser rounds a font's ascent and
 * descent to whole pixels.
 */
function getInkOffset(emoji: string, fontSize: number): Offset {
  const key = `${emoji} ${fontSize}`;
  const cached = inkOffsets.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const offset = measureInkOffset(emoji, fontSize);
  inkOffsets.set(key, offset);
  return offset;
}

function measureInkOffset(emoji: string, fontSize: number): Offset {
  // The canvas has room for the ink on every side of the glyph's box.
  const canvasSize = Math.ceil(3 * fontSize * MEASURE_SCALE);
  const canvas = document.createElement("canvas");
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    return NO_OFFSET;
  }

  context.scale(MEASURE_SCALE, MEASURE_SCALE);
  context.font = `${fontSize}px ${EMOJI_FONT_FAMILY}`;
  const metrics = context.measureText(emoji);
  const left = fontSize;
  const baseline = fontSize + metrics.fontBoundingBoxAscent;
  context.fillText(emoji, left, baseline);

  const { data } = context.getImageData(0, 0, canvasSize, canvasSize);
  let minX = canvasSize;
  let maxX = -1;
  let minY = canvasSize;
  let maxY = -1;
  for (let y = 0; y < canvasSize; y++) {
    for (let x = 0; x < canvasSize; x++) {
      const alpha = data[(y * canvasSize + x) * 4 + 3] ?? 0;
      if (alpha <= INK_ALPHA) {
        continue;
      }

      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX === -1) {
    return NO_OFFSET;
  }

  const box = measureLineBox(emoji, fontSize);
  const inkCenterX = (minX + maxX + 1) / 2 / MEASURE_SCALE;
  const inkCenterY = (minY + maxY + 1) / 2 / MEASURE_SCALE;
  return {
    x: inkCenterX - left - box.width / 2,
    y: inkCenterY - baseline + box.baseline - fontSize / 2,
  };
}

/**
 * The width of an emoji and the height of its baseline in a line box one font size high, as the
 * page lays them out.
 */
function measureLineBox(
  emoji: string,
  fontSize: number,
): { readonly width: number; readonly baseline: number } {
  const line = document.createElement("div");
  line.style.position = "absolute";
  line.style.visibility = "hidden";
  line.style.lineHeight = "1";
  line.style.fontFamily = EMOJI_FONT_FAMILY;
  line.style.fontSize = `${fontSize}px`;
  const marker = document.createElement("span");
  marker.style.display = "inline-block";
  line.append(emoji, marker);
  document.body.append(line);
  const lineRect = line.getBoundingClientRect();
  const markerRect = marker.getBoundingClientRect();
  line.remove();
  return {
    width: markerRect.left - lineRect.left,
    baseline: markerRect.bottom - lineRect.top,
  };
}

/** An emoji in a color emoji font, with its ink centered where its box would be. */
export function AnimalEmoji({
  emoji,
  fontSize,
}: {
  readonly emoji: string;

  /** In CSS pixels. */
  readonly fontSize: number;
}): React.JSX.Element {
  const offset = getInkOffset(emoji, fontSize);
  return (
    <span
      className="tw:block tw:font-normal tw:leading-none"
      style={{
        fontFamily: EMOJI_FONT_FAMILY,
        fontSize,
        transform: `translate(${-offset.x}px, ${-offset.y}px)`,
      }}
    >
      {emoji}
    </span>
  );
}
