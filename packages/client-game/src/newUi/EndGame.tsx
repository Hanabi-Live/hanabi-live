import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import {
  FADE_LAYER_PARENT_CLASS,
  FadeInLabel,
  FadeLayer,
} from "@hanabi-live/client-core/FadeLayer.tsx";
import type { ServerEventData } from "@hanabi-live/data";
import {
  END_GAME_MENU,
  endNow,
  getVoteDetail,
  getVoteLabel,
  setVote,
} from "../terminationVotes.ts";
import {
  Menu,
  MENU_BUTTON_CLASS,
  MenuCaret,
  MenuDetailItem,
  MenuHeading,
  useMenu,
} from "./Menu.tsx";
import { BOTTOM_BAR_BUTTON_CLASS } from "./surfaces.ts";

/** Our own vote to end the game. The server does not tell us how the others voted. */
type Votes = Omit<ServerEventData["votes"], "tableId">;

/**
 * The button that ends the game early, for the players of an ongoing game. Its menu casts (or takes
 * back) a vote to end the game, or ends it for everyone right away. Ending it now is the red choice
 * inside the menu, so that one click by mistake cannot end the game.
 */
export function EndGameMenu({
  votes,
  numPlayers,
}: {
  readonly votes: Votes | undefined;
  readonly numPlayers: number;
}): React.JSX.Element {
  const { open, toggle, close, containerRef } = useMenu();

  const voted = votes?.voted === true;
  const reducedMotion = useReducedMotion();

  return (
    <div className="tw:relative" ref={containerRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className={`${BOTTOM_BAR_BUTTON_CLASS} ${MENU_BUTTON_CLASS} tw:bg-transparent ${FADE_LAYER_PARENT_CLASS}`}
        onClick={toggle}
        type="button"
      >
        {/* The button's color is two layers that fade into each other (see `FadeLayer`). */}
        <FadeLayer
          className="tw:bg-button-translucent tw:group-hover/layer:bg-button-translucent-hover"
          reducedMotion={reducedMotion}
          shown={!voted}
        />
        <FadeLayer
          className="tw:bg-critical/20 tw:ring-2 tw:ring-critical tw:group-hover/layer:bg-critical/30"
          reducedMotion={reducedMotion}
          shown={voted}
        />
        <i aria-hidden="true" className="fas fa-skull" />
        <FadeInLabel
          label={voted ? "Voted to end" : "End game"}
          reducedMotion={reducedMotion}
        />
        <MenuCaret open={open} />
      </button>
      {open && (
        <Menu align="right" className="tw:w-64">
          <MenuHeading
            detail={END_GAME_MENU.titleDetail}
            label={END_GAME_MENU.title}
          />
          <MenuDetailItem
            detail={
              votes === undefined
                ? undefined
                : getVoteDetail(votes.numVotesNeeded, numPlayers)
            }
            label={getVoteLabel(voted)}
            onClick={() => {
              close();
              setVote(!voted);
            }}
          />
          <MenuDetailItem
            colorClass="tw:bg-critical tw:text-white tw:hover:brightness-110"
            detail={END_GAME_MENU.endNowDetail}
            detailColorClass="tw:text-white/85"
            label={END_GAME_MENU.endNow}
            onClick={() => {
              close();
              endNow();
            }}
          />
        </Menu>
      )}
    </div>
  );
}
