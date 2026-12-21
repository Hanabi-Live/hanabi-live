import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeLayer,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import { SpectatorsIcon } from "@hanabi-live/client-core/SpectatorsIcon.tsx";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import type { PlayerIndex } from "@hanabi-live/game";
import { Menu, MENU_BUTTON_CLASS, MenuCaret, useMenu } from "./Menu.tsx";
import {
  BOTTOM_BAR_BUTTON_CLASS,
  MENU_ICON_ITEM_CLASS,
  MENU_LABEL_CLASS,
} from "./surfaces.ts";

const VIEW_AS_TOOLTIP =
  "Watch the game from a player's seat, as that player sees it.";

/**
 * A menu to view the game from a player's seat, for anyone who does not play in it (see
 * "viewAs.ts"). In an ongoing game, a spectator who views it from a seat "shadows" that player, and
 * the button stands out, so that they can see whose seat they watch from and how to leave it.
 */
export function ViewAsMenu({
  playerNames,
  viewedSeat,
  finished,
  onViewAs,
}: {
  readonly playerNames: readonly string[];
  /** The seat that the viewer watches from, if any. */
  readonly viewedSeat: PlayerIndex | undefined;
  /** Whether the game is a replay, where a seat does not stand out as shadowing. */
  readonly finished: boolean;
  readonly onViewAs: (playerIndex: PlayerIndex | undefined) => void;
}): React.JSX.Element {
  const { open, toggle, close, containerRef } = useMenu();

  const viewedName =
    viewedSeat === undefined ? undefined : playerNames[viewedSeat];
  const shadowing = !finished && viewedName !== undefined;
  const reducedMotion = useReducedMotion();

  function choose(playerIndex: PlayerIndex | undefined) {
    close();
    onViewAs(playerIndex);
  }

  return (
    <div className="tw:relative tw:max-w-full tw:min-w-0" ref={containerRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={
          viewedName === undefined ? undefined : `Viewing as ${viewedName}`
        }
        className={`${BOTTOM_BAR_BUTTON_CLASS} ${MENU_BUTTON_CLASS} tw:max-w-full tw:min-w-0 tw:bg-transparent ${FADE_LAYER_PARENT_CLASS}`}
        onClick={toggle}
        // The tooltip would cover the open menu, so it closes when the menu opens.
        ref={tooltipRef(open ? undefined : VIEW_AS_TOOLTIP)}
        type="button"
      >
        {/* The button's color is two layers that fade into each other (see `FadeLayer`). */}
        <FadeLayer
          className="tw:bg-button-translucent tw:group-hover/layer:bg-button-translucent-hover"
          reducedMotion={reducedMotion}
          shown={!shadowing}
        />
        <FadeLayer
          className="tw:bg-white/20 tw:ring-2 tw:ring-game-text tw:group-hover/layer:bg-white/30"
          reducedMotion={reducedMotion}
          shown={shadowing}
        />
        <SpectatorsIcon />
        {/* The eyes say what the name is for, so that a long name has room. A name that is still
            too long gets smaller text, so that the bar along the bottom keeps one row. */}
        <span className="tw:flex tw:max-w-16 tw:min-w-0">
          <FitText text={viewedName ?? "View as"} />
        </span>
        <MenuCaret open={open} />
      </button>
      {open && (
        <Menu align="right" className="tw:min-w-52">
          <span className={MENU_LABEL_CLASS}>View the game as</span>
          {playerNames.map((name, i) => {
            const playerIndex = i as PlayerIndex;
            return (
              <ViewChoice
                current={playerIndex === viewedSeat}
                key={name}
                label={name}
                onChoose={() => {
                  choose(playerIndex);
                }}
              />
            );
          })}
          <span className="tw:mx-1 tw:h-px tw:bg-game-line" />
          <ViewChoice
            current={viewedSeat === undefined}
            label={shadowing ? "Stop: watch as a spectator" : "A spectator"}
            onChoose={() => {
              choose(undefined);
            }}
          />
        </Menu>
      )}
    </div>
  );
}

/**
 * A view in the menu, with a check mark on the current one. The current view cannot be chosen
 * again, so it lies flat.
 */
function ViewChoice({
  label,
  current,
  onChoose,
}: {
  readonly label: string;
  readonly current: boolean;
  readonly onChoose: () => void;
}): React.JSX.Element {
  return (
    <button
      aria-checked={current}
      className={MENU_ICON_ITEM_CLASS}
      disabled={current}
      onClick={onChoose}
      role="menuitemradio"
      type="button"
    >
      <i
        aria-hidden="true"
        className={`fas fa-check tw:w-3.5 tw:text-game-text ${current ? "" : "tw:invisible"}`}
      />
      {label}
    </button>
  );
}
