// Draws New UI cards as real 3D objects with WebGL (three.js). Each card is card stock with a
// thickness, a printed face, and a printed back, under one lamp, and it casts a shadow on the felt.
// One WebGL context draws every card, one at a time, and copies each picture into the card's own
// canvas, so that the card stays in its place in the page, under its badges and borders.

import {
  CARD_CORNER_PER_WIDTH,
  CARD_FACE_SHADOW_BLUR,
  CARD_H,
  CARD_HEIGHT_PER_WIDTH,
  CARD_W,
  FACE_BORDER_WIDTH,
  FACE_LIGHT,
  FACE_LIGHT_REACH,
  FACE_SHADE_START,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { drawPip } from "@hanabi-live/client-core/cardArt/drawPip.ts";
import { HAND_CARD_BACK_STYLE } from "@hanabi-live/client-core/cardBack.ts";
import type { Suit, Variant } from "@hanabi-live/game";
import * as THREE from "three";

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

  readonly rank: Card3dRank | undefined;
}

interface Card3dRank {
  /** The SVG path of the rank's glyph. */
  readonly path: string;

  /** Where the path goes in the top-left corner. */
  readonly x: number;
  readonly y: number;

  /** Whether the rank shows again, turned over, in the bottom-right corner. */
  readonly turnedOver: boolean;

  /** The colors of the rank from its top to its bottom, and where those are. */
  readonly ink: readonly string[];
  readonly inkTop: number;
  readonly inkBottom: number;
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

/**
 * The room around a card in its canvas, for its shadow and its lean, as a fraction of its width.
 */
export const CARD_3D_MARGIN_PER_WIDTH = 0.3;

/** How far the felt is under a card that rests on it, as a fraction of the card's width. */
const FLOOR_GAP_PER_WIDTH = 0.03;

/**
 * The soft shadow that the light of the room casts under a card, as fractions of the card's width:
 * how far it spreads past the card's edges, and how far down it lies. `opacity` is its darkness
 * under the card.
 */
const AMBIENT_SHADOW = {
  spread: 0.1,
  drop: 0.04,
  opacity: 0.35,
} as const;

/**
 * How the shadows of a raised card change, for each unit that it rises: the ambient shadow spreads
 * and drops more and gets fainter, and the felt lies further under the card, so that the lamp's
 * shadow moves out from under it.
 */
const RAISED_SHADOW = {
  spread: 0.8,
  drop: 0.5,
  fade: 2.5,
  floor: 1,
} as const;

/** How soft the lamp's shadow is, in pixels of its shadow map. */
const LAMP_SHADOW_RADIUS = 4;

/** How dark the lamp's shadow is on the felt. */
const LAMP_SHADOW_OPACITY = 0.45;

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
const THICKNESS_PER_WIDTH = 0.02;

/**
 * How far below its face the edge of a card shows, as a fraction of the card's width. The screen
 * looks at the cards almost straight down, so a real edge would barely show. The card is drawn as
 * if seen from a little in front: its back lies lower than its face, and its bottom edge shows as a
 * strip under its face. The face stays in place, so its borders stay on it.
 */
export const CARD_3D_EDGE_PER_WIDTH = 0.01;

const EDGE_COLOR = "#e4dcc8";

/**
 * How many pixels WebGL draws for each pixel of a card's canvas, along each side. The canvas then
 * scales the picture down, which smooths the card's edges. A thin edge, such as the card stock
 * along a slanted side, would otherwise step from one row of pixels to the next.
 */
const RENDER_SCALE = 2;

/**
 * How many pixels of a face's texture there are for each pixel of the card on the screen. A little
 * more than one keeps the art sharp without blurring it through smaller copies of the texture.
 */
const TEXTURE_PIXELS_PER_SCREEN_PIXEL = 1.25;

/** The back has no fine art, so one texture serves every size. */
const BACK_RESOLUTION = 1.5;

/** The most face textures to keep. */
const MAX_TEXTURES = 300;

/** The most cards that a pile shows under its top card. */
const MAX_PILE_LAYERS = 6;

/**
 * How far down each card of a pile lies from the card on it, as a fraction of the card's width. The
 * cards line up at their sides, so a pile shows only as a thin, stepped edge below its top card.
 */
const PILE_STEP_PER_WIDTH = 0.012;

/**
 * The color of the card stock of the cards under the top card of a pile, which lie in its shade.
 */
const PILE_COLOR = "#c9c0aa";

/**
 * How much darker every other card of a pile is, so that the edges of the cards show one by one.
 */
const PILE_SHADE_STEP = 0.12;

interface Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly pivot: THREE.Group;
  readonly card: THREE.Group;
  readonly side: THREE.Mesh;
  readonly edge: THREE.MeshLambertMaterial;
  readonly front: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshPhongMaterial>;
  readonly back: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshPhongMaterial>;
  readonly floor: THREE.Mesh;
  readonly ambient: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly lamp: THREE.DirectionalLight;
  /** The cards under the top card of a pile. */
  readonly pile: readonly THREE.Mesh[];
}

