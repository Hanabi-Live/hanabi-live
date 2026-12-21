import { store } from "@hanabi-live/client-core/store.ts";
import { TOOLTIP_DELAY_IN_MILLISECONDS } from "@hanabi-live/client-core/Tooltip.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { assertDefined } from "complete-common";
import Konva from "konva";
import type { NodeWithTooltip } from "./controls/NodeWithTooltip.ts";
import type { GameTooltipName } from "./tooltips.ts";
import * as tooltips from "./tooltips.ts";
import { globals } from "./UiGlobals.ts";

function getTooltipName(element: NodeWithTooltip): GameTooltipName {
  assertDefined(
    element.tooltipName,
    'An element that is supposed to have a tooltip does not have a "tooltipName" property.',
  );
  return element.tooltipName;
}

/**
 * Gives an element a tooltip. It shows after the usual delay, unless `delayed` is false. Unless its
 * content is custom, it shows beside an info icon.
 */
export function initKonvaTooltips(
  element: NodeWithTooltip,
  name: GameTooltipName,
  content: string,
  { delayed = true, customContent = false } = {},
): void {
  element.tooltipName = name;

  element.on("mouseover touchstart", function mouseOver(this: Konva.Node) {
    setActiveHover(this);
    if (delayed) {
      setTimeout(() => {
        show(this);
      }, TOOLTIP_DELAY_IN_MILLISECONDS);
    } else {
      show(this);
    }
  });

  element.on("mouseout touchend", function mouseOut(this: Konva.Node) {
    resetActiveHover(this);
    tooltips.close(name);
  });

  setKonvaTooltipContent(element, content, customContent);
}

/**
 * Changes the content of an element's tooltip. Unless the content is custom, it shows beside an
 * info icon.
 */
export function setKonvaTooltipContent(
  element: NodeWithTooltip,
  content: string,
  customContent: boolean,
): void {
  element.tooltipContent = content;
  tooltips.setContent(
    getTooltipName(element),
    customContent || content === ""
      ? content
      : `<div class="info-tooltip"><i class="fas fa-circle-info fa-sm"></i><div>${content}</div></div>`,
  );
}

export function show(element: NodeWithTooltip): void {
  // Do not do anything if we are no longer in the game or if the user has moved the mouse away in
  // the meantime.
  if (
    store.getState().session.screen !== Screen.Game
    || globals.activeHover !== element
  ) {
    return;
  }

  const tooltipName = getTooltipName(element);
  const pos = element.getAbsolutePosition();
  let width = element.width();
  if (element instanceof Konva.Text) {
    width = element.getTextWidth();
  }
  const { y, height } = element.getClientRect();
  tooltips.setPosition(tooltipName, {
    x: pos.x,
    y,
    width,
    height,
  });
  tooltips.open(tooltipName);
}

export function setActiveHover(element: NodeWithTooltip): void {
  // Most elements use "mouseout", but cards use "mouseleave" instead, so send both events. (The
  // "mouseout" handler of an element can already clear the active hover.)
  if (globals.activeHover !== undefined) {
    globals.activeHover.dispatchEvent(new MouseEvent("mouseout"));
  }
  if (globals.activeHover !== undefined) {
    globals.activeHover.dispatchEvent(new MouseEvent("mouseleave"));
  }

  globals.activeHover = element;
}

export function resetActiveHover(element: NodeWithTooltip): void {
  if (globals.activeHover === element) {
    globals.activeHover = undefined;
  }
}
