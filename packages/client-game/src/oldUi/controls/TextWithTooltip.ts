import Konva from "konva";
import type { GameTooltipName } from "../tooltips.ts";
import type { NodeWithTooltip } from "./NodeWithTooltip.ts";

export class TextWithTooltip extends Konva.Text implements NodeWithTooltip {
  tooltipName?: GameTooltipName;
  tooltipContent = "";
}
