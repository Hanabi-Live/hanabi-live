// @vitest-environment jsdom

import { settingsChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { defaultSettings } from "@hanabi-live/data";
import { getVariantByRecipe } from "@hanabi-live/game";
import { cleanup, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  isModalVisible: () => false,
}));
const { ClueMenu } = await import("./ClueMenu.tsx");

/** A stand-in for jsdom, which has no layout. So nothing changes size. */
class NoResizeObserver {
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
}

/** Gives the menu the store, which it reads the settings from. */
function StoreProvider({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return <Provider store={store}>{children}</Provider>;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  // The menu does not animate in these tests.
  store.dispatch(
    settingsChanged({
      ...defaultSettings,
      reducedMotion: true,
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  store.dispatch(settingsChanged(defaultSettings));
});

test.each([
  [false, "right"],
  [true, "below"],
])(
  "the page scrolls only after the drawer is in its place (below: %s)",
  async (below, place) => {
    // The hand is at the bottom of the table, so the drawer to its right moves up to fit. In the
    // phone layout, it opens below anyway, and the page scrolls to show it.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function getRect(this: Element) {
        if (this.tagName === "MAIN") {
          return DOMRect.fromRect({
            y: 0,
            height: 600,
          });
        }
        if (
          this instanceof HTMLElement
          && this.dataset["clueDrawer"] !== undefined
        ) {
          return DOMRect.fromRect({
            y: 0,
            height: 200,
          });
        }
        return DOMRect.fromRect({
          y: 500,
          height: 80,
        });
      },
    );
    const drawerPlaces: Array<string | undefined> = [];
    // The "jsdom" library does not scroll or animate.
    Element.prototype.getAnimations = () => [];
    Element.prototype.scrollIntoView = vi.fn<() => void>(function scroll(
      this: HTMLElement,
    ) {
      drawerPlaces.push(this.dataset["clueDrawer"]);
    });

    render(
      <main>
        <div>
          <ClueMenu
            below={below}
            canGive={false}
            clue={undefined}
            cluePreview={false}
            colorblindMode={false}
            isAllowed={() => true}
            name="Alice"
            onChooseClue={vi.fn<() => void>()}
            onClose={vi.fn<() => void>()}
            onGive={vi.fn<() => void>()}
            onShowActions={vi.fn<() => void>()}
            onToggleCluePreview={vi.fn<() => void>()}
            openedItself={false}
            slides
            variant={getVariantByRecipe("r-y-g-b-p")}
          />
        </div>
      </main>,
      { wrapper: StoreProvider },
    );

    await vi.waitFor(() => {
      expect(drawerPlaces).toStrictEqual([place]);
    });
  },
);

test("a press on a clue button or on a hand leaves the menu open", () => {
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  const onClose = vi.fn<() => void>();
  const { container } = render(
    <main>
      <div>
        <ClueMenu
          below={false}
          canGive={false}
          clue={undefined}
          cluePreview={false}
          colorblindMode={false}
          isAllowed={() => true}
          name="Alice"
          onChooseClue={vi.fn<() => void>()}
          onClose={onClose}
          onGive={vi.fn<() => void>()}
          onShowActions={vi.fn<() => void>()}
          onToggleCluePreview={vi.fn<() => void>()}
          openedItself={false}
          slides
          variant={getVariantByRecipe("r-y-g-b-p")}
        />
      </div>
      <div data-clue-button>
        <button id="other-clue-button" type="button" />
      </div>
      <div data-hand-cards>
        <div id="card" />
      </div>
      <button id="elsewhere" type="button" />
    </main>,
    { wrapper: StoreProvider },
  );
  function press(id: string) {
    container
      .querySelector(`#${id}`)!
      .dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  }

  // The button's click opens the other menu, which keeps the chosen clue. Closing this menu first
  // would clear the clue.
  press("other-clue-button");
  expect(onClose).not.toHaveBeenCalled();

  // A press on a hand shows what its player knows, which can help to choose the clue. That view
  // draws the card again, so the press's target leaves the page before the menu sees the press.
  const card = container.querySelector("#card")!;
  card.addEventListener("pointerdown", () => {
    card.replaceWith(card.cloneNode());
  });
  press("card");
  expect(onClose).not.toHaveBeenCalled();

  press("elsewhere");
  expect(onClose).toHaveBeenCalledTimes(1);
});
