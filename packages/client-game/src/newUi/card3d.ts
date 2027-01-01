// The art and the light of the New UI cards, which "Card3d.tsx" draws as 3D objects with CSS. Each
// card is card stock with a thickness and a printed face or back, under one lamp, and it casts a
// shadow on the felt.

import {
  CARD_FACE_SHADOW_BLUR,
  CARD_H,
  CARD_W,
  FACE_BORDER_WIDTH,
  getCardCornerRadius,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { drawPip } from "@hanabi-live/client-core/cardArt/drawPip.ts";
import { addEvenColorStops } from "@hanabi-live/client-core/cardArt/suitGradient.ts";
import { HAND_CARD_BACK_STYLE } from "@hanabi-live/client-core/cardBack.ts";
import type { Suit, Variant } from "@hanabi-live/game";
import { clamp } from "complete-common";

/** What is printed on a card's face, in the card's own units (`CARD_W` by `CARD_H`). */
export interface Card3dArt {
  /** A key that is the same for every face that looks the same. */
  readonly key: string;

  /** Whether the card shows its back. */
  readonly back: boolean;

  /** The colors of the face from its top-left corner to its bottom-right one. */
  readonly background: readonly string[];

  /**
   * The color of the card's edge. A face with a suit-colored border has an edge of the same color,
   * so that the border goes on around the edge, and no pale line shows under it. Other cards have
   * the color of card stock.
   */
  readonly edge: string | undefined;

  /** The colors of the border around the face, from its top-left corner to its bottom-right one. */
  readonly border: readonly string[];

  readonly suit: Suit | undefined;
  readonly variant: Variant;

  /** The centers and the widths of the pips. */
  readonly pips: ReadonlyArray<{
    readonly x: number;
    readonly y: number;
    readonly size: number;
  }>;

  /** The label in the top-left corner, such as the rank, and its copy in the bottom-right one. */
  readonly label: Card3dLabel | undefined;
}

interface Card3dLabel {
  readonly parts: ReadonlyArray<{
    /** The SVG path of the glyph. */
    readonly path: string;

    /** Where the path's origin goes on the card, and how large it is. */
    readonly x: number;
    readonly y: number;
    readonly scale: number;

    /** Whether this copy is turned over, in the bottom-right corner. */
    readonly turnedOver: boolean;

    /** Where the colors of the ink start and end, in the path's own units. */
    readonly inkTop: number;
    readonly inkBottom: number;
  }>;

  /** The colors of the label from the top of each glyph to its bottom. */
  readonly ink: readonly string[];
  readonly outlineWidth: number;
  readonly outlineColor: string;
}

/** How a card leans, as in its CSS transform. */
export interface Card3dPose {
  /** The angles of `rotateX` and `rotateY`, in degrees. */
  readonly rotateX: number;
  readonly rotateY: number;

  /** The distance of `translateZ`, toward the viewer, in CSS pixels. */
  readonly lift: number;
}

/** The pose of a card that lies flat, as it does at rest on the table. */
export const FLAT_POSE = {
  rotateX: 0,
  rotateY: 0,
  lift: 0,
} as const satisfies Card3dPose;

/** The distance in which the perspective of a leaning card works, in CSS pixels. */
export const CARD_PERSPECTIVE_PIXELS = 700;

/** The CSS transform of a card that leans in a pose. */
export function getLeanTransform({
  rotateX,
  rotateY,
  lift,
}: Card3dPose): string {
  return `perspective(${CARD_PERSPECTIVE_PIXELS}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) translateZ(${lift}px)`;
}

/** How far the felt is under a card that rests on it, as a fraction of the card's width. */
export const FLOOR_GAP_PER_WIDTH = 0.03;

/**
 * The soft shadow that the light of the room casts under a card, as fractions of the card's width:
 * how far it spreads past the card's edges, and how far down it lies. `opacity` is its darkness
 * under the card.
 */
export const AMBIENT_SHADOW = {
  spread: 0.1,
  drop: 0.04,
  opacity: 0.35,
} as const;

/**
 * How the shadows of a raised card change, for each unit that it rises: the ambient shadow spreads
 * and drops more and gets fainter, and the felt lies further under the card, so that the lamp's
 * shadow moves out from under it.
 */
export const RAISED_SHADOW = {
  spread: 0.8,
  drop: 0.5,
  fade: 2.5,
  floor: 1,
} as const;

/** How soft the edge of the lamp's shadow is, as a fraction of the card's width. */
export const LAMP_SHADOW_BLUR_PER_WIDTH = 0.0125;

/** How dark the lamp's shadow is on the felt. */
export const LAMP_SHADOW_OPACITY = 0.45;

/**
 * The color of the shadows on the felt. A shadow on green cloth is darker, richer green, not gray,
 * so the shadows are a deep green instead of black.
 */
export const SHADOW_COLOR = "#03200f";

/**
 * The bevel of a face's edge: the width of the line, in the card's units, and how light its top and
 * left sides are where they catch the lamp, and how dark its bottom and right sides are.
 */
const FACE_BEVEL = {
  width: 3,
  light: 0.6,
  dark: 0.25,
} as const;

/** The thickness of a card, as a fraction of its width. */
export const THICKNESS_PER_WIDTH = 0.02;

/**
 * How far below its face the edge of a card shows, as a fraction of the card's width. The screen
 * looks at the cards almost straight down, so a real edge would barely show. The card is drawn as
 * if seen from a little in front: its back lies lower than its face, and its bottom edge shows as a
 * strip under its face. The face stays in place, so its borders stay on it.
 */
export const CARD_3D_EDGE_PER_WIDTH = 0.01;

export const EDGE_COLOR = "#e4dcc8";

/**
 * How many pixels of a face's picture there are for each pixel of the card on the screen. A little
 * more than one keeps the art sharp when the card leans.
 */
const TEXTURE_PIXELS_PER_SCREEN_PIXEL = 1.25;

/** The fewest and the most pixels of a face's picture for each unit of the card's art. */
const FACE_RESOLUTION = {
  MIN: 0.5,
  MAX: 3,
} as const;

/**
 * How many steps of resolution there are per unit, so that cards of about the same size share one
 * picture.
 */
const FACE_RESOLUTION_STEPS_PER_UNIT = 4;

/** The back has no fine art, so one picture serves every size. */
const BACK_RESOLUTION = 1.5;

/** The most pictures of faces to keep. */
const MAX_FACES = 300;

/** The most cards that a pile shows under its top card. */
export const MAX_PILE_LAYERS = 6;

/**
 * How far down each card of a pile lies from the card on it, as a fraction of the card's width. The
 * cards line up at their sides, so a pile shows only as a thin, stepped edge below its top card.
 */
export const PILE_STEP_PER_WIDTH = 0.012;

/**
 * The color of the card stock of the cards under the top card of a pile, which lie in its shade.
 */
export const PILE_COLOR = "#c9c0aa";

/**
 * How much darker every other card of a pile is, so that the edges of the cards show one by one.
 */
export const PILE_SHADE_STEP = 0.12;

/** The direction from which the lamp shines, toward the screen from its top left. */
export const LAMP_DIRECTION = normalize(-0.35, 0.5, 1);

/** How bright the light of the room is, in linear light. */
export const ROOM_LIGHT = 0.66;

/** How bright the lamp is, in linear light, and its warm color, in sRGB. */
export const LAMP_LIGHT = 0.4;
export const LAMP_COLOR = [1, 0xf8 / 255, 0xee / 255] as const;

function normalize(
  x: number,
  y: number,
  z: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  const length = Math.hypot(x, y, z);
  return {
    x: x / length,
    y: y / length,
    z: z / length,
  };
}

// --------
// The art
// --------

let colorElement: HTMLSpanElement | undefined;
const resolvedColors = new Map<string, string>();

/**
 * Turns a CSS color, such as a `color-mix()` or a `var()`, into the color that the page uses, so
 * that a canvas can paint it.
 */
export function resolveColor(css: string): string {
  let color = resolvedColors.get(css);
  if (color === undefined) {
    colorElement ??= document.createElement("span");
    colorElement.style.color = css;
    document.body.append(colorElement);
    ({ color } = getComputedStyle(colorElement));
    colorElement.remove();
    // A mixed color comes back in the "color(srgb r g b)" form.
    const match = /^color\(srgb (?<r>[\d.]+) (?<g>[\d.]+) (?<b>[\d.]+)/u.exec(
      color,
    );
    if (match?.groups !== undefined) {
      const channels = [match.groups["r"], match.groups["g"], match.groups["b"]]
        .map((value) => Math.round(Number(value) * 255))
        .join(", ");
      color = `rgb(${channels})`;
    }
    resolvedColors.set(css, color);
  }
  return color;
}

/**
 * A canvas for the picture of a card, in the card's own units. It clips everything drawn on it to
 * the card's rounded outline. The CSS `border-radius` of the canvas that shows the picture is not
 * enough, because Chrome does not clip the canvas of a card that lies flat, such as on a play
 * stack.
 */
function makeArtCanvas(resolution: number): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(CARD_W * resolution);
  canvas.height = Math.round(CARD_H * resolution);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  canvas.addEventListener("contextlost", forgetPictures);
  context.scale(resolution, resolution);
  context.beginPath();
  context.roundRect(0, 0, CARD_W, CARD_H, getCardCornerRadius(CARD_W));
  context.clip();
  return {
    canvas,
    context,
  };
}

/**
 * Adds a faint grain, so that a face looks like paper. Returns false when the canvas has no pixels,
 * as when Safari has no memory left for them. Safari then throws an `InvalidStateError`, and every
 * other drawing on the canvas does nothing.
 */
function addGrain(context: CanvasRenderingContext2D, amount: number): boolean {
  const { canvas } = context;
  let image: ImageData;
  try {
    image = context.getImageData(0, 0, canvas.width, canvas.height);
  } catch (error) {
    if (error instanceof DOMException && error.name === "InvalidStateError") {
      return false;
    }
    throw error;
  }
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const noise = (Math.random() - 0.5) * amount;
    data[i] = (data[i] ?? 0) + noise;
    data[i + 1] = (data[i + 1] ?? 0) + noise;
    data[i + 2] = (data[i + 2] ?? 0) + noise;
  }
  context.putImageData(image, 0, 0);
  return true;
}

