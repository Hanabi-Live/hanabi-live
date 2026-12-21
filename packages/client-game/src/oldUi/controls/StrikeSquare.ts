import type Konva from "konva";
import type { StrikeIndex } from "../constants.ts";
import { RectWithTooltip } from "./RectWithTooltip.ts";

export class StrikeSquare extends RectWithTooltip {
  readonly num: StrikeIndex;

  constructor(config: Konva.ShapeConfig, num: StrikeIndex) {
    super(config);
    this.num = num;
  }
}
