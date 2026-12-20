import { SECOND_IN_MILLISECONDS } from "complete-common";
import { Tooltip } from "./Tooltip.ts";
import { escapeHtml } from "./utils.ts";

/** How long the tooltip that says whether a URL was copied stays open. */
const COPY_TOOLTIP_MILLISECONDS = SECOND_IN_MILLISECONDS;

const CLIPBOARD_CONTENT = "URL copied to clipboard!";

/** Briefly shows, beside an element, that a URL was copied to the clipboard. */
export function showCopied(element: HTMLElement): void {
  showBriefly(element, CLIPBOARD_CONTENT);
}

/** Briefly shows, beside an element, why a URL was not copied to the clipboard. */
export function showCopyFailed(element: HTMLElement, error: unknown): void {
  showBriefly(element, `Failed to copy the URL: ${escapeHtml(String(error))}`);
}

function showBriefly(element: HTMLElement, content: string) {
  const tooltip = new Tooltip(element, { content });
  tooltip.open();
  setTimeout(() => {
    tooltip.close();
  }, COPY_TOOLTIP_MILLISECONDS);
}
