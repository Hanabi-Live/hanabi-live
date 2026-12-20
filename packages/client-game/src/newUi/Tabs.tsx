import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { getVisibilityTransition, SLIDE } from "./motion.ts";

/**
 * Tabs that switch between views in one box. A highlight slides to the chosen tab. Each tab
 * controls the element with its ID, which should have the `role` "tabpanel" and the style from
 * `getTabPanelStyle`.
 */
export function Tabs<Tab extends string>({
  label,
  tabs,
  tab,
  onTab,
}: {
  /** What the tabs switch between, for screen readers. */
  readonly label: string;
  /** The ID of each tab's view and the tab's name, from left to right. */
  readonly tabs: ReadonlyArray<readonly [Tab, string]>;
  readonly tab: Tab;
  readonly onTab: (tab: Tab) => void;
}): React.JSX.Element {
  const reducedMotion = useReducedMotion();
  const index = Math.max(
    tabs.findIndex(([id]) => id === tab),
    0,
  );
  return (
    <div
      aria-label={label}
      // The tabs are always the same width, so that the highlight covers one tab. In a row that is
      // too narrow for them, they shrink together.
      className="tw:relative tw:grid tw:min-w-0 tw:auto-cols-[minmax(0,1fr)] tw:grid-flow-col tw:rounded-game-control tw:bg-black/25 tw:p-1"
      role="tablist"
    >
      {/* The highlight is as wide as one tab: the box without its padding, split evenly. */}
      <span
        aria-hidden="true"
        className="tw:absolute tw:inset-y-1 tw:left-1 tw:rounded-game-control tw:bg-white/15"
        style={{
          width: `calc((100% - 8px) / ${tabs.length})`,
          translate: `${index * 100}% 0`,
          transition: reducedMotion
            ? undefined
            : `translate ${SLIDE.duration}ms ${SLIDE.easing}`,
        }}
      />
      {tabs.map(([id, name]) => (
        <button
          aria-controls={id}
          aria-selected={tab === id}
          className={`tw:relative tw:grid tw:min-w-0 tw:cursor-pointer tw:grid-cols-[minmax(0,1fr)] tw:justify-items-center tw:rounded-game-control tw:border-0 tw:bg-transparent tw:px-0 tw:py-1.5 tw:text-[15px] tw:leading-[20px] tw:font-semibold tw:whitespace-nowrap ${tab === id ? "tw:text-game-text" : "tw:text-game-muted tw:hover:bg-white/8 tw:hover:text-game-text"}`}
          key={id}
          onClick={() => {
            onTab(id);
          }}
          role="tab"
          // Under the pointer, another tab gets a fainter copy of the highlight at once, so that it
          // looks like it can be pressed. The text's color changes as the highlight slides to the
          // tab. A text color is not a background color, so it may animate.
          style={{
            transition: reducedMotion
              ? undefined
              : `color ${SLIDE.duration}ms ${SLIDE.easing}`,
          }}
          type="button"
        >
          {/*
            An invisible copy of the name with the space beside it gives the tab its width. In a
            narrow row, the tab can be narrower than the copy, and the name stays in its middle.
          */}
          <span
            aria-hidden="true"
            className="tw:invisible tw:col-start-1 tw:row-start-1 tw:px-4"
          >
            {name}
          </span>
          <span className="tw:col-start-1 tw:row-start-1">{name}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The height of `Tabs`, in CSS pixels: the line of a tab's name, the tab's `tw:py-1.5`, and the
 * `tw:p-1` around the tabs.
 */
export const TABS_HEIGHT = 20 + 12 + 8;

/**
 * The style of a tab's view. Both views stay drawn in the same place, and the hidden one is
 * invisible, so that switching tabs keeps open menus and scrolling. One fades into the other as the
 * highlight slides to the new tab. Give the hidden view the class `tw:invisible`.
 */
export function getTabPanelStyle(
  shown: boolean,
  reducedMotion: boolean,
): React.CSSProperties {
  return {
    opacity: shown ? 1 : 0,
    transition: reducedMotion ? undefined : getVisibilityTransition(shown),
  };
}
