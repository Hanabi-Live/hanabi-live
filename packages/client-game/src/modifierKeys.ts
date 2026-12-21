// The modifier keys of a click or a key press, on both game screens.

/** The modifier keys that are held down. A mouse, pointer, or keyboard event has them. */
export interface ModifierKeys {
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/** Whether any modifier key is held down. */
export function hasModifier(keys: ModifierKeys): boolean {
  return keys.ctrlKey || keys.shiftKey || keys.altKey || keys.metaKey;
}

/** Whether Ctrl is held down, and no other modifier key. */
export function isOnlyCtrl(keys: ModifierKeys): boolean {
  return keys.ctrlKey && !keys.shiftKey && !keys.altKey && !keys.metaKey;
}

/** Whether Alt is held down, and no other modifier key. */
export function isOnlyAlt(keys: ModifierKeys): boolean {
  return keys.altKey && !keys.ctrlKey && !keys.shiftKey && !keys.metaKey;
}
