/** The `<input>` types that take typed text, where the browser's menu fixes misspelled words. */
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "email",
  "password",
  "search",
  "tel",
  "text",
  "url",
]);

/**
 * Blocks the browser's right-click menu, which would cover the game. A text field keeps the menu,
 * so that players can fix misspelled words and paste.
 */
export function preventContextMenu(event: MouseEvent): void {
  if (!isTextField(event.target)) {
    event.preventDefault();
  }
}

function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    ? TEXT_INPUT_TYPES.has(target.type)
    : target instanceof HTMLTextAreaElement
        || (target instanceof HTMLElement && target.isContentEditable);
}
