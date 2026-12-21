import Konva from "konva";
import type { GameTooltipName } from "../tooltips.ts";
import type { NodeWithTooltip } from "./NodeWithTooltip.ts";

export class GroupWithTooltip extends Konva.Group implements NodeWithTooltip {
  tooltipName?: GameTooltipName;
  tooltipContent = "";
}
