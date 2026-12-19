import { SECOND_IN_MILLISECONDS } from "complete-common";
import { Tooltip } from "./Tooltip.ts";

/** How long the tooltip that confirms a copied URL stays open. */
const COPIED_TOOLTIP_MILLISECONDS = SECOND_IN_MILLISECONDS;

const CLIPBOARD_CONTENT = "URL copied to clipboard!";

/** Briefly shows, beside an element, that a URL was copied to the clipboard. */
export function showCopied(element: HTMLElement): void {
  const tooltip = new Tooltip(element, { content: CLIPBOARD_CONTENT });
  tooltip.open();
  setTimeout(() => {
    tooltip.close();
  }, COPIED_TOOLTIP_MILLISECONDS);
}
