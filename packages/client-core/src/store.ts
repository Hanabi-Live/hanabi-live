import type { Reducer } from "@reduxjs/toolkit";
import { combineSlices, configureStore, createAction } from "@reduxjs/toolkit";
import { useSelector } from "react-redux";
import { achievementToastReducer } from "./achievementToastSlice.ts";
import { chatDraftsReducer } from "./chatDraftsSlice.ts";
import { modalReducer } from "./modalSlice.ts";
import { sessionReducer } from "./sessionSlice.ts";
import { tablesReducer } from "./tablesSlice.ts";
import { typingReducer } from "./typingSlice.ts";
import { usersReducer } from "./usersSlice.ts";

/**
 * The state of the slices that the lobby and the game add to the store with `addSlice`. Each one
 * adds its entry with declaration merging, so that the core of the client does not import them.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface, @typescript-eslint/no-empty-object-type
export interface AddedSlices {}

const rootReducer = combineSlices({
  achievementToast: achievementToastReducer,
  chatDrafts: chatDraftsReducer,
  modal: modalReducer,
  session: sessionReducer,
  tables: tablesReducer,
  typing: typingReducer,
  users: usersReducer,
}).withLazyLoadedSlices<AddedSlices>();

// In development, these checks walk the state after every action. A slice can ask them to skip it
// and some of its actions (see `addSlice`), since they would be slow. They do not warn about their
// own run time: it depends on the speed of the machine, and the browser tests fail on every
// warning. The checks read these lists on every action, so they see the slices that come later.
const uncheckedPaths: string[] = [];
const uncheckedActionTypes: string[] = [];

const configuredStore = configureStore({
  reducer: rootReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      immutableCheck: {
        ignoredPaths: uncheckedPaths,
        warnAfter: Infinity,
      },
      serializableCheck: {
        ignoredPaths: uncheckedPaths,
        warnAfter: Infinity,
        ignoredActions: uncheckedActionTypes,
      },
    }),
});

/** The state of the store, with every slice that the lobby and the game add. */
export type RootState = ReturnType<typeof rootReducer> & AddedSlices;

/** The store, whose state has every slice that the lobby and the game add (see `addSlice`). */
export const store = configuredStore as Omit<
  typeof configuredStore,
  "getState"
> & {
  getState: () => RootState;
};

export const useAppSelector = useSelector.withTypes<RootState>();

/**
 * Calls `onChange` each time that the value that `select` picks from the store changes (by
 * identity). Returns the function that stops.
 */
export function observeStoreValue<T>(
  select: (state: RootState) => T,
  onChange: (value: T) => void,
): () => void {
  let previous = select(store.getState());
  return store.subscribe(() => {
    const value = select(store.getState());
    if (value === previous) {
      return;
    }

    previous = value;
    onChange(value);
  });
}

/** A slice was added to the store, which gives it its initial state. */
const sliceAdded = createAction<string>("store/sliceAdded");

/**
 * Adds a slice of the lobby or the game to the store. Call it when its module loads, and add its
 * state to `AddedSlices`. `unchecked` asks the development checks to skip the slice and the actions
 * that it names, such as the game, whose state keeps a whole game state for each turn.
 */
export function addSlice<Path extends keyof AddedSlices>(
  reducerPath: Path,
  reducer: Reducer<AddedSlices[Path]>,
  unchecked?: { readonly actionTypes: readonly string[] },
): void {
  // The types of `inject` check one slice at a time, so they cannot take a generic path.
  rootReducer.inject({
    reducerPath,
    reducer,
  } as never);
  if (unchecked !== undefined) {
    uncheckedPaths.push(reducerPath);
    uncheckedActionTypes.push(...unchecked.actionTypes);
  }
  store.dispatch(sliceAdded(reducerPath));
}
