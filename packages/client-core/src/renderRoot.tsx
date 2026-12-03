import { StrictMode } from "react";
import { flushSync } from "react-dom";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { store } from "./store.ts";
import tailwindCss from "./tailwind.css?inline";

let stylesAdded = false;

/**
 * Adds the styles of the React components to the page. The client is an ES module, so the build
 * would put them in a file of their own, which the page does not load.
 */
function addStyles() {
  if (stylesAdded) {
    return;
  }

  stylesAdded = true;
  const style = document.createElement("style");
  style.textContent = tailwindCss;
  document.head.append(style);
}

/**
 * Renders a React component, with access to the store, in place of an element's contents. It
 * renders at once, so that the code that runs next, such as a message handler, finds its elements.
 */
export function renderRoot(
  container: HTMLElement,
  component: React.JSX.Element,
): Root {
  addStyles();
  const root = createRoot(container);
  flushSync(() => {
    root.render(
      <StrictMode>
        <Provider store={store}>{component}</Provider>
      </StrictMode>,
    );
  });
  return root;
}
