// The keys of the game's hotkeys. The keyboard handler reads them, and the tooltips of the New UI
// name them, so that players can learn them.

/** The letters of the hotkeys that the player presses with Alt. */
export const ALT_HOTKEY = {
  clap: "a",
  buzz: "b",
  holy: "h",
  nooo: "n",
  soundTest: "z",
  chat: "c",
  lobby: "l",
  showDrawnCards: "s",
  turn: "t",
  swapUi: "u",
} as const;

type AltHotkey = (typeof ALT_HOTKEY)[keyof typeof ALT_HOTKEY];

/** The names of the keys on the keyboard, by their `KeyboardEvent.key`. */
const KEY_NAMES = {
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "Page Up",
  PageDown: "Page Down",
} as const;

type NamedKey = keyof typeof KEY_NAMES;

/** The HTML of a line at the end of a tooltip that names the hotkey of Alt and a letter. */
export function altHotkeyHtml(letter: AltHotkey): string {
  return hotkeyHtml(`${keyHtml("Alt")} + ${keyHtml(letter.toUpperCase())}`);
}

/** The HTML of a line at the end of a tooltip that names the hotkey of a key. */
export function namedHotkeyHtml(key: NamedKey): string {
  return hotkeyHtml(keyHtml(KEY_NAMES[key]));
}

/** A device whose main pointer is a finger usually has no keyboard, so the line is hidden there. */
function hotkeyHtml(keys: string): string {
  return `<div class="tw:mt-1.5 tw:text-[0.85em] tw:opacity-75 tw:pointer-coarse:hidden">Hotkey: ${keys}</div>`;
}

function keyHtml(name: string): string {
  return `<kbd class="tw:inline-block tw:rounded tw:bg-current/15 tw:px-1.5 tw:py-px tw:font-sans tw:leading-tight">${name}</kbd>`;
}
