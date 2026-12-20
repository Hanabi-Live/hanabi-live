import { store } from "@hanabi-live/client-core/store.ts";
import { Provider } from "react-redux";

/**
 * Gives a component in a test the app's store, which it reads the settings from. Pass it as the
 * `wrapper` of `render`.
 */
export function StoreProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Provider store={store}>{children}</Provider>;
}
