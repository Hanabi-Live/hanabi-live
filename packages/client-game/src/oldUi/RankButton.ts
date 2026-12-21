import type { Clue } from "@hanabi-live/game";
import Konva from "konva";
import {
  BUTTON_TEXT_MIDDLE,
  BUTTON_TEXT_SIZE,
  FONT_FAMILY,
} from "./constants.ts";
import { PressableButton } from "./controls/PressableButton.ts";

interface RankButtonConfig extends Konva.ContainerConfig {
  clue: Clue;
  label: string;
}

export class RankButton extends PressableButton {
  clue: Clue;

  constructor(config: RankButtonConfig) {
    super(config);

    this.clue = config.clue;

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
      text: config.label,
      listening: false,
    });
    this.add(text);
  }
}
