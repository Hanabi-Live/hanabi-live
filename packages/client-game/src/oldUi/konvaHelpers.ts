import { store } from "@hanabi-live/client-core/store.ts";
import Konva from "konva";
import { globals } from "./UiGlobals.ts";

export function drawLayer(node: Konva.Node): void {
  const layer = node.getLayer();
  if (layer !== null) {
    layer.batchDraw();
  }
}

interface CanTween {
  tween: Konva.Tween | undefined;
}

interface TweenConfig {
  duration?: number;
  x?: number;
  y?: number;
  offsetX?: number;
  offsetY?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  easing?: (t: any, b: any, c: any, d: any) => any;
  onFinish?: () => void;
}

/** Stops the tween of a node, if any, and forgets it. */
export function stopTween(node: CanTween): void {
  node.tween?.destroy();
  node.tween = undefined;
}

export function animate(
  node: Konva.Node & CanTween,
  params: TweenConfig,
  interactive = false,
  fast: boolean = globals.animateFast,
): void {
  // Before animating, ensure that the node is visible (since some elements might have been hidden
  // before).
  node.show();

  stopTween(node);

  // Konva tweens every key that is present, so only set the keys that should change.
  const { duration, scale, easing, onFinish, ...position } = params;
  const attrs = Object.fromEntries(
    Object.entries({
      ...position,
      scaleX: scale,
      scaleY: scale,
    }).filter(([, value]) => value !== undefined),
  );

  if (fast || duration === 0) {
    node.setAttrs(attrs);
    onFinish?.();

    // If interactive is true, the node should be listening in its default state. Ensure that the
    // node is listening. (It might have had the listening disabled when it started to play an
    // animation but never ended up finishing the animation.)
    if (interactive) {
      node.listening(true);
    }
    return;
  }

  // Temporarily disable listening on this element while it is animating (for performance reasons
  // and to prevent players from accidentally clicking on it).
  if (interactive) {
    node.listening(false);
  }

  node.tween = new Konva.Tween({
    node,
    duration,
    easing,
    ...attrs,
    onFinish: () => {
      // If the game is closed in the middle of an animation, there is no state to draw.
      if (store.getState().game.current === undefined) {
        return;
      }

      stopTween(node);

      // Now that the animation is finished, we can re-enable listening (see above explanation).
      if (interactive) {
        node.listening(true);
      }

      onFinish?.();
    },
  }).play();
}

/**
 * Whether a "dragend" comes from the player letting go of what they drag. Konva also ends a drag
 * when it removes the node, such as when the screen is destroyed, and that "dragend" has no mouse
 * event.
 */
export function isRelease(event: Konva.KonvaEventObject<DragEvent>): boolean {
  // Konva's type says that the mouse event is always there.
  return (event.evt as DragEvent | undefined) !== undefined;
}
