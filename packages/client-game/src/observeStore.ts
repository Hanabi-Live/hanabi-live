import equal from "fast-deep-equal";
import type { StateSource } from "./gameStateSource.ts";

/** A selector returns this to skip its listener. Any other value, including undefined, fires it. */
export const SKIP = Symbol("skip");

export type Selector<T, U> = (s: T) => U | typeof SKIP;

/** `previousValue` is undefined while the store initializes, which `initializing` reports. */
export type Listener<U> = (
  currentValue: U,
  previousValue: U | undefined,
  initializing: boolean,
) => void;

export interface Subscription<T, U> {
  select: Selector<T, U>;
  onChange: Listener<U>;
}

/**
 * Observes the parts of a state that the subscriptions select, and calls their listeners when they
 * change. Nothing fires while the source has no state.
 */
export function observeStore<S, T>(
  source: StateSource<S>,
  subscriptions: ReadonlyArray<Subscription<S, T>>,
): () => void {
  let currentState: S | undefined;
  let isUpdating = false;

  function handleChange() {
    if (isUpdating) {
      // A listener dispatched another action. Finish this update before rendering the next one.
      return;
    }

    isUpdating = true;
    try {
      let nextState = source.getState();
      while (nextState !== undefined && currentState !== nextState) {
        const previousState = currentState;
        const snapshot = nextState;

        // Select every value before any listener runs, then fire the listeners of the values that
        // changed. While the store initializes, every listener fires.
        const initializing = previousState === undefined;
        const changes: Array<{
          readonly onChange: Listener<T>;
          readonly nextValue: T;
          readonly previousValue: T | undefined;
        }> = [];
        for (const { select, onChange } of subscriptions) {
          const nextValue = select(snapshot);
          if (nextValue === SKIP) {
            continue;
          }

          const previousValue = initializing
            ? undefined
            : select(previousState);
          if (!initializing && equal(nextValue, previousValue)) {
            continue;
          }

          changes.push({
            onChange,
            nextValue,
            previousValue: previousValue === SKIP ? undefined : previousValue,
          });
        }

        for (const { onChange, nextValue, previousValue } of changes) {
          onChange(nextValue, previousValue, initializing);
        }

        // Commit only after every callback succeeds, then process any nested dispatch.
        currentState = snapshot;
        nextState = source.getState();
      }
    } finally {
      isUpdating = false;
    }
  }

  const unsubscribe = source.subscribe(handleChange);
  handleChange();
  return unsubscribe;
}
