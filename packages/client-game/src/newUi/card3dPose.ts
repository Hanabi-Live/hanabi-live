// The pose and the light of the New UI cards that "Card3d.tsx" draws in 3D: the CSS transforms of
// their layers, and the colors that the lamp of "card3d.ts" gives them.

import { CARD_HEIGHT_PER_WIDTH } from "@hanabi-live/client-core/cardArt/constants.ts";
import { clamp } from "complete-common";
import { degreesToRadians } from "../motion.ts";
import type { Card3dArt, Card3dPose } from "./card3d.ts";
import {
  AMBIENT_SHADOW,
  CARD_3D_EDGE_PER_WIDTH,
  CARD_PERSPECTIVE_PIXELS,
  EDGE_COLOR,
  FLOOR_GAP_PER_WIDTH,
  LAMP_COLOR,
  LAMP_DIRECTION,
  LAMP_LIGHT,
  LAMP_SHADOW_BLUR_PER_WIDTH,
  MAX_PILE_LAYERS,
  PILE_COLOR,
  PILE_SHADE_STEP,
  PILE_STEP_PER_WIDTH,
  RAISED_SHADOW,
  ROOM_LIGHT,
  THICKNESS_PER_WIDTH,
  getArtCanvas,
  getLeanTransform,
  resolveColor,
} from "./card3d.ts";

/**
 * The power that turns linear light into sRGB, near enough to light a face (see `getFaceLight`).
 */
const SRGB_GAMMA = 2.2;

type Vector = readonly [number, number, number];
type Rgb = readonly [number, number, number];

export const PILE_LAYERS: readonly number[] = Array.from(
  { length: MAX_PILE_LAYERS },
  (_, i) => i,
);

