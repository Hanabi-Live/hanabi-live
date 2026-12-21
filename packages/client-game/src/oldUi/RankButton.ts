import type { Clue } from "@hanabi-live/game";
import Konva from "konva";
import {
  BUTTON_TEXT_MIDDLE,
  BUTTON_TEXT_SIZE,
  FONT_FAMILY,
} from "./constants.ts";
import { PressableButton } from "./controls/PressableButton.ts";

export class RankButton extends PressableButton {
  clue: Clue;

  constructor(config: Konva.ContainerConfig) {
    super(config);

    this.clue = config["clue"] as Clue;

    const w = this.width();
    const h = this.height();

    const text = new Konva.Text({
      x: 0,
      y: (BUTTON_TEXT_MIDDLE - BUTTON_TEXT_SIZE / 2) * h,
      width: w,
      height: BUTTON_TEXT_SIZE * h,
      fontSize: BUTTON_TEXT_SIZE * h,
      fontFamily: FONT_FAMILY,
      fill: "white",
      align: "center",
      text: config["label"] as string,
      listening: false,
    });
    this.add(text);
  }
}