/** Draws the suit-colored border around a face, in the card's own units. */
function addFaceBorder(
  context: CanvasRenderingContext2D,
  colors: readonly string[],
) {
  const stroke = getCanvasFill(colors, () =>
    context.createLinearGradient(0, 0, CARD_W, CARD_H),
  );
  if (stroke === undefined) {
    return;
  }
  // The pips draw their outlines with the stroke that the canvas has, which must stay black.
  context.save();
  context.strokeStyle = stroke;
  strokeInsetOutline(context, FACE_BORDER_WIDTH);
  context.restore();
}

/**
 * Draws the rounded edge of a face, in the card's own units: its top and left sides catch the lamp,
 * and its bottom and right sides are in shade.
 */
function addFaceBevel(context: CanvasRenderingContext2D) {
  context.save();
  const gradient = context.createLinearGradient(0, 0, CARD_W, CARD_H);
  gradient.addColorStop(0, `rgb(255 255 255 / ${FACE_BEVEL.light})`);
  gradient.addColorStop(0.5, "rgb(255 255 255 / 0)");
  gradient.addColorStop(0.5, "rgb(0 0 0 / 0)");
  gradient.addColorStop(1, `rgb(0 0 0 / ${FACE_BEVEL.dark})`);
  context.strokeStyle = gradient;
  strokeInsetOutline(context, FACE_BEVEL.width);
  context.restore();
}

