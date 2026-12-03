import type { GameTooltipName } from "@hanabi-live/client-core/tooltips.ts";
import Konva from "konva";
import type { StrikeIndex } from "../constants.ts";

export class StrikeSquare extends Konva.Rect {
  readonly num: StrikeIndex;

  tooltipName?: GameTooltipName;
  tooltipContent = "";

  constructor(config: Konva.ShapeConfig, num: StrikeIndex) {
    super(config);
    this.num = num;
  }
}
