// What the bar along the bottom of the screen, or the status panel, shows for a game.

import {
  EFFICIENCY_DECIMAL_PLACES,
  formatEfficiency,
  formatPace,
} from "@hanabi-live/client-core/statFormat.ts";
import type { GameState, Variant } from "@hanabi-live/game";
import { backToLobby } from "../backToLobby.ts";
import {
  getCardsGottenByNotes,
  getEfficiencyStats,
  getMaxTurns,
  getMaxTurnsTooltip,
  isLowScorePhase,
} from "../efficiency.ts";
import { askForEfficiency } from "../efficiencyModifier.ts";
import { getGameInfoTooltip } from "../gameInfoTooltip.ts";
import { getPaceRiskColor } from "../paceRiskColor.ts";
import * as replay from "../replay.ts";
import type { State } from "../types/State.ts";
import { canChooseSeat, getViewedSeat, viewAs } from "../viewAs.ts";
import { EndGameMenu } from "./EndGame.tsx";
import type { GameProgressValues } from "./GameProgress.tsx";
import { PlayAgain } from "./PlayAgain.tsx";
import { hasReplayControls, ReplayControls } from "./ReplayControls.tsx";
import { StatusStrip } from "./StatusStrip.tsx";
import { ViewAsMenu } from "./ViewAsMenu.tsx";
import { toggleReplay } from "./screenActions.ts";
import { getScreenMode } from "./screenMode.ts";
import { isScoreHidden } from "./screenView.ts";

/** The turn, the score, and how far into the game they are, on the turn that shows. */
export function getGameProgress(
  state: State,
  visibleState: GameState,
  variant: Variant,
  hGroupConventions: boolean,
): GameProgressValues {
  const { metadata } = state;
  const scoreHidden = isScoreHidden(state, variant);

  return {
    // The replay controls have no turn, so the turn says how far into the game it is. A
    // spoiler-free replay hides how long the game lasts.
    lastTurn:
      (state.replay.segment !== undefined || state.finished)
      && state.replay.hypothetical === undefined
      && state.replay.shared?.spoilerFree !== true
        ? state.ongoingGame.turn.turnNum + 1
        : undefined,
    lowScorePhase:
      !scoreHidden
      && hGroupConventions
      && isLowScorePhase(visibleState.score, variant.suits.length),
    // In "Throw It in a Hole" variants, the players cannot see the score, so they see how many
    // cards they played instead, as on the classic screen.
    maxScore: scoreHidden ? undefined : visibleState.stats.maxScore,
    numSuits: variant.suits.length,
    onTurnClick: replay.promptTurn,
    score: scoreHidden
      ? visibleState.stats.numAttemptedCardsPlayed
      : visibleState.score,
    scoreLabel: scoreHidden ? "Plays" : "Score",
    turn: visibleState.turn.turnNum + 1,
    turnTooltip: getMaxTurnsTooltip(
      getMaxTurns(
        visibleState.stats,
        visibleState.score,
        visibleState.turn.turnNum,
        visibleState.turn.endTurnNum,
        metadata.options.numPlayers,
        variant.allOrNothing,
        visibleState.turn.currentPlayerIndex === undefined,
      ),
      visibleState.turn.turnNum,
    ),
  };
}

type StatusStripProps = React.ComponentProps<typeof StatusStrip>;

/** Draws the status strip from the state of the game. */
export function GameStatusStrip({
  progress,
  chatButton,
  phoneLayout,
  panel,
  clueLog,
  logTab,
  onLogTab,
  state,
  visibleState,
  variant,
  settings,
  votes,
  editingCards,
  onToggleEditCards,
}: Pick<
  StatusStripProps,
  | "chatButton"
  | "clueLog"
  | "logTab"
  | "onLogTab"
  | "panel"
  | "phoneLayout"
  | "progress"
> & {
  readonly state: State;
  /** The game on the turn that shows. */
  readonly visibleState: GameState;
  readonly variant: Variant;
  readonly settings: {
    readonly colorblindMode: boolean;
    readonly hGroupConventions: boolean;
  };
  readonly votes: React.ComponentProps<typeof EndGameMenu>["votes"];
  readonly editingCards: boolean;
  readonly onToggleEditCards: () => void;
}): React.JSX.Element {
  const { ongoingGame, metadata } = state;
  const inReplay = state.replay.segment !== undefined;
  const efficiencyStats = getEfficiencyStats(
    visibleState.stats,
    state.notes.efficiencyModifier,
    getCardsGottenByNotes(state),
  );

  return (
    <StatusStrip
      chatButton={chatButton}
      clueLog={clueLog}
      colorblindMode={settings.colorblindMode}
      efficiencyModified={efficiencyStats.modified}
      efficiencyStats={efficiencyStats}
      futureEfficiency={formatEfficiency(efficiencyStats.futureEfficiency)}
      getGameInfoTooltip={getGameInfoTooltip}
      hardVariant={metadata.hardVariant && settings.hGroupConventions}
      logTab={logTab}
      minEfficiency={metadata.minEfficiency.toFixed(EFFICIENCY_DECIMAL_PLACES)}
      mode={getScreenMode(state)}
      onEfficiencyClick={askForEfficiency}
      onLobby={backToLobby}
      onLogTab={onLogTab}
      pace={formatPace(
        visibleState.stats.pace,
        visibleState.stats.finalRoundEffectivelyStarted,
        variant.allOrNothing,
      )}
      // As on the classic screen, the pace takes a color by how risky it would be to discard,
      // except when it shows no number.
      paceColor={
        visibleState.stats.pace === undefined
        || visibleState.stats.finalRoundEffectivelyStarted
        || variant.allOrNothing
          ? undefined
          : getPaceRiskColor(visibleState.stats.paceRisk)
      }
      panel={panel}
      phoneLayout={phoneLayout}
      progress={progress}
      // In a replay, its controls are in the bar along the bottom, so that the hands keep most of
      // the height of the screen.
      replayControls={
        hasReplayControls(state) ? (
          <ReplayControls
            editingCards={editingCards}
            onToggleEditCards={onToggleEditCards}
            state={state}
          />
        ) : undefined
      }
      replayToggle={
        state.finished
          ? undefined
          : {
              inReplay,
              currentName:
                ongoingGame.turn.currentPlayerIndex === undefined
                  ? undefined
                  : metadata.playerNames[ongoingGame.turn.currentPlayerIndex],
              ourTurn:
                state.playing
                && ongoingGame.turn.currentPlayerIndex
                  === metadata.ourPlayerIndex,
              onToggle: toggleReplay,
            }
      }
      tableMenu={
        state.playing && !state.finished ? (
          <EndGameMenu numPlayers={metadata.options.numPlayers} votes={votes} />
        ) : (
          state.replay.shared?.canPlayAgain === true && (
            <PlayAgain
              ourUsername={metadata.ourUsername}
              playerNames={metadata.playerNames}
              shared={state.replay.shared}
            />
          )
        )
      }
      variantName={variant.name}
      viewAsMenu={
        canChooseSeat() && (
          <ViewAsMenu
            finished={state.finished}
            onViewAs={viewAs}
            playerNames={metadata.playerNames}
            viewedSeat={getViewedSeat()}
          />
        )
      }
    />
  );
}