/** Strokes the outline of a face, inside its edge, with a line of a width. */
function strokeInsetOutline(context: CanvasRenderingContext2D, width: number) {
  // The stroke is centered on its path, so the path is half of its width in from the edge.
  const inset = width / 2;
  context.lineWidth = width;
  context.beginPath();
  context.roundRect(
    inset,
    inset,
    CARD_W - 2 * inset,
    CARD_H - 2 * inset,
    getCardCornerRadius(CARD_W) - inset,
  );
  context.stroke();
}

/**
 * The fill of a list of colors: one color, or a gradient of several colors, evenly spaced along the
 * gradient that `makeGradient` makes. It is `undefined` when there are no colors.
 */
function getCanvasFill(
  colors: readonly string[],
  makeGradient: () => CanvasGradient,
): string | CanvasGradient | undefined {
  if (colors.length < 2) {
    return colors[0];
  }
  const gradient = makeGradient();
  addEvenColorStops(gradient, colors);
  return gradient;
}

const faces = new Map<string, HTMLCanvasElement>();

/**
 * The picture of a card's face or back, for a card `width` CSS pixels wide on a screen with
 * `pixelRatio` device pixels per CSS pixel. Cards of the same size share pictures.
 */
export function getArtCanvas(
  art: Card3dArt,
  width: number,
  pixelRatio: number,
): HTMLCanvasElement {
  if (art.back) {
    return getBackCanvas();
  }
  const resolution = clamp(
    Math.ceil(
      ((width * pixelRatio * TEXTURE_PIXELS_PER_SCREEN_PIXEL) / CARD_W)
        * FACE_RESOLUTION_STEPS_PER_UNIT,
    ) / FACE_RESOLUTION_STEPS_PER_UNIT,
    FACE_RESOLUTION.MIN,
    FACE_RESOLUTION.MAX,
  );
  const key = `${art.key}@${resolution}`;
  const cached = faces.get(key);
  if (cached !== undefined) {
    // The newest pictures are last, so that the oldest go first.
    faces.delete(key);
    faces.set(key, cached);
    return cached;
  }
  const { canvas, hasPixels } = drawFace(art, resolution);
  if (!hasPixels) {
    // An empty picture is not kept, so that the next card that needs it tries again.
    return canvas;
  }
  faces.set(key, canvas);
  if (faces.size > MAX_FACES) {
    const oldestKey = faces.keys().next().value;
    if (oldestKey !== undefined) {
      faces.delete(oldestKey);
    }
  }
  return canvas;
}

