// Shows the lobby page that the store names, in place of the lobby. A page starts again each time
// that it shows.

import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import type { LobbyPage } from "@hanabi-live/client-core/types/LobbyPage.ts";
import { useEffect, useRef } from "react";
import { CreateGame } from "./createGame/CreateGame.tsx";
import { Resources } from "./resources/Resources.tsx";
import { SettingsPage } from "./settings/SettingsPage.tsx";
import { WatchReplay } from "./watchReplay/WatchReplay.tsx";

/** The width of a page of rows. The resources are a grid, which has more room. */
const ROWS_WIDTH = "tw:max-w-[46em]";

const PAGES = {
  createGame: {
    id: "lobby-create-game",
    Page: CreateGame,
    width: ROWS_WIDTH,
  },
  watchReplay: {
    id: "lobby-replay",
    Page: WatchReplay,
    width: ROWS_WIDTH,
  },
  resources: {
    id: "lobby-resources",
    Page: Resources,
    width: "tw:max-w-[64em]",
  },
  settings: {
    id: "lobby-settings",
    Page: SettingsPage,
    width: ROWS_WIDTH,
  },
} as const satisfies Record<
  LobbyPage,
  {
    readonly id: string;
    readonly Page: () => React.JSX.Element;
    readonly width: string;
  }
>;

export function LobbyPages(): React.JSX.Element | undefined {
  const page = useAppSelector((state) => state.session.lobbyPage);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (page === undefined) {
      return undefined;
    }

    function onWheel(event: WheelEvent) {
      const section = sectionRef.current;
      if (section !== null) {
        scrollPageFromOutside(section, event);
      }
    }
    document.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      document.removeEventListener("wheel", onWheel);
    };
  }, [page]);

  if (page === undefined) {
    return undefined;
  }

  // Unlike the other boxes of the lobby, a page fits its content and scrolls when it is taller than
  // the lobby. The page keeps room for its scroll bar, so that its content does not move when the
  // bar appears, such as when Create Game opens the variant builder.
  const { id, Page, width } = PAGES[page];
  return (
    <section
      className={`box lobby-page tw:mx-auto tw:my-0 tw:h-auto tw:max-h-full tw:overflow-y-auto tw:p-6 tw:[scrollbar-gutter:stable] ${width}`}
      id={id}
      key={page}
      ref={sectionRef}
    >
      <Page />
    </section>
  );
}

/**
 * The page is the only thing on the screen that scrolls, so the wheel scrolls it from anywhere,
 * such as from the margin beside it. A wheel over something else that scrolls, such as an open
 * dropdown, still scrolls that. A modal, such as the curated variants, keeps the page still, as it
 * does in the box.
 */
function scrollPageFromOutside(section: HTMLElement, event: WheelEvent) {
  if (
    event.ctrlKey
    || !(event.target instanceof Element)
    || section.contains(event.target)
    || event.target.closest("dialog:modal") !== null
    || isInScrollable(event.target)
  ) {
    return;
  }

  // Chromium gives the distance of a wheel event in pixels.
  section.scrollBy({ top: event.deltaY });
}

function isInScrollable(target: Element): boolean {
  for (
    let element: Element | null = target;
    element !== null;
    element = element.parentElement
  ) {
    const { overflowY } = getComputedStyle(element);
    if (
      (overflowY === "auto" || overflowY === "scroll")
      && element.scrollHeight > element.clientHeight
    ) {
      return true;
    }
  }

  return false;
}
