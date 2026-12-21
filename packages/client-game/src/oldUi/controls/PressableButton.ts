import Konva from "konva";
import {
  BUTTON_CORNER_RADIUS,
  BUTTON_HOVER_COLOR,
  BUTTON_OPACITY,
  BUTTON_PRESSED_COLOR,
} from "../constants.ts";
import { drawLayer } from "../konvaHelpers.ts";
import { GroupWithTooltip } from "./GroupWithTooltip.ts";

/**
 * Adds the black, see-through background of a button to a group, the size of the group. The
 * background lights up while the mouse presses it.
 */
export function addButtonBackground(group: Konva.Group): Konva.Rect {
  const background = new Konva.Rect({
    width: group.width(),
    height: group.height(),
    cornerRadius: BUTTON_CORNER_RADIUS * group.height(),
    fill: "black",
    opacity: BUTTON_OPACITY,
    listening: true,
  });
  group.add(background);

  background.on("mousedown", () => {
    background.fill(BUTTON_HOVER_COLOR);
    drawLayer(group);

    background.on("mouseout mouseup", () => {
      background.fill("black");
      background.off("mouseout mouseup");
      drawLayer(group);
    });
  });

  return background;
}

/** A button that can stay pressed, such as a clue button. */
export class PressableButton extends GroupWithTooltip {
  pressed = false;
  readonly background: Konva.Rect;

  constructor(config: Konva.ContainerConfig) {
    super(config);
    this.listening(true);
    this.background = addButtonBackground(this);
  }

  setPressed(pressed: boolean): void {
    this.pressed = pressed;
    this.background.fill(pressed ? BUTTON_PRESSED_COLOR : "black");
    drawLayer(this);
  }
}