let shared: Renderer | null | undefined;

/** The number of the newest picture of each card's canvas, so that an older one does not show. */
const drawnPictures = new WeakMap<HTMLCanvasElement, number>();
const textures = new Map<string, THREE.CanvasTexture>();

function getRenderer(): Renderer | null {
  if (shared !== undefined) {
    return shared;
  }
  try {
    shared = makeRenderer();
  } catch {
    shared = null;
  }
  return shared;
}

function makeRenderer(): Renderer {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x00_00_00, 0);
  renderer.shadowMap.enabled = true;
  // PCF shadows are as soft as VSM shadows here. VSM shadows blur their map in extra passes, which
  // made a page without a GPU, such as in CI, take seconds to draw its cards.
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 5000);

  // The card's shape is one unit wide. Each card scales it to its width, and its thickness.
  const shape = new THREE.Shape();
  const w = 0.5;
  const h = CARD_HEIGHT_PER_WIDTH / 2;
  const r = CARD_CORNER_PER_WIDTH;
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);

  const sideGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    curveSegments: 8,
  });
  sideGeometry.translate(0, 0, -0.5);
  // The face is at z = 0.5, and the back at z = -0.5 lies `CARD_3D_EDGE_PER_WIDTH` lower.
  sideGeometry.applyMatrix4(
    new THREE.Matrix4().makeShear(0, 0, 0, 0, 0, CARD_3D_EDGE_PER_WIDTH),
  );
  sideGeometry.translate(0, -CARD_3D_EDGE_PER_WIDTH / 2, 0);
  const faceGeometry = new THREE.ShapeGeometry(shape, 8);
  const uv = faceGeometry.getAttribute("uv");
  const position = faceGeometry.getAttribute("position");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, position.getX(i) + 0.5, position.getY(i) / (2 * h) + 0.5);
  }

  const card = new THREE.Group();
  // The extruded shape has caps too. They are hidden, so that they do not fight the printed faces.
  const edge = new THREE.MeshLambertMaterial({ color: EDGE_COLOR });
  const side = new THREE.Mesh(sideGeometry, [
    new THREE.MeshBasicMaterial({ visible: false }),
    edge,
  ]);
  side.castShadow = true;
  // The print has a faint sheen (Phong shading) where it catches the lamp. A strong sheen adds
  // white light, which makes a dark card, such as a card back, look gray.
  const front = new THREE.Mesh(
    faceGeometry,
    new THREE.MeshPhongMaterial({
      specular: 0x10_10_10,
      shininess: 40,
    }),
  );
  const back = new THREE.Mesh(
    faceGeometry,
    new THREE.MeshPhongMaterial({
      specular: 0x14_14_14,
      shininess: 40,
    }),
  );
  back.rotation.y = Math.PI;
  // The caps of the side are hidden, so the faces cast the card's shadow.
  front.castShadow = true;
  back.castShadow = true;
  card.add(side, front, back);

  const pivot = new THREE.Group();
  pivot.add(card);
  scene.add(pivot);

  // The cards under the top card of a pile show only their edges, so they are plain card stock.
  // Each card lies deeper in the shade of the cards on it, so that the cards show one by one.
  const pile = Array.from({ length: MAX_PILE_LAYERS }, (_, i) => {
    const color = new THREE.Color(PILE_COLOR).multiplyScalar(
      1 - (i % 2 === 0 ? 0 : PILE_SHADE_STEP) - (i * PILE_SHADE_STEP) / 2,
    );
    const layer = new THREE.Mesh(
      sideGeometry,
      new THREE.MeshLambertMaterial({ color }),
    );
    layer.castShadow = true;
    layer.receiveShadow = true;
    layer.visible = false;
    pivot.add(layer);
    return layer;
  });

  // The felt under the card shows only the card's shadow.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShadowMaterial({
      color: SHADOW_COLOR,
      opacity: LAMP_SHADOW_OPACITY,
    }),
  );
  floor.receiveShadow = true;
  scene.add(floor);

  // The ambient shadow lies on the felt, under the lamp's shadow. A card in a hand leans back, so
  // its top lies deeper than the felt. The shadow is thus drawn first, with the opaque objects and
  // without depth, and the card covers it. Custom blending blends it, though it is not
  // "transparent".
  const ambient = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: SHADOW_COLOR,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
    }),
  );
  ambient.renderOrder = -1;
  scene.add(ambient);

  // A lamp at the top left of the screen, and the light of the room. Together they light a card
  // that lies flat about as brightly as the flat cards. The lamp lights the top and left edges of a
  // card, leaves its other edges dark, and casts a short, soft shadow to its bottom right. Most of
  // the light comes from the room, so that a card that leans changes its brightness only a little.
  scene.add(new THREE.AmbientLight("#ffffff", 0.66 * Math.PI));
  const lamp = new THREE.DirectionalLight("#fff8ee", 0.4 * Math.PI);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(512, 512);
  lamp.shadow.radius = LAMP_SHADOW_RADIUS;
  lamp.shadow.bias = -0.0005;
  scene.add(lamp, lamp.target);

  return {
    renderer,
    scene,
    camera,
    pivot,
    card,
    side,
    edge,
    front,
    back,
    floor,
    ambient,
    lamp,
    pile,
  };
}

