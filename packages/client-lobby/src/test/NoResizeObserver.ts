import { vi } from "vitest";

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
export class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}
