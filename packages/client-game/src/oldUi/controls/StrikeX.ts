import type Konva from "konva";
import type { StrikeIndex } from "../constants.ts";
import { ImageWithTooltip } from "./ImageWithTooltip.ts";

export class StrikeX extends ImageWithTooltip {
  readonly num: StrikeIndex;
  tween: Konva.Tween | undefined = undefined;

  constructor(config: Konva.ImageConfig, num: StrikeIndex) {
    super(config);
    this.num = num;
  }
}
