import { useReducedMotion } from "@hanabi-live/client-core/fade.ts";
import { FadeInLabel } from "@hanabi-live/client-core/FadeLayer.tsx";
import type { ServerEventData } from "@hanabi-live/data";
import {
  END_GAME_MENU,
  endNow,
  getVoteDetail,
  getVoteLabel,
  setVote,
} from "../terminationVotes.ts";
import {
  LitMenuButton,
  Menu,
  MenuDetailItem,
  MenuHeading,
  useMenu,
} from "./Menu.tsx";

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
      <LitMenuButton
        lit={voted}
        litClass="tw:bg-critical/20 tw:ring-2 tw:ring-critical tw:group-hover/layer:bg-critical/30"
        onClick={toggle}
        open={open}
      >
        <i aria-hidden="true" className="fas fa-skull" />
        <FadeInLabel
          label={voted ? "Voted to end" : "End game"}
          reducedMotion={reducedMotion}
        />
      </LitMenuButton>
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
