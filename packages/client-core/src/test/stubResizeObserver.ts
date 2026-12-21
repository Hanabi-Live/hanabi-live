import { vi } from "vitest";

/** A stand-in for `ResizeObserver`. The "jsdom" library has no layout, so nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly unobserve = vi.fn();
  readonly disconnect = vi.fn();
}

/**
 * Stubs what the "jsdom" library leaves out for components that measure or animate: the
 * `ResizeObserver` global, and the `getAnimations` method of elements, which finds no animations.
 * `vi.unstubAllGlobals` removes the `ResizeObserver` stub.
 */
export function stubResizeObserver(): void {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.getAnimations = () => [];
}
