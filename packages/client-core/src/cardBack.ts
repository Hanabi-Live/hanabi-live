// The look of the back of a card, which the game screen and the lobby share.

/**
 * The color of the firework on the back of a card in a hand: the white of the site's logo, faded.
 */
const FIREWORK_COLOR = "rgb(255 255 255 / 38%)";

/**
 * The petals of the firework, like the petals of the palm on the front card of the site's logo.
 * Each is a teardrop that starts thin near the middle of the burst and ends round. They go most of
 * the way around, longer at the top and shorter at the bottom, at uneven angles and lengths, so
 * that the burst looks thrown rather than drawn with a compass. Each petal is its direction in
 * degrees (-90 points straight up) and its length.
 */
const PETALS = [
  // The long petals.
  [-164, 36],
  [-131, 42],
  [-99, 38],
  [-68, 44],
  [-38, 39],
  [-9, 35],
  [36, 28],
  [58, 22],
  [122, 24],
  [157, 30],
  // The short petals, between the long ones.
  [-148, 22],
  [-114, 25],
  [-83, 20],
  [-53, 27],
  [91, 17],
  [140, 18],
  [178, 21],
] as const;

/** The width of the round end of a petal, as a fraction of its length. */
const PETAL_END_PER_LENGTH = 0.2;

/**
 * How far a petal bends down, as a fraction of its length, the most for a petal that points
 * sideways.
 */
const PETAL_DROOP_PER_LENGTH = 0.22;

/**
 * The distance from the middle of the burst to where each petal starts, which leaves the middle
 * open.
 */
const PETAL_START = 10;

function toDataUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function format(value: number): string {
  return value.toFixed(2);
}

interface PetalShape {
  readonly path: string;

  /** The box around the petal. */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function getPetalShape(angle: number, length: number): PetalShape {
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const startX = PETAL_START * cos;
  const startY = PETAL_START * sin;
  const controlX = 0.55 * length * cos;
  const controlY = 0.55 * length * sin;
  const endX = length * cos;
  // The petal bends down a little, like a falling spark.
  const endY = length * sin + PETAL_DROOP_PER_LENGTH * length * cos * cos;
  // The round end is a circle across the end of the curve.
  const directionX = endX - controlX;
  const directionY = endY - controlY;
  const directionLength = Math.hypot(directionX, directionY);
  const radius = (PETAL_END_PER_LENGTH * length) / 2;
  const normalX = (-directionY / directionLength) * radius;
  const normalY = (directionX / directionLength) * radius;
  const path = [
    `M${format(startX)} ${format(startY)}`,
    `Q${format(controlX + normalX / 2)} ${format(controlY + normalY / 2)} ${format(endX + normalX)} ${format(endY + normalY)}`,
    `A${format(radius)} ${format(radius)} 0 1 0 ${format(endX - normalX)} ${format(endY - normalY)}`,
    `Q${format(controlX - normalX / 2)} ${format(controlY - normalY / 2)} ${format(startX)} ${format(startY)}`,
    "Z",
  ].join("");
  return {
    path,
    minX: Math.min(startX, endX - radius),
    minY: Math.min(startY, endY - radius),
    maxX: Math.max(startX, endX + radius),
    maxY: Math.max(startY, endY + radius),
  };
}

const FIREWORK = (() => {
  const shapes = PETALS.map(([angle, length]) => getPetalShape(angle, length));
  // The box fits the drawing, so that the drawing, not the middle of the burst, is in the middle of
  // the card.
  const minX = Math.min(...shapes.map((shape) => shape.minX));
  const minY = Math.min(...shapes.map((shape) => shape.minY));
  const width = Math.max(...shapes.map((shape) => shape.maxX)) - minX;
  const height = Math.max(...shapes.map((shape) => shape.maxY)) - minY;
  return toDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${format(minX)} ${format(minY)} ${format(width)} ${format(height)}"><path fill="${FIREWORK_COLOR}" d="${shapes.map((shape) => shape.path).join("")}"/></svg>`,
  );
})();

/** The width of the firework, as a fraction of the card's width. */
const FIREWORK_SIZE = "74%";

const LATTICE = [
  "repeating-linear-gradient(45deg, rgb(255 255 255 / 7%) 0 1px, transparent 1px 7px)",
  "repeating-linear-gradient(-45deg, rgb(255 255 255 / 7%) 0 1px, transparent 1px 7px)",
] as const;

/**
 * The back of a card: dark ink with a faint diagonal lattice, so that a pile of them reads as
 * face-down cards. The deck and the open seats of a pre-game table use it.
 */
export const CARD_BACK_STYLE = {
  backgroundColor: "var(--card-ink)",
  backgroundImage: LATTICE.join(", "),
} as const;

/**
 * The back of a card in a hand: the plain back with a firework in the style of the site's logo. A
 * card with a "blank" note and a card that a hypothetical hides use it. The deck leaves out the
 * firework, so that it does not cover the count of cards.
 */
export const HAND_CARD_BACK_STYLE = {
  backgroundColor: "var(--card-ink)",
  backgroundImage: [FIREWORK, ...LATTICE].join(", "),
  backgroundPosition: "center, 0 0, 0 0",
  backgroundRepeat: "no-repeat, repeat, repeat",
  backgroundSize: `${FIREWORK_SIZE} auto, auto, auto`,
} as const;