/** The direction from which the lamp shines, toward the screen from its top left. */
export const LAMP_DIRECTION = new THREE.Vector3(-0.35, 0.5, 1).normalize();

/**
 * Draws a card into `target`, a canvas that is larger than the card by `CARD_3D_MARGIN_PER_WIDTH`
 * on each side. `perspective` is the distance of the CSS perspective of the card's lean, in CSS
 * pixels. `pile` is the number of cards under the card, such as on a play stack. `raise` is how far
 * the card rises over the felt, in CSS pixels, such as a clued card in a hand. The card shows a
 * little later, and then `onDrawn` runs, unless the canvas got a newer picture first. Returns false
 * when the browser cannot draw it.
 */
export function drawCard3d(
  target: HTMLCanvasElement,
  art: Card3dArt,
  width: number,
  pose: Card3dPose,
  perspective: number,
  pile: number,
  raise: number,
  onDrawn: () => void,
): boolean {
  const shared3d = getRenderer();
  if (shared3d === null) {
    return false;
  }
  const {
    renderer,
    scene,
    camera,
    pivot,
    card,
    edge,
    front,
    back,
    floor,
    ambient,
    lamp,
    pile: pileLayers,
  } = shared3d;

  const margin = width * CARD_3D_MARGIN_PER_WIDTH;
  const height = width * CARD_HEIGHT_PER_WIDTH;
  const cssWidth = width + 2 * margin;
  const cssHeight = height + 2 * margin;
  const pixelRatio = Math.min(globalThis.devicePixelRatio, 2);
  const pixelWidth = Math.round(cssWidth * pixelRatio);
  const pixelHeight = Math.round(cssHeight * pixelRatio);
  if (target.width !== pixelWidth || target.height !== pixelHeight) {
    target.width = pixelWidth;
    target.height = pixelHeight;
  }
  const renderWidth = pixelWidth * RENDER_SCALE;
  const renderHeight = pixelHeight * RENDER_SCALE;
  // Cards of different sizes take turns, such as the cards of the hands and of the discard pile. A
  // new size of the renderer's buffer takes long, so the buffer only grows, and each card draws in
  // its bottom-left corner.
  const size = renderer.getSize(new THREE.Vector2());
  if (size.x < renderWidth || size.y < renderHeight) {
    size.set(Math.max(size.x, renderWidth), Math.max(size.y, renderHeight));
    renderer.setSize(size.x, size.y, false);
  }
  renderer.setViewport(0, 0, renderWidth, renderHeight);
  renderer.setScissor(0, 0, renderWidth, renderHeight);
  renderer.setScissorTest(true);

  // The camera sees the page as CSS does: one unit is one CSS pixel, and the eye is `perspective`
  // pixels in front of the card's middle.
  camera.fov = THREE.MathUtils.radToDeg(
    2 * Math.atan(cssHeight / 2 / perspective),
  );
  camera.aspect = cssWidth / cssHeight;
  camera.near = perspective / 10;
  camera.far = perspective * 3;
  camera.position.set(0, 0, perspective);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  // As in CSS, the card turns around X, then around Y, and moves toward the viewer. CSS's Y axis
  // points down, so the turn around X goes the other way.
  const thickness = Math.max(width * THICKNESS_PER_WIDTH, 1);
  pivot.rotation.set(
    THREE.MathUtils.degToRad(-pose.rotateX),
    THREE.MathUtils.degToRad(pose.rotateY),
    0,
    "XYZ",
  );
  card.position.set(0, 0, pose.lift);
  card.scale.set(width, width, thickness);
  front.position.z = 0.5 + 0.001;
  back.position.set(0, -CARD_3D_EDGE_PER_WIDTH, -0.5 - 0.001);
  const shownLayers = Math.min(pile, MAX_PILE_LAYERS);
  for (const [i, layer] of pileLayers.entries()) {
    layer.visible = i < shownLayers;
    layer.position.set(
      0,
      -(i + 1) * width * PILE_STEP_PER_WIDTH,
      pose.lift - (i + 1) * thickness,
    );
    layer.scale.set(width, width, thickness);
  }

  // The texture has about as many pixels as the card on the screen, in steps of a quarter, so that
  // cards of the same size share it.
  const resolution = Math.min(
    Math.max(
      Math.ceil(
        ((width * pixelRatio * TEXTURE_PIXELS_PER_SCREEN_PIXEL) / CARD_W) * 4,
      ) / 4,
      0.5,
    ),
    3,
  );
  const texture = art.back ? getBackTexture() : getFaceTexture(art, resolution);
  edge.color.set(art.back ? EDGE_COLOR : (art.edge ?? EDGE_COLOR));
  if (front.material.map !== texture) {
    front.material.map = texture;
    front.material.needsUpdate = true;
  }
  const backTexture = getBackTexture();
  if (back.material.map !== backTexture) {
    back.material.map = backTexture;
    back.material.needsUpdate = true;
  }

  floor.scale.set(cssWidth * 2, cssHeight * 2, 1);
  // A card on the felt rests a little above it, as the felt is soft, so that it has a soft shadow
  // like the flat cards.
  floor.position.z =
    -thickness / 2
    - shownLayers * thickness
    - width * FLOOR_GAP_PER_WIDTH
    - raise * RAISED_SHADOW.floor;

  // The canvas rises with the card, so the ambient shadow moves down by the rise, toward where the
  // card would rest, and spreads.
  const rise = raise / width;
  const spread = width * (AMBIENT_SHADOW.spread + rise * RAISED_SHADOW.spread);
  ambient.material.map = getAmbientShadowTexture(spread / width);
  ambient.material.opacity =
    AMBIENT_SHADOW.opacity / (1 + rise * RAISED_SHADOW.fade);
  ambient.material.needsUpdate = true;
  ambient.scale.set(width + 2 * spread, height + 2 * spread, 1);
  ambient.position.set(
    0,
    -width * AMBIENT_SHADOW.drop - raise * RAISED_SHADOW.drop,
    floor.position.z + 0.01,
  );
  lamp.position.copy(LAMP_DIRECTION).multiplyScalar(perspective);
  lamp.target.position.set(0, 0, 0);
  const shadowCamera = lamp.shadow.camera;
  shadowCamera.left = -cssWidth;
  shadowCamera.right = cssWidth;
  shadowCamera.top = cssHeight;
  shadowCamera.bottom = -cssHeight;
  shadowCamera.near = 1;
  shadowCamera.far = perspective * 2;
  shadowCamera.updateProjectionMatrix();

  renderer.render(scene, camera);
  // The picture goes to the card's canvas as a bitmap, which the browser copies on the GPU. A copy
  // through a 2D canvas would wait for the GPU and read the picture back, which takes several
  // milliseconds for each card. WebGL counts the corner from the bottom.
  const picture = (drawnPictures.get(target) ?? 0) + 1;
  drawnPictures.set(target, picture);
  createImageBitmap(
    renderer.domElement,
    0,
    size.y - renderHeight,
    renderWidth,
    renderHeight,
  )
    .then((bitmap) => {
      showPicture(target, picture, bitmap, onDrawn);
    })
    .catch(ignoreLostPicture);
  return true;
}

