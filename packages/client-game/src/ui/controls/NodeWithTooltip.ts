import type { GameTooltipName } from "@hanabi-live/client-core/tooltips.ts";
import type Konva from "konva";

export interface NodeWithTooltip extends Konva.Node {
  tooltipName?: GameTooltipName;
  tooltipContent?: string;
}