function srgbToLinear(channel: number): number {
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel: number): number {
  const clamped = clamp(channel, 0, 1);
  return clamped <= 0.0031308
    ? clamped * 12.92
    : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

const LAMP_LINEAR: readonly number[] = LAMP_COLOR.map((channel) =>
  srgbToLinear(channel),
);

/** A CSS color as sRGB channels from 0 to 1. */
function toRgb(css: string): Rgb {
  // `resolveColor` gives a color in the "rgb(r, g, b)" form.
  const color = resolveColor(css);
  const [r = 255, g = 255, b = 255] = color
    .slice(color.indexOf("(") + 1, color.indexOf(")"))
    .split(",")
    .map(Number);
  return [r / 255, g / 255, b / 255];
}

/**
 * Turns a vector on the card as the card's pose turns it. The axes are those of the room: x to the
 * right, y up, and z toward the viewer. CSS turns the card with `rotateX` and then `rotateY`, so
 * the vector turns around y first.
 */
function turn(pose: Card3dPose, [x, y, z]: Vector): Vector {
  const a = degreesToRadians(-pose.rotateX);
  const b = degreesToRadians(pose.rotateY);
  const turnedX = Math.cos(b) * x + Math.sin(b) * z;
  const turnedZ = -Math.sin(b) * x + Math.cos(b) * z;
  return [
    turnedX,
    Math.cos(a) * y - Math.sin(a) * turnedZ,
    Math.sin(a) * y + Math.cos(a) * turnedZ,
  ];
}

/** The light on a side of the card that faces `normal`, per channel, in linear light. */
function getLight(normal: Vector): Rgb {
  const facing = Math.max(
    0,
    normal[0] * LAMP_DIRECTION.x
      + normal[1] * LAMP_DIRECTION.y
      + normal[2] * LAMP_DIRECTION.z,
  );
  const lamp = facing * LAMP_LIGHT;
  return [
    ROOM_LIGHT + lamp * LAMP_LINEAR[0]!,
    ROOM_LIGHT + lamp * LAMP_LINEAR[1]!,
    ROOM_LIGHT + lamp * LAMP_LINEAR[2]!,
  ];
}

/** A color under a light, as CSS. `shade` darkens it, in linear light. */
function getLitColor(color: Rgb, light: Rgb, shade = 1): string {
  const channels = color.map((channel, i) =>
    Math.round(linearToSrgb(srgbToLinear(channel) * shade * light[i]!) * 255),
  );
  return `rgb(${channels.join(" ")})`;
}

/**
 * Where a point of the card, in the room's axes from the card's center, casts its shadow along the
 * lamp's light onto the felt, which lies at depth `floor`.
 */
function castOnFelt(
  pose: Card3dPose,
  floor: number,
  x: number,
  y: number,
): readonly [number, number] {
  const lift = turn(pose, [0, 0, pose.lift]);
  const point = turn(pose, [x, y, 0]);
  const along = (point[2] + lift[2] - floor) / LAMP_DIRECTION.z;
  return [
    point[0] + lift[0] - LAMP_DIRECTION.x * along,
    point[1] + lift[1] - LAMP_DIRECTION.y * along,
  ];
}

/**
 * How far a point of the card, in CSS axes from the card's center, is above the felt, which lies at
 * depth `floor`.
 */
function getHeightOverFelt(
  pose: Card3dPose,
  floor: number,
  x: number,
  y: number,
): number {
  return turn(pose, [x, -y, pose.lift])[2] - floor;
}

/** The elements of a card, which `Card3d` poses in each frame. */
export interface Card3dParts {
  ambient: HTMLDivElement | null;
  lampWrapper: HTMLDivElement | null;
  lamp: HTMLDivElement | null;
  pileSides: Array<HTMLDivElement | null>;
  pileTops: Array<HTMLDivElement | null>;
  edge: HTMLDivElement | null;
  face: HTMLCanvasElement | null;

  /** The light that the face's canvas shows, or undefined when it must paint again. */
  faceLight: string | undefined;
}

/**
 * Poses the elements of a card in 3D with CSS transforms, under the lamp of "card3d.ts". `rise` is
 * how far the card rises over the felt, in CSS pixels.
 */
export function poseCard(
  parts: Card3dParts,
  art: Card3dArt,
  width: number,
  pile: number,
  pose: Card3dPose,
  rise: number,
  pixelRatio: number,
): void {
  const height = width * CARD_HEIGHT_PER_WIDTH;
  const thickness = Math.max(width * THICKNESS_PER_WIDTH, 1);
  const edgeDrop = width * CARD_3D_EDGE_PER_WIDTH;
  const layers = Math.min(pile, MAX_PILE_LAYERS);
  const lean = getLeanTransform(pose);

  // The face looks out of the card. The bottom edge looks down, and a little out, because the back
  // lies lower than the face (see `CARD_3D_EDGE_PER_WIDTH`).
  const faceLight = getLight(turn(pose, [0, 0, 1]));
  const sideLength = Math.hypot(thickness, edgeDrop);
  const edgeLight = getLight(
    turn(pose, [0, -thickness / sideLength, edgeDrop / sideLength]),
  );

  // The felt lies under the card and the cards under it, in the room's axes.
  const floor =
    -thickness / 2
    - layers * thickness
    - width * FLOOR_GAP_PER_WIDTH
    - rise * RAISED_SHADOW.floor;
  const flat = `perspective(${CARD_PERSPECTIVE_PIXELS}px) translateZ(${floor}px)`;

  // The soft shadow of the room's light, which spreads and fades as the card rises.
  const riseFraction = rise / width;
  if (parts.ambient !== null) {
    const spread =
      width * (AMBIENT_SHADOW.spread + riseFraction * RAISED_SHADOW.spread);
    const drop = width * AMBIENT_SHADOW.drop + rise * RAISED_SHADOW.drop;
    parts.ambient.style.transform = `${flat} translateY(${drop}px)`;
    parts.ambient.style.filter = `blur(${spread / 2}px)`;
    parts.ambient.style.opacity = String(
      AMBIENT_SHADOW.opacity / (1 + riseFraction * RAISED_SHADOW.fade),
    );
  }

  // The lamp's shadow is the card, cast along the lamp's light onto the felt. That is an affine map
  // from the card's plane to the felt's.
  if (parts.lamp !== null && parts.lampWrapper !== null) {
    const [originX, originY] = castOnFelt(pose, floor, 0, 0);
    const [rightX, rightY] = castOnFelt(pose, floor, 1, 0);
    const [upX, upY] = castOnFelt(pose, floor, 0, 1);
    // CSS's y axis points down.
    parts.lamp.style.transform = `${flat} matrix(${rightX - originX}, ${originY - rightY}, ${originX - upX}, ${upY - originY}, ${originX}, ${-originY})`;
    parts.lampWrapper.style.filter = `blur(${width * LAMP_SHADOW_BLUR_PER_WIDTH}px)`;

    // Only the part of the card above the felt casts a shadow. The top of a card that leans back
    // dips under the felt.
    const corners = [
      [-width / 2, -height / 2],
      [width / 2, -height / 2],
      [width / 2, height / 2],
      [-width / 2, height / 2],
    ] as const;
    const outline: Array<readonly [number, number]> = [];
    for (const [i, from] of corners.entries()) {
      const to = corners[(i + 1) % corners.length]!;
      const fromAbove = getHeightOverFelt(pose, floor, ...from);
      const toAbove = getHeightOverFelt(pose, floor, ...to);
      if (fromAbove >= 0) {
        outline.push(from);
      }
      if (fromAbove >= 0 === toAbove >= 0) {
        continue;
      }
      const part = fromAbove / (fromAbove - toAbove);
      outline.push([
        from[0] + (to[0] - from[0]) * part,
        from[1] + (to[1] - from[1]) * part,
      ]);
    }
    parts.lamp.style.clipPath =
      outline.length < 3
        ? "inset(50%)"
        : `polygon(${outline.map(([x, y]) => `${x + width / 2}px ${y + height / 2}px`).join(", ")})`;
  }

  // The cards under the card, each lower and deeper than the card on it. Every other card is
  // darker, so that their edges show one by one.
  const pileColor = toRgb(PILE_COLOR);
  for (const i of PILE_LAYERS) {
    const top = parts.pileTops[i];
    const side = parts.pileSides[i];
    if (
      top === null
      || top === undefined
      || side === null
      || side === undefined
    ) {
      continue;
    }
    const shown = i < layers;
    top.style.display = shown ? "" : "none";
    side.style.display = shown ? "" : "none";
    if (!shown) {
      continue;
    }
    const shade =
      1 - (i % 2 === 0 ? 0 : PILE_SHADE_STEP) - (i * PILE_SHADE_STEP) / 2;
    const down = (i + 1) * width * PILE_STEP_PER_WIDTH;
    const depth = -(i + 1) * thickness;
    top.style.transform = `${lean} translate3d(0, ${down}px, ${depth + thickness / 2}px)`;
    top.style.background = getLitColor(pileColor, faceLight, shade);
    side.style.transform = `${lean} translate3d(0, ${down + edgeDrop}px, ${depth - thickness / 2}px)`;
    side.style.background = getLitColor(pileColor, edgeLight, shade);
  }

  // The card's own edge, and its face.
  if (parts.edge !== null) {
    parts.edge.style.transform = `${lean} translate3d(0, ${edgeDrop}px, ${-thickness / 2}px)`;
    parts.edge.style.background = getLitColor(
      toRgb(art.back ? EDGE_COLOR : (art.edge ?? EDGE_COLOR)),
      edgeLight,
    );
  }
  if (parts.face === null) {
    return;
  }
  parts.face.style.transform = `${lean} translateZ(${thickness / 2}px)`;
  const light = getFaceLight(faceLight);
  if (light === parts.faceLight) {
    return;
  }

  parts.faceLight = light;
  paintFace(parts.face, art, width, pixelRatio, light);
}

/**
 * The color that multiplies the face's art to light it, as CSS. The lamp lights the face in linear
 * light, as light adds up, but a canvas multiplies colors in sRGB. An sRGB value is close to its
 * linear light to the power of 1 / 2.2. Thus, a factor in linear light is that factor to the same
 * power in sRGB. A canvas cannot multiply by more than 1, so the brightest light, at most a few
 * percent over 1, stays at 1.
 */
function getFaceLight(light: Rgb): string {
  const channels = light.map((channel) =>
    Math.round(Math.min(channel ** (1 / SRGB_GAMMA), 1) * 255),
  );
  return `rgb(${channels.join(" ")})`;
}

/**
 * Paints the art of a card into its face's canvas, under `light`, with `pixelRatio` canvas pixels
 * for each CSS pixel of the card. A canvas has no filter that works in every browser: Safari 17
 * drew the SVG filter that lit the face before with a gray band over it.
 */
function paintFace(
  canvas: HTMLCanvasElement,
  art: Card3dArt,
  width: number,
  pixelRatio: number,
  light: string,
) {
  const context = canvas.getContext("2d");
  if (context === null) {
    return;
  }
  const picture = getArtCanvas(art, width, pixelRatio);
  const canvasWidth = Math.round(width * pixelRatio);
  const canvasHeight = Math.round(width * CARD_HEIGHT_PER_WIDTH * pixelRatio);
  // A new size clears the canvas and makes it again, so set it only when it changes.
  if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
  }
  context.globalCompositeOperation = "copy";
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvasWidth, canvasHeight);
  context.globalCompositeOperation = "multiply";
  context.fillStyle = light;
  context.fillRect(0, 0, canvasWidth, canvasHeight);
  // The multiply also paints the clear corners, so cut the face's outline out again.
  context.globalCompositeOperation = "destination-in";
  context.drawImage(picture, 0, 0, canvasWidth, canvasHeight);
}
