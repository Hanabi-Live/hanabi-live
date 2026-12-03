import type { GameTooltipName } from "@hanabi-live/client-core/tooltips.ts";
import Konva from "konva";
import type { NodeWithTooltip } from "./NodeWithTooltip.ts";

export class TextWithTooltip extends Konva.Text implements NodeWithTooltip {
  tooltipName?: GameTooltipName;
  tooltipContent = "";

  /** Whether or not this element contains only emoji (which is used for alignment purposes). */
  emoji = false;
}
