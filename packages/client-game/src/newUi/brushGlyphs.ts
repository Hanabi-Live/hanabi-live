/**
 * The ranks and suit letters in the corners of New UI cards, drawn as if with a flat brush. They
 * keep the hand-painted look of the classic card art, which matches the official Italian game, but
 * they have the plain shapes of normal digits and letters, so that they are easy to read on a small
 * card.
 *
 * Each character is a list of strokes along its center line. A brush, held at a fixed angle, moves
 * along each stroke, so that the stroke is wide where it moves across the brush and narrow where it
 * moves along it. The center lines are in a box whose top is at 0 and whose baseline is at 100.
 */

type Point = readonly [x: number, y: number];

/** A straight line, or a cubic Bezier curve with its two control points in the middle. */
type Segment = readonly [Point, Point] | readonly [Point, Point, Point, Point];

/** One movement of the brush, through segments that each start where the one before it ends. */
type Stroke = readonly Segment[];

/** The shape that a character's strokes paint, in the units of its center lines. */
export interface BrushGlyph {
  /** SVG path data. Its strokes overlap, so it must be filled with the "nonzero" rule. */
  readonly path: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** The brush that paints every character. */
const BRUSH = {
  /** The width of the brush's flat edge. */
  length: 15,
  /** The angle of the flat edge, in degrees counterclockwise from the horizontal. */
  angleDegrees: 40,
  /** The roundness of the brush, which keeps the narrowest part of a stroke this thick, twice. */
  radius: 3.5,
  /** How wide the brush is at the start and the end of a stroke, as a fraction of its width. */
  taperStart: 0.5,
  taperEnd: 0.6,
  /** How much of each end of a stroke the taper covers, as a fraction of the stroke. */
  taperLength: 0.2,
} as const;

/** How far the characters lean to the right, in degrees. */
const SLANT_DEGREES = 10;

/** The baseline of the center lines, which the slant does not move. */
const BASELINE = 100;

/** How many points of each curve and each line make up the outline of a stroke. */
const CURVE_STEPS = 16;
const LINE_STEPS = 6;

/** The largest angle between the points of a round end, in radians. */
const ARC_STEP = Math.PI / 12;

/** The center lines of each character. */
const STROKES: ReadonlyMap<string, readonly Stroke[]> = new Map<
  string,
  readonly Stroke[]
>([
  [
    "?",
    [
      [
        [
          [6, 22],
          [10, -2],
          [56, -4],
          [52, 24],
        ],
        [
          [52, 24],
          [48, 44],
          [30, 46],
          [30, 70],
        ],
      ],
      [
        // The dot is one dab of the brush.
        [
          [30, 91],
          [30, 92],
        ],
      ],
    ],
  ],
  [
    "1",
    [
      [
        [
          [12, 26],
          [20, 20],
          [30, 12],
          [38, 4],
        ],
      ],
      [
        [
          [38, 4],
          [36, 40],
          [34, 70],
          [32, 96],
        ],
      ],
    ],
  ],
  [
    "2",
    [
      [
        [
          [8, 30],
          [10, 6],
          [54, 0],
          [52, 30],
        ],
        [
          [52, 30],
          [50, 52],
          [22, 70],
          [8, 94],
        ],
        [
          [8, 94],
          [24, 90],
          [40, 92],
          [58, 92],
        ],
      ],
    ],
  ],
  [
    "3",
    [
      [
        [
          [8, 16],
          [26, -2],
          [58, 6],
          [50, 30],
        ],
        [
          [50, 30],
          [46, 42],
          [36, 46],
          [24, 48],
        ],
      ],
      [
        [
          [24, 48],
          [54, 46],
          [62, 70],
          [52, 84],
        ],
        [
          [52, 84],
          [42, 100],
          [14, 100],
          [4, 84],
        ],
      ],
    ],
  ],
  [
    "4",
    [
      [
        [
          [40, 4],
          [4, 66],
        ],
        [
          [4, 66],
          [60, 64],
        ],
      ],
      [
        [
          [46, 34],
          [42, 96],
        ],
      ],
    ],
  ],
  [
    "5",
    [
      [
        [
          [56, 6],
          [42, 7],
          [30, 6],
          [16, 8],
        ],
      ],
      [
        [
          [16, 8],
          [11, 48],
        ],
        [
          [11, 48],
          [30, 34],
          [60, 40],
          [56, 68],
        ],
        [
          [56, 68],
          [52, 96],
          [20, 100],
          [4, 86],
        ],
      ],
    ],
  ],
  [
    "A",
    [
      [
        [
          [4, 98],
          [34, 2],
        ],
        [
          [34, 2],
          [64, 98],
        ],
      ],
      [
        [
          [16, 64],
          [54, 62],
        ],
      ],
    ],
  ],
  [
    "B",
    [
      [
        [
          [8, 4],
          [8, 96],
        ],
      ],
      [
        [
          [8, 4],
          [36, 0],
          [54, 12],
          [46, 30],
        ],
        [
          [46, 30],
          [40, 44],
          [24, 46],
          [8, 48],
        ],
        [
          [8, 48],
          [44, 44],
          [62, 62],
          [52, 82],
        ],
        [
          [52, 82],
          [42, 98],
          [22, 96],
          [8, 96],
        ],
      ],
    ],
  ],
  [
    "C",
    [
      [
        [
          [58, 16],
          [44, -4],
          [4, 4],
          [4, 50],
        ],
        [
          [4, 50],
          [4, 96],
          [44, 104],
          [60, 80],
        ],
      ],
    ],
  ],
  [
    "D",
    [
      [
        [
          [8, 4],
          [8, 96],
        ],
      ],
      [
        [
          [8, 4],
          [70, 0],
          [70, 100],
          [8, 96],
        ],
      ],
    ],
  ],
  [
    "E",
    [
      [
        [
          [58, 4],
          [8, 4],
        ],
        [
          [8, 4],
          [8, 96],
        ],
        [
          [8, 96],
          [60, 96],
        ],
      ],
      [
        [
          [8, 48],
          [46, 47],
        ],
      ],
    ],
  ],
  [
    "F",
    [
      [
        [
          [58, 4],
          [8, 4],
        ],
        [
          [8, 4],
          [8, 98],
        ],
      ],
      [
        [
          [8, 48],
          [44, 47],
        ],
      ],
    ],
  ],
  [
    "G",
    [
      [
        [
          [58, 16],
          [44, -4],
          [4, 4],
          [4, 50],
        ],
        [
          [4, 50],
          [4, 96],
          [40, 104],
          [58, 84],
        ],
        [
          [58, 84],
          [58, 56],
        ],
        [
          [58, 56],
          [34, 56],
        ],
      ],
    ],
  ],
  [
    "H",
    [
      [
        [
          [8, 2],
          [8, 98],
        ],
      ],
      [
        [
          [56, 2],
          [56, 98],
        ],
      ],
      [
        [
          [8, 50],
          [56, 50],
        ],
      ],
    ],
  ],
  [
    "I",
    [
      [
        [
          [30, 4],
          [30, 96],
        ],
      ],
      [
        [
          [14, 4],
          [46, 4],
        ],
      ],
      [
        [
          [14, 96],
          [46, 96],
        ],
      ],
    ],
  ],
  [
    "J",
    [
      [
        [
          [24, 4],
          [62, 4],
        ],
      ],
      [
        [
          [48, 4],
          [48, 70],
        ],
        [
          [48, 70],
          [48, 102],
          [10, 102],
          [4, 80],
        ],
      ],
    ],
  ],
  [
    "K",
    [
      [
        [
          [8, 2],
          [8, 98],
        ],
      ],
      [
        [
          [56, 4],
          [10, 56],
        ],
      ],
      [
        [
          [24, 44],
          [60, 98],
        ],
      ],
    ],
  ],
  [
    "L",
    [
      [
        [
          [8, 2],
          [8, 96],
        ],
        [
          [8, 96],
          [58, 95],
        ],
      ],
    ],
  ],
  [
    "M",
    [
      [
        [
          [4, 98],
          [10, 4],
        ],
        [
          [10, 4],
          [36, 66],
        ],
        [
          [36, 66],
          [62, 4],
        ],
        [
          [62, 4],
          [68, 98],
        ],
      ],
    ],
  ],
  [
    "N",
    [
      [
        [
          [6, 98],
          [8, 4],
        ],
        [
          [8, 4],
          [56, 96],
        ],
        [
          [56, 96],
          [58, 2],
        ],
      ],
    ],
  ],
  [
    "O",
    [
      [
        [
          [30, 2],
          [-7, 2],
          [-7, 98],
          [30, 98],
        ],
        [
          [30, 98],
          [67, 98],
          [67, 2],
          [30, 2],
        ],
      ],
    ],
  ],
  [
    "P",
    [
      [
        [
          [8, 4],
          [8, 98],
        ],
      ],
      [
        [
          [8, 4],
          [40, 0],
          [58, 14],
          [54, 32],
        ],
        [
          [54, 32],
          [50, 50],
          [28, 54],
          [8, 52],
        ],
      ],
    ],
  ],
  [
    "Q",
    [
      [
        [
          [30, 2],
          [-7, 2],
          [-7, 98],
          [30, 98],
        ],
        [
          [30, 98],
          [67, 98],
          [67, 2],
          [30, 2],
        ],
      ],
      [
        [
          [36, 72],
          [64, 102],
        ],
      ],
    ],
  ],
  [
    "R",
    [
      [
        [
          [8, 4],
          [8, 98],
        ],
      ],
      [
        [
          [8, 4],
          [40, 0],
          [58, 14],
          [54, 32],
        ],
        [
          [54, 32],
          [50, 50],
          [28, 54],
          [8, 52],
        ],
      ],
      [
        [
          [26, 52],
          [60, 98],
        ],
      ],
    ],
  ],
  [
    "S",
    [
      [
        [
          [56, 14],
          [44, -2],
          [6, 0],
          [8, 24],
        ],
        [
          [8, 24],
          [10, 44],
          [54, 46],
          [56, 70],
        ],
        [
          [56, 70],
          [58, 100],
          [14, 102],
          [4, 84],
        ],
      ],
    ],
  ],
  [
    "T",
    [
      [
        [
          [2, 4],
          [64, 4],
        ],
      ],
      [
        [
          [33, 4],
          [33, 98],
        ],
      ],
    ],
  ],
  [
    "U",
    [
      [
        [
          [6, 2],
          [6, 40],
          [4, 96],
          [32, 98],
        ],
        [
          [32, 98],
          [60, 96],
          [58, 40],
          [58, 2],
        ],
      ],
    ],
  ],
  [
    "V",
    [
      [
        [
          [2, 2],
          [32, 98],
        ],
        [
          [32, 98],
          [62, 2],
        ],
      ],
    ],
  ],
  [
    "W",
    [
      [
        [
          [0, 2],
          [18, 98],
        ],
        [
          [18, 98],
          [36, 30],
        ],
        [
          [36, 30],
          [54, 98],
        ],
        [
          [54, 98],
          [72, 2],
        ],
      ],
    ],
  ],
  [
    "X",
    [
      [
        [
          [4, 2],
          [60, 98],
        ],
      ],
      [
        [
          [60, 2],
          [4, 98],
        ],
      ],
    ],
  ],
  [
    "Y",
    [
      [
        [
          [2, 2],
          [32, 50],
        ],
        [
          [32, 50],
          [62, 2],
        ],
      ],
      [
        [
          [32, 50],
          [30, 98],
        ],
      ],
    ],
  ],
  [
    "Z",
    [
      [
        [
          [6, 4],
          [58, 4],
        ],
        [
          [58, 4],
          [6, 96],
        ],
        [
          [6, 96],
          [60, 96],
        ],
      ],
    ],
  ],
]);

/** A point on a stroke, with the direction of the stroke there as a unit vector. */
interface StrokePoint {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  /** How far along its stroke the point is, from 0 to 1. */
  readonly fraction: number;
}

const SLANT = Math.tan((SLANT_DEGREES * Math.PI) / 180);

/** The direction of the brush's flat edge. The y axis points down. */
const BRUSH_EDGE = {
  x: Math.cos((BRUSH.angleDegrees * Math.PI) / 180),
  y: -Math.sin((BRUSH.angleDegrees * Math.PI) / 180),
} as const;

function slant(x: number, y: number): Point {
  return [x - (y - BASELINE) * SLANT, y];
}

function getSegmentPoint(segment: Segment, t: number): Point {
  if (segment.length === 2) {
    const [a, b] = segment;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  const [a, b, c, d] = segment;
  const u = 1 - t;
  return [
    u * u * u * a[0]
      + 3 * u * u * t * b[0]
      + 3 * u * t * t * c[0]
      + t * t * t * d[0],
    u * u * u * a[1]
      + 3 * u * u * t * b[1]
      + 3 * u * t * t * c[1]
      + t * t * t * d[1],
  ];
}

function getSegmentDirection(segment: Segment, t: number): Point {
  if (segment.length === 2) {
    const [a, b] = segment;
    return [b[0] - a[0], b[1] - a[1]];
  }

  const [a, b, c, d] = segment;
  const u = 1 - t;
  return [
    3 * u * u * (b[0] - a[0])
      + 6 * u * t * (c[0] - b[0])
      + 3 * t * t * (d[0] - c[0]),
    3 * u * u * (b[1] - a[1])
      + 6 * u * t * (c[1] - b[1])
      + 3 * t * t * (d[1] - c[1]),
  ];
}

/** The points along each segment of a stroke, after the slant. */
function getSegmentPoints(
  stroke: Stroke,
): ReadonlyArray<readonly StrokePoint[]> {
  return stroke.map((segment, segmentIndex) => {
    const steps = segment.length === 2 ? LINE_STEPS : CURVE_STEPS;
    const points: StrokePoint[] = [];
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const [x, y] = getSegmentPoint(segment, t);
      const [rawX, rawY] = getSegmentDirection(segment, t);
      const [slantedX, slantedY] = slant(x, y);
      const directionX = rawX - rawY * SLANT;
      const length = Math.hypot(directionX, rawY);
      points.push({
        x: slantedX,
        y: slantedY,
        dx: directionX / length,
        dy: rawY / length,
        // Each segment counts as an equal part of the stroke.
        fraction: (segmentIndex + t) / stroke.length,
      });
    }
    return points;
  });
}

/**
 * The point of the brush farthest in the direction (`nx`, `ny`), from the brush's center. The brush
 * is an ellipse, which is `halfLength` plus `BRUSH.radius` long along its edge and `BRUSH.radius`
 * thick across it.
 */
function getBrushEdgePoint(nx: number, ny: number, halfLength: number): Point {
  const along = halfLength + BRUSH.radius;
  const across = BRUSH.radius;
  const alongDot = BRUSH_EDGE.x * nx + BRUSH_EDGE.y * ny;
  const acrossDot = -BRUSH_EDGE.y * nx + BRUSH_EDGE.x * ny;
  const scale = Math.hypot(along * alongDot, across * acrossDot);
  const alongPart = (along * along * alongDot) / scale;
  const acrossPart = (across * across * acrossDot) / scale;
  return [
    BRUSH_EDGE.x * alongPart - BRUSH_EDGE.y * acrossPart,
    BRUSH_EDGE.y * alongPart + BRUSH_EDGE.x * acrossPart,
  ];
}

/** The half length of the brush at a fraction of the way along a stroke. */
function getHalfLength(fraction: number): number {
  const start =
    BRUSH.taperStart
    + (1 - BRUSH.taperStart) * Math.min(1, fraction / BRUSH.taperLength);
  const end =
    BRUSH.taperEnd
    + (1 - BRUSH.taperEnd) * Math.min(1, (1 - fraction) / BRUSH.taperLength);
  return (BRUSH.length / 2) * Math.min(1, start, end);
}

/** The points of the brush's edge, from the direction `from`, turning by `turn` radians. */
function getArc(
  x: number,
  y: number,
  from: number,
  turn: number,
  halfLength: number,
): readonly Point[] {
  const steps = Math.max(1, Math.ceil(Math.abs(turn) / ARC_STEP));
  const arc: Point[] = [];
  for (let step = 0; step <= steps; step++) {
    const angle = from + (turn * step) / steps;
    const [edgeX, edgeY] = getBrushEdgePoint(
      Math.cos(angle),
      Math.sin(angle),
      halfLength,
    );
    arc.push([x + edgeX, y + edgeY]);
  }
  return arc;
}

/** Where the line from `a` to `b` crosses the line from `c` to `d`, if it does. */
function getCrossing(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
): Point | undefined {
  const denominator =
    (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (denominator === 0) {
    return undefined;
  }
  const t =
    ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0]))
    / denominator;
  const u =
    ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0]))
    / denominator;
  return t <= 0 || t >= 1 || u <= 0 || u >= 1
    ? undefined
    : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * Removes the small loops of an outline. On the inner side of a curve, or where a side meets an
 * end, the brush's edge can turn back on itself, and the loop would stick out of the paint. A loop
 * has less than half of the outline's points, so the rest of the outline stays.
 */
