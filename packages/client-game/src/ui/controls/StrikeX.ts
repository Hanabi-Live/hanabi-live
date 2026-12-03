import type { GameTooltipName } from "@hanabi-live/client-core/tooltips.ts";
import Konva from "konva";
import type { StrikeIndex } from "../constants.ts";

export class StrikeX extends Konva.Image {
  readonly num: StrikeIndex;
  tween: Konva.Tween | undefined = undefined;

  tooltipName?: GameTooltipName;
  tooltipContent = "";

  constructor(config: Konva.ImageConfig, num: StrikeIndex) {
    super(config);
    this.num = num;
  }
}
