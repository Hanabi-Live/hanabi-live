/** Fails on a site that does not use HTTPS, because browsers have no clipboard there. */
export async function copyStringToClipboard(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

export const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function escapeHtml(unsafe: string): string {
  return unsafe
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/**
 * The form of a noun for a count, without the count: "game" for 1, and "games" for any other count.
 * Give `plural` for a noun that does not add an "s".
 */
export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return count === 1 ? singular : plural;
}

const CONJUNCTION_LIST_FORMAT = new Intl.ListFormat("en", {
  type: "conjunction",
});

/** Joins items as in a sentence, such as "Red and Blue", or "Red, Yellow, and Blue". */
export function joinList(items: readonly string[]): string {
  return CONJUNCTION_LIST_FORMAT.format(items);
}

/** The HTML of plain text from the server, where a newline starts a new line. */
export function textToHtml(text: string): string {
  return escapeHtml(text).replaceAll("\n", "<br />");
}

/**
 * Returns the element that the selectors find. Throws an error when there is none, or when it is
 * not of the type, such as `HTMLInputElement`.
 */
export function getHtmlElement<T extends HTMLElement = HTMLElement>(
  selectors: string,
  type: new () => T = HTMLElement as new () => T,
): T {
  const element = document.querySelector(selectors);

  if (!(element instanceof type)) {
    throw new TypeError(`Failed to find the ${type.name}: ${selectors}`);
  }

  return element;
}

/**
 * Whether a click on a link has a modifier key, such as Ctrl, with which the browser opens the link
 * in a new tab or window. Such a click must not do what a plain click on the link does.
 */
export function opensInNewTab(event: {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}): boolean {
  return event.ctrlKey || event.metaKey || event.shiftKey;
}

export function getUrlFromPath(path: string): string {
  return `${globalThis.location.origin}${path}`;
}

export function setBrowserAddressBarPath(
  newPath: string,
  hash?: string,
  historyMode: "push" | "replace" = "replace",
): void {
  // Combine the path (such as "/") with the query string parameters (such as "?dev").
  const queryParameters = new URLSearchParams(globalThis.location.search);
  const modifiedQueryParameters = queryParameters
    .toString()
    // "URLSearchParams.toString()" will convert "?dev" to "?dev=", which is undesirable.
    .replaceAll("=&", "&")
    .replace(/[=]$/u, "");

  let path = newPath;
  if (modifiedQueryParameters !== "") {
    path += `?${modifiedQueryParameters}`;
  }
  if (hash !== undefined) {
    // A hash such as "#123" shows the current turn.
    path += hash;
  }
  if (
    historyMode === "push"
    && path
      !== `${globalThis.location.pathname}${globalThis.location.search}${globalThis.location.hash}`
  ) {
    globalThis.history.pushState(undefined, "", path);
  } else {
    globalThis.history.replaceState(undefined, "", path);
  }
}