/** Shows a picture of `drawCard3d` in the card's canvas, unless the canvas has a newer one. */
function showPicture(
  target: HTMLCanvasElement,
  picture: number,
  bitmap: ImageBitmap,
  onDrawn: () => void,
) {
  const context = target.getContext("bitmaprenderer");
  if (context === null || drawnPictures.get(target) !== picture) {
    bitmap.close();
    return;
  }
  context.transferFromImageBitmap(bitmap);
  onDrawn();
}

/** A picture can fail to copy, such as when the browser loses the GPU. The next draw shows it. */
function ignoreLostPicture(error: unknown) {
  console.warn("Failed to show a 3D card:", error);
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

function makeTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

function makeArtCanvas(resolution: number): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(CARD_W * resolution);
  canvas.height = Math.round(CARD_H * resolution);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.scale(resolution, resolution);
  return {
    canvas,
    context,
  };
}

/** A faint grain, so that a face looks like paper. */
function addGrain(context: CanvasRenderingContext2D, amount: number) {
  const { canvas } = context;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const noise = (Math.random() - 0.5) * amount;
    data[i] = (data[i] ?? 0) + noise;
    data[i + 1] = (data[i + 1] ?? 0) + noise;
    data[i + 2] = (data[i + 2] ?? 0) + noise;
  }
  context.putImageData(image, 0, 0);
}