function removeLoops(outline: readonly Point[]): readonly Point[] {
  const result = [...outline];
  for (let i = 0; i < result.length - 1; i++) {
    const maxJ = Math.min(result.length - 2, i + result.length / 2);
    for (let j = i + 2; j <= maxJ; j++) {
      const a = result[i];
      const b = result[i + 1];
      const c = result[j];
      const d = result[j + 1];
      if (
        a === undefined
        || b === undefined
        || c === undefined
        || d === undefined
      ) {
        continue;
      }
      const crossing = getCrossing(a, b, c, d);
      if (crossing !== undefined) {
        result.splice(i + 1, j - i, crossing);
        break;
      }
    }
  }
  return result;
}

/**
 * The outlines of the paint that the brush leaves along a stroke, one for each segment. Each side
 * follows the brush's edge, and each end is the shape of the brush. Where two segments meet, their
 * ends overlap, which makes a round corner.
 */
function getStrokeOutlines(stroke: Stroke): ReadonlyArray<readonly Point[]> {
  return getSegmentPoints(stroke).map((points) => {
    const left: Point[] = [];
    const right: Point[] = [];
    for (const point of points) {
      const halfLength = getHalfLength(point.fraction);
      const [edgeX, edgeY] = getBrushEdgePoint(-point.dy, point.dx, halfLength);
      left.push([point.x + edgeX, point.y + edgeY]);
      right.push([point.x - edgeX, point.y - edgeY]);
    }

    const first = points[0];
    const last = points.at(-1);
    if (first === undefined || last === undefined) {
      return [];
    }
    // Each end turns from one side to the other through the stroke's direction at that end. The y
    // axis points down, so the side at the angle of (-dy, dx) is on the left of the stroke.
    const endCap = getArc(
      last.x,
      last.y,
      Math.atan2(last.dx, -last.dy),
      -Math.PI,
      getHalfLength(last.fraction),
    );
    const startCap = getArc(
      first.x,
      first.y,
      Math.atan2(-first.dx, first.dy),
      -Math.PI,
      getHalfLength(first.fraction),
    );
    // The outline starts in the middle of a side, so that no loop wraps around its start.
    const middle = Math.floor(left.length / 2);
    const outline = removeLoops([
      ...left.slice(middle),
      ...endCap,
      ...right.toReversed(),
      ...startCap,
      ...left.slice(0, middle),
    ]);

    // Every outline goes around the same way, so that the paint adds up where outlines overlap.
    let area = 0;
    for (const [index, [x, y]] of outline.entries()) {
      const [nextX, nextY] = outline[(index + 1) % outline.length] ?? [x, y];
      area += x * nextY - nextX * y;
    }
    return area < 0 ? outline.toReversed() : outline;
  });
}

function formatNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function makeGlyph(strokes: readonly Stroke[]): BrushGlyph {
  const outlines = strokes.flatMap((stroke) => getStrokeOutlines(stroke));
  const points = outlines.flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    path: outlines
      .map(
        (outline) =>
          `M${outline.map(([x, y]) => `${formatNumber(x)},${formatNumber(y)}`).join("L")}Z`,
      )
      .join(""),
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/** The glyphs that were drawn so far. */
const glyphs = new Map<string, BrushGlyph>();

/**
 * Returns the brush shape of a rank or a suit's letter, or `undefined` if it has none. Every
 * uppercase letter, the digits 1 to 5, and "?" have a shape.
 */
export function getBrushGlyph(character: string): BrushGlyph | undefined {
  let glyph = glyphs.get(character);
  if (glyph === undefined) {
    const strokes = STROKES.get(character);
    if (strokes === undefined) {
      return undefined;
    }
    glyph = makeGlyph(strokes);
    glyphs.set(character, glyph);
  }
  return glyph;
}

/** The highest and lowest paint of the ranks 1 to 5. Letters fit the same box. */
export const RANK_GLYPH_BOX: Readonly<{ top: number; bottom: number }> =
  (() => {
    const rankGlyphs = ["1", "2", "3", "4", "5"].map((character) =>
      getBrushGlyph(character),
    );
    return {
      top: Math.min(...rankGlyphs.map((glyph) => glyph?.top ?? 0)),
      bottom: Math.max(...rankGlyphs.map((glyph) => glyph?.bottom ?? 0)),
    };
  })();