function drawFace(
  art: Card3dArt,
  resolution: number,
): {
  canvas: HTMLCanvasElement;
  hasPixels: boolean;
} {
  const { canvas, context } = makeArtCanvas(resolution);

  // The face's color. Several colors run from the top-left corner to the bottom-right one.
  context.fillStyle =
    getCanvasFill(art.background, () =>
      context.createLinearGradient(0, 0, CARD_W, CARD_H),
    ) ?? "white";
  context.fillRect(0, 0, CARD_W, CARD_H);
  addFaceBorder(context, art.border);
  addFaceBevel(context);
  context.setTransform(1, 0, 0, 1, 0, 0);
  if (!addGrain(context, 9)) {
    return {
      canvas,
      hasPixels: false,
    };
  }
  context.scale(resolution, resolution);

  // The pips. `drawPip` draws a pip in a box of `PIP_BOX` units.
  const { suit } = art;
  if (suit !== undefined) {
    for (const pip of art.pips) {
      context.save();
      context.translate(pip.x, pip.y);
      const scale = pip.size / PIP_BOX;
      context.scale(scale, scale);
      context.shadowBlur = (CARD_FACE_SHADOW_BLUR / 2) * resolution;
      drawPip(context, suit, art.variant, { shadow: true });
      context.restore();
    }
  }

  // The label, in the top-left corner, and turned over in the bottom-right one.
  const { label } = art;
  if (label !== undefined) {
    for (const part of label.parts) {
      const path = new Path2D(part.path);
      context.save();
      if (part.turnedOver) {
        context.translate(CARD_W, CARD_H);
        context.rotate(Math.PI);
      }
      context.translate(part.x, part.y);
      context.scale(part.scale, part.scale);
      context.lineJoin = "round";
      context.lineWidth = label.outlineWidth;
      context.strokeStyle = label.outlineColor;
      context.shadowColor = "rgba(0, 0, 0, 0.9)";
      context.shadowBlur = (CARD_FACE_SHADOW_BLUR / 2) * resolution;
      context.stroke(path);
      context.shadowColor = "transparent";
      context.fillStyle =
        getCanvasFill(label.ink, () =>
          context.createLinearGradient(0, part.inkTop, 0, part.inkBottom),
        ) ?? label.outlineColor;
      context.fill(path);
      context.restore();
    }
  }

  return {
    canvas,
    hasPixels: true,
  };
}

/** The width of the box in which `drawPip` draws a pip, in the pip's own units. */
const PIP_BOX = 220;

let backCanvas: HTMLCanvasElement | undefined;

/** The back of a hand card: dark ink, a faint diagonal lattice, and a firework. */
function getBackCanvas(): HTMLCanvasElement {
  if (backCanvas !== undefined) {
    return backCanvas;
  }
  const { canvas, context } = makeArtCanvas(BACK_RESOLUTION);
  context.fillStyle = getComputedStyle(document.documentElement)
    .getPropertyValue("--card-ink")
    .trim();
  if (context.fillStyle === "#000000") {
    context.fillStyle = "#1b242b";
  }
  context.fillRect(0, 0, CARD_W, CARD_H);

  // The lattice of the flat back has lines 7 CSS pixels apart on a card about 100 pixels wide.
  const gap = CARD_W / 14;
  context.strokeStyle = "rgb(255 255 255 / 7%)";
  context.lineWidth = gap / 7;
  const lattice = new Path2D();
  for (let i = -CARD_H; i < CARD_W + CARD_H; i += gap) {
    lattice.moveTo(i, 0);
    lattice.lineTo(i + CARD_H, CARD_H);
    lattice.moveTo(i, CARD_H);
    lattice.lineTo(i + CARD_H, 0);
  }
  context.stroke(lattice);
  backCanvas = canvas;

  const firework = /url\("(?<image>[^"]+)"\)/u.exec(
    HAND_CARD_BACK_STYLE.backgroundImage,
  )?.groups?.["image"];
  if (firework !== undefined) {
    const image = new Image();
    image.addEventListener("load", () => {
      const width = CARD_W * 0.74;
      const height = (width * image.height) / Math.max(image.width, 1);
      context.drawImage(
        image,
        (CARD_W - width) / 2,
        (CARD_H - height) / 2,
        width,
        height,
      );
      for (const listener of backListeners) {
        listener();
      }
    });
    image.src = firework;
  }
  return canvas;
}

const backListeners = new Set<() => void>();

/**
 * Drops every picture, so that the next card that needs one draws it again. The browser clears all
 * canvases when the graphics card resets, even those that are not on the page.
 */
function forgetPictures() {
  faces.clear();
  backCanvas = undefined;
}

/** Calls `listener` when the art of the back has loaded, so that cards can draw it again. */
export function onBackLoaded(listener: () => void): () => void {
  backListeners.add(listener);
  return () => {
    backListeners.delete(listener);
  };
}