/** Draws the suit-colored border around a face, in the card's own units. */
function addFaceBorder(
  context: CanvasRenderingContext2D,
  colors: readonly string[],
) {
  const [firstColor] = colors;
  if (firstColor === undefined) {
    return;
  }
  // The pips draw their outlines with the stroke that the canvas has, which must stay black.
  context.save();
  if (colors.length > 1) {
    const gradient = context.createLinearGradient(0, 0, CARD_W, CARD_H);
    for (const [i, color] of colors.entries()) {
      gradient.addColorStop(i / (colors.length - 1), color);
    }
    context.strokeStyle = gradient;
  } else {
    context.strokeStyle = firstColor;
  }
  // The stroke is centered on its path, so the path is half of its width in from the edge.
  const inset = FACE_BORDER_WIDTH / 2;
  context.lineWidth = FACE_BORDER_WIDTH;
  context.beginPath();
  context.roundRect(
    inset,
    inset,
    CARD_W - 2 * inset,
    CARD_H - 2 * inset,
    CARD_W * CARD_CORNER_PER_WIDTH - inset,
  );
  context.stroke();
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
  // The stroke is centered on its path, so the path is half of its width in from the edge.
  const inset = FACE_BEVEL.width / 2;
  context.lineWidth = FACE_BEVEL.width;
  context.beginPath();
  context.roundRect(
    inset,
    inset,
    CARD_W - 2 * inset,
    CARD_H - 2 * inset,
    CARD_W * CARD_CORNER_PER_WIDTH - inset,
  );
  context.stroke();
  context.restore();
}

/**
 * Lights a face, in the card's own units, as the lamp at the top left of the screen would: a light
 * top-left corner and a darker bottom-right one.
 */
function addFaceLight(context: CanvasRenderingContext2D) {
  const diagonal = Math.hypot(CARD_W, CARD_H);
  const highlight = context.createRadialGradient(
    0,
    0,
    0,
    0,
    0,
    diagonal * FACE_LIGHT_REACH,
  );
  highlight.addColorStop(0, `rgb(255 255 255 / ${FACE_LIGHT.highlight})`);
  highlight.addColorStop(1, "rgb(255 255 255 / 0)");
  context.fillStyle = highlight;
  context.fillRect(0, 0, CARD_W, CARD_H);

  const shade = context.createLinearGradient(0, 0, CARD_W, CARD_H);
  shade.addColorStop(FACE_SHADE_START, "rgb(0 0 0 / 0)");
  shade.addColorStop(1, `rgb(0 0 0 / ${FACE_LIGHT.shade})`);
  context.fillStyle = shade;
  context.fillRect(0, 0, CARD_W, CARD_H);
}

const ambientShadowTextures = new Map<string, THREE.CanvasTexture>();

/**
 * The picture of an ambient shadow: a card's outline, blurred over `spread` card widths, on a
 * canvas that is larger than the card by `spread` on each side.
 */
function getAmbientShadowTexture(spread: number): THREE.CanvasTexture {
  const key = spread.toFixed(2);
  let texture = ambientShadowTextures.get(key);
  if (texture === undefined) {
    const pixelsPerWidth = 64;
    const margin = spread * pixelsPerWidth;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(pixelsPerWidth + 2 * margin);
    canvas.height = Math.ceil(
      pixelsPerWidth * CARD_HEIGHT_PER_WIDTH + 2 * margin,
    );
    const context = canvas.getContext("2d");
    if (context !== null) {
      context.filter = `blur(${margin / 2}px)`;
      context.fillStyle = "white";
      context.beginPath();
      context.roundRect(
        margin,
        margin,
        pixelsPerWidth,
        pixelsPerWidth * CARD_HEIGHT_PER_WIDTH,
        pixelsPerWidth * CARD_CORNER_PER_WIDTH,
      );
      context.fill();
    }
    texture = new THREE.CanvasTexture(canvas);
    ambientShadowTextures.set(key, texture);
  }
  return texture;
}

function getFaceTexture(
  art: Card3dArt,
  resolution: number,
): THREE.CanvasTexture {
  const key = `${art.key}@${resolution}`;
  let texture = textures.get(key);
  if (texture !== undefined) {
    // The newest textures are last, so that the oldest go first.
    textures.delete(key);
    textures.set(key, texture);
    return texture;
  }
  texture = makeTexture(drawFace(art, resolution));
  textures.set(key, texture);
  if (textures.size > MAX_TEXTURES) {
    const [oldestKey, oldest] = textures.entries().next().value ?? [];
    if (oldestKey !== undefined && oldest !== undefined) {
      oldest.dispose();
      textures.delete(oldestKey);
    }
  }
  return texture;
}

function drawFace(art: Card3dArt, resolution: number): HTMLCanvasElement {
  const { canvas, context } = makeArtCanvas(resolution);

  // The face's color. Several colors run from the top-left corner to the bottom-right one.
  const [firstColor = "white"] = art.background;
  if (art.background.length > 1) {
    const gradient = context.createLinearGradient(0, 0, CARD_W, CARD_H);
    for (const [i, color] of art.background.entries()) {
      gradient.addColorStop(i / (art.background.length - 1), color);
    }
    context.fillStyle = gradient;
  } else {
    context.fillStyle = firstColor;
  }
  context.fillRect(0, 0, CARD_W, CARD_H);
  addFaceBorder(context, art.border);
  addFaceLight(context);
  addFaceBevel(context);
  context.setTransform(1, 0, 0, 1, 0, 0);
  addGrain(context, 9);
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
      drawPip(context, suit, art.variant, true);
      context.restore();
    }
  }

  // The rank, in the top-left corner, and turned over in the bottom-right one.
  const { rank } = art;
  if (rank !== undefined) {
    const path = new Path2D(rank.path);
    for (const turned of rank.turnedOver ? [false, true] : [false]) {
      context.save();
      if (turned) {
        context.translate(CARD_W, CARD_H);
        context.rotate(Math.PI);
      }
      context.translate(rank.x, rank.y);
      context.lineJoin = "round";
      context.lineWidth = rank.outlineWidth;
      context.strokeStyle = rank.outlineColor;
      context.shadowColor = "rgba(0, 0, 0, 0.9)";
      context.shadowBlur = (CARD_FACE_SHADOW_BLUR / 2) * resolution;
      context.stroke(path);
      context.shadowColor = "transparent";
      if (rank.ink.length > 1) {
        const gradient = context.createLinearGradient(
          0,
          rank.inkTop,
          0,
          rank.inkBottom,
        );
        for (const [i, color] of rank.ink.entries()) {
          gradient.addColorStop(i / (rank.ink.length - 1), color);
        }
        context.fillStyle = gradient;
      } else {
        context.fillStyle = rank.ink[0] ?? rank.outlineColor;
      }
      context.fill(path);
      context.restore();
    }
  }

  return canvas;
}

/** The width of the box in which `drawPip` draws a pip, in the pip's own units. */
const PIP_BOX = 220;

let backTexture: THREE.CanvasTexture | undefined;

/** The back of a hand card: dark ink, a faint diagonal lattice, and a firework. */
function getBackTexture(): THREE.CanvasTexture {
  if (backTexture !== undefined) {
    return backTexture;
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
  const texture = makeTexture(canvas);
  backTexture = texture;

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
      texture.needsUpdate = true;
      for (const listener of backListeners) {
        listener();
      }
    });
    image.src = firework;
  }
  return texture;
}

const backListeners = new Set<() => void>();

/** Calls `listener` when the art of the back has loaded, so that cards can draw it again. */
export function onBackLoaded(listener: () => void): () => void {
  backListeners.add(listener);
  return () => {
    backListeners.delete(listener);
  };
}
