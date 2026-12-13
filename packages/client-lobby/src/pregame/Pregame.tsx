// The lobby area that shows the players and options of the table that we are at, before its game
// starts.

import { FitText } from "@hanabi-live/client-core/FitText.tsx";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { SpectatorsIcon } from "@hanabi-live/client-core/SpectatorsIcon.tsx";
import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { HAND_CARD_BACK_STYLE } from "@hanabi-live/client-core/cardBack.ts";
import { H_GROUP_LEVEL_URL_PREFIX } from "@hanabi-live/client-core/constants.ts";
import {
  FADE_IN_CLASS,
  getFadeStyle,
  useReducedMotion,
} from "@hanabi-live/client-core/fade.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import {
  formatEfficiency,
  formatPace,
} from "@hanabi-live/client-core/statFormat.ts";
import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import { selectTable } from "@hanabi-live/client-core/tablesSlice.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import {
  selectHGroupLevel,
  selectIsBot,
} from "@hanabi-live/client-core/usersSlice.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { TableId } from "@hanabi-live/data";
import type { GameOptions, NumPlayers, PlayerIndex } from "@hanabi-live/game";
import {
  MIN_PLAYERS,
  getCardsPerHand,
  getEndGameLength,
  getMinEfficiency,
  getStartingDeckSize,
  getStartingPace,
  getVariantByRecipe,
} from "@hanabi-live/game";
import { useEffect, useState } from "react";
import { OptionIcon } from "../OptionIcon.tsx";
import { SHADOW_NAME, UN_SHADOW_NAME } from "../cursorClasses.ts";
import { getOptionDescriptions } from "../optionDescriptions.ts";
import { sendTableRequest } from "../tables/tableActions.ts";
import { BotIcon } from "../users/BotIcon.tsx";
import type { Game } from "./pregameSlice.ts";

/** What a player's statistics show for a player count that they have not played. */
const NO_SCORE = "\u{2013}";

const PASSWORD_DESCRIPTION = {
  icon: "fas fa-key",
  tooltip: "This is a password-protected game.",
} as const;

type Player = Game["players"][number];

/**
 * The icons that start the rows of the header. They are as wide as the spectators icon, so that the
 * text after each icon lines up.
 */
const HEADER_ICON_CLASS = "tw:mr-[0.4em] tw:w-[1.115em]";
type BestScores = Readonly<Player["stats"]["variant"]["bestScores"]>;

export function Pregame(): React.JSX.Element | undefined {
  const game = useAppSelector((state) => state.pregame.game);
  const username = useAppSelector((state) => state.session.username);
  const table = useAppSelector((state) =>
    game === undefined ? undefined : selectTable(state, game.tableId),
  );
  const reducedMotion = useReducedMotion();
  const returnedTableId = useAppSelector(
    (state) => state.pregame.returnedTableId,
  );
  // The people who are at the table when we join it show at once, with the table. The people who
  // come after them fade in, and so does our own seat, to show that we took it. When we go back to
  // a seat that we already had, it shows at once. Nothing fades until the first drawing of a table
  // is done.
  const shownTableId = game?.tableId;
  const [fadingTableId, setFadingTableId] = useState<TableId>();
  useEffect(() => {
    setFadingTableId(shownTableId);
  }, [shownTableId]);
  if (game === undefined) {
    return undefined;
  }

  const fadeStyle = getFadeStyle(
    reducedMotion || shownTableId !== fadingTableId,
  );

  const isSpectator = game.players.every(
    (player) => player.username !== username,
  );
  const spectators = table?.spectators ?? [];
  const shadowingPlayerIndex = spectators.find(
    (spectator) => spectator.username === username,
  )?.shadowingPlayerIndex;
  const optionDescriptions = getOptionDescriptions(game.settings);
  const hasOptions = game.passwordProtected || optionDescriptions.length > 0;

  const variant = getVariantByRecipe(game.settings.options.variantRecipe);
  const cardsPerHand = getCardsPerHand({
    ...game.settings.options,
    numPlayers: game.settings.maxPlayers,
  });
  // A lone player sees the numbers of the smallest game.
  const numPlayers = Math.max(game.players.length, MIN_PLAYERS) as NumPlayers;
  const numOpenSeats = Math.max(
    game.settings.maxPlayers - game.players.length,
    0,
  );

  return (
    <div className="tw:flex tw:min-h-0 tw:flex-auto tw:flex-col">
      <header className="tw:mb-4 tw:flex-none">
        <h3
          className="tw:m-0 tw:text-[1.4em] tw:leading-tight tw:font-bold"
          id="lobby-pregame-name"
        >
          {game.settings.name}
        </h3>
        <div className="tw:mt-1 tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-5 tw:gap-y-1 tw:text-text-label">
          <span id="lobby-pregame-variant">
            <i
              className={`fas fa-palette tw:text-center ${HEADER_ICON_CLASS}`}
              ref={tooltipRef("Variant")}
            />
            {variant.name}
          </span>
          <StartingStats
            numPlayers={numPlayers}
            options={game.settings.options}
          />
          {hasOptions && (
            <ul
              className="tw:m-0 tw:list-none tw:p-0"
              id="lobby-pregame-options"
            >
              {game.passwordProtected && (
                <OptionIcon description={PASSWORD_DESCRIPTION} />
              )}
              {optionDescriptions.map((description) => (
                <OptionIcon description={description} key={description.name} />
              ))}
            </ul>
          )}
        </div>
        {/*
          The row keeps its height with no spectators, so that the seats do not
          move when one joins.
        */}
        <div className="tw:mt-2 tw:flex tw:min-h-[1.75em] tw:items-center tw:text-text-label">
          {spectators.length > 0 && (
            <>
              <span
                className={`tw:inline-flex tw:self-stretch tw:items-center ${FADE_IN_CLASS}`}
                ref={tooltipRef("Spectators")}
                style={fadeStyle}
              >
                <SpectatorsIcon className={HEADER_ICON_CLASS} />
              </span>
              <ul
                className="tw:m-0 tw:flex tw:list-none tw:flex-wrap tw:gap-1.5 tw:p-0"
                id="lobby-pregame-spectators"
              >
                {spectators.map((spectator) => (
                  <SpectatorChip
                    fadeStyle={fadeStyle}
                    key={spectator.username}
                    name={spectator.username}
                    shadowedName={
                      spectator.shadowingPlayerIndex === undefined
                        ? undefined
                        : table?.playerNames[spectator.shadowingPlayerIndex]
                    }
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </header>
      {/* Every row is as tall as the tallest card, so that the open seats look the same. One column
          on a phone has no rows to match. The padding holds a seat while it pops past its size, so
          that no scroll bar shows, and the margin keeps the seats in place. */}
      <div className="tw:-m-1 tw:min-h-0 tw:flex-auto tw:overflow-y-auto tw:p-1">
        <ol className="tw:m-0 tw:grid tw:list-none tw:auto-rows-fr tw:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] tw:gap-2 tw:p-0 tw:narrow-410:auto-rows-auto">
          {game.players.map((player, i) => (
            <PlayerBox
              fadeStyle={
                player.username === username
                  ? getFadeStyle(
                      reducedMotion || game.tableId === returnedTableId,
                    )
                  : fadeStyle
              }
              isSpectator={isSpectator}
              key={player.username}
              maxScore={variant.maxScore}
              numPlayers={numPlayers}
              player={player}
              playerIndex={i as PlayerIndex}
              shadowed={shadowingPlayerIndex === i}
            />
          ))}
          {Array.from({ length: numOpenSeats }, (_, i) => i).map((i) => (
            <OpenSeat
              cardsPerHand={cardsPerHand}
              key={`open-seat-${i}`}
              seat={game.players.length + i + 1}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The pace and the required efficiency that the game would start with. */
function StartingStats({
  numPlayers,
  options,
}: {
  readonly numPlayers: NumPlayers;
  readonly options: GameOptions;
}) {
  const variant = getVariantByRecipe(options.variantRecipe);
  const fullOptions = {
    ...options,
    numPlayers,
  };
  const cardsPerHand = getCardsPerHand(fullOptions);
  const deckSize = getStartingDeckSize(numPlayers, cardsPerHand, variant);
  if (deckSize <= 0) {
    // The deck is too small to deal to this many players, so there is no game to describe.
    return undefined;
  }

  const endGameLength = getEndGameLength(fullOptions);
  const pace = getStartingPace(deckSize, variant.maxScore, endGameLength);
  // No clue has been given yet, so the future required efficiency is the minimum one.
  const efficiency = getMinEfficiency(
    numPlayers,
    endGameLength,
    variant,
    cardsPerHand,
  );

  return (
    <span className="tw:tabular-nums" id="lobby-pregame-starting-stats">
      {numPlayers}p:{" "}
      <span
        ref={tooltipRefHtml(
          `Starting pace with <strong>${numPlayers}</strong> players`,
        )}
      >
        {formatPace(pace, false, variant.allOrNothing)}
      </span>
      ,{" "}
      <span
        ref={tooltipRefHtml(
          `Future required efficiency with <strong>${numPlayers}</strong> players`,
        )}
      >
        {formatEfficiency(efficiency)}
      </span>
    </span>
  );
}

/**
 * A player who joins pops into their seat: the card grows a little past its size and settles. The
 * "Reduced motion" setting leaves out the pop and the fade.
 */
const JOIN_CLASS =
  "tw:transition-[opacity,scale] tw:ease-[cubic-bezier(0.34,1.56,0.64,1)] tw:starting:scale-90 tw:starting:opacity-0";

function PlayerBox({
  fadeStyle,
  isSpectator,
  maxScore,
  numPlayers,
  player,
  playerIndex,
  shadowed,
}: {
  readonly fadeStyle: React.CSSProperties;
  readonly isSpectator: boolean;
  readonly maxScore: number;
  readonly numPlayers: number;
  readonly player: Player;
  readonly playerIndex: PlayerIndex;
  readonly shadowed: boolean;
}) {
  const variantStats = player.stats.variant;

  return (
    <li
      className={[
        "tw:flex tw:flex-col tw:rounded-[5px] tw:border tw:border-solid tw:border-border tw:bg-surface-panel tw:p-[0.8em]",
        JOIN_CLASS,
        player.present ? "" : "tw:opacity-60",
      ].join(" ")}
      id={`lobby-pregame-player-${playerIndex + 1}`}
      style={fadeStyle}
    >
      {/* The level goes on its own line under the name, so that every card looks the same, however
          long the name is. */}
      <div className="tw:mb-2 tw:grid tw:grid-cols-[auto_minmax(0,1fr)] tw:items-center tw:gap-x-2 tw:gap-y-1 tw:text-[1.15em]">
        <SeatNumber seat={playerIndex + 1} />
        {/* A long name gets smaller to fit on one line. */}
        <p className="tw:m-0 tw:flex tw:min-w-0 tw:items-center tw:gap-x-2">
          <strong className="tw:flex tw:min-w-0">
            {isSpectator ? (
              <ShadowName
                name={player.username}
                playerIndex={playerIndex}
                shadowed={shadowed}
              />
            ) : (
              <FitText text={<Name name={player.username} />} />
            )}
          </strong>
          <PlayerBotIcon name={player.username} />
          {!player.present && (
            <span className="tw:flex-none tw:text-[0.8em] tw:text-text-label">
              Away
            </span>
          )}
        </p>
        <HGroupLevelBadge name={player.username} />
      </div>
      {/* The stats sit at the bottom, so that they line up with those of a card that has no level. */}
      <div className="tw:mt-auto">
        <StatRow label="Games" value={player.stats.numGames} />
        <StatRow label="This variant" value={variantStats.numGames} />
        <BestScoreRow
          bestScores={variantStats.bestScores}
          maxScore={maxScore}
          numPlayers={numPlayers}
        />
      </div>
    </li>
  );
}

/**
 * The number of a seat: a token in a well. It does not show the turn order, because the server
 * shuffles the seats when the game starts.
 */
function SeatNumber({ seat }: { readonly seat: number }) {
  return (
    <span className="tw:inline-flex tw:size-[1.6em] tw:flex-none tw:items-center tw:justify-center tw:rounded-full tw:border tw:border-solid tw:border-border tw:bg-surface-sunken tw:text-[0.8em] tw:font-bold tw:tabular-nums">
      {seat}
    </span>
  );
}

/**
 * A spectator, as a chip on the rail of the table. A spectator who views the game as a player
 * carries that player's name in a smaller chip.
 */
function SpectatorChip({
  fadeStyle,
  name,
  shadowedName,
}: {
  readonly fadeStyle: React.CSSProperties;
  readonly name: string;
  readonly shadowedName: string | undefined;
}) {
  return (
    <li
      className={[
        "tw:inline-flex tw:items-center tw:gap-[0.4em] tw:rounded-full tw:border tw:border-solid tw:border-border tw:bg-surface-sunken",
        "tw:py-[0.15em] tw:leading-[1.3]",
        shadowedName === undefined
          ? "tw:px-[0.7em]"
          : "tw:pr-[0.2em] tw:pl-[0.7em]",
        FADE_IN_CLASS,
      ].join(" ")}
      style={fadeStyle}
    >
      <Name name={name} />
      {shadowedName !== undefined && (
        <span
          className="tw:rounded-full tw:border tw:border-solid tw:border-border tw:px-[0.6em] tw:text-[0.8em]"
          ref={tooltipRefHtml(
            `<strong>${escapeHtml(name)}</strong> views the game as <strong>${escapeHtml(shadowedName)}</strong>.`,
          )}
        >
          {shadowedName}
        </span>
      )}
    </li>
  );
}

/** How far each card of a hand turns from the next one, in degrees. */
const HAND_FAN_STEP_DEGREES = 8;

/** The width of a card in the hand of an open seat, in ems. */
const OPEN_SEAT_CARD_WIDTH_EM = 1.9;

/**
 * A seat that no one sits in yet: an empty well, with a hand of cards that waits face down for its
 * player. The cards look like the cards of a hand in a game that show their back.
 */
function OpenSeat({
  cardsPerHand,
  seat,
}: {
  readonly cardsPerHand: number;
  readonly seat: number;
}) {
  return (
    <li className="tw:flex tw:min-h-[3em] tw:flex-col tw:items-center tw:justify-center tw:gap-2 tw:rounded-[5px] tw:border tw:border-dashed tw:border-border tw:bg-surface-sunken tw:p-[0.8em] tw:text-text-label">
      <div className="tw:flex tw:h-[3.2em] tw:items-end tw:justify-center">
        {Array.from({ length: cardsPerHand }, (_, i) => i).map((i) => (
          <span
            className="tw:-mx-[0.35em] tw:block tw:origin-[50%_120%] tw:shadow-[0_3px_8px_rgb(0_0_0/35%)] tw:ring-1 tw:ring-black/45"
            key={i}
            style={{
              ...HAND_CARD_BACK_STYLE,
              width: `${OPEN_SEAT_CARD_WIDTH_EM}em`,
              height: `${OPEN_SEAT_CARD_WIDTH_EM * CARD_HEIGHT_PER_WIDTH}em`,
              borderRadius: `${OPEN_SEAT_CARD_WIDTH_EM * CARD_CORNER_PER_WIDTH}em`,
              rotate: `${(i - (cardsPerHand - 1) / 2) * HAND_FAN_STEP_DEGREES}deg`,
            }}
          />
        ))}
      </div>
      <span className="tw:flex tw:items-center tw:gap-2">
        <SeatNumber seat={seat} />
        Open seat
      </span>
    </li>
  );
}

function StatRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: React.ReactNode;
}) {
  return (
    <div className="tw:flex tw:gap-2">
      <div className="tw:flex-1 tw:text-text-label">{label}</div>
      <div className="tw:text-right">{value}</div>
    </div>
  );
}

/** The player's best score on the variant at the player count that the table shows. */
function BestScoreRow({
  bestScores,
  maxScore,
  numPlayers,
}: {
  readonly bestScores: BestScores;
  readonly maxScore: number;
  readonly numPlayers: number;
}) {
  const best = bestScoreAt(bestScores, numPlayers);
  const perfect = best !== undefined && best.score === maxScore;

  return (
    <div className="tw:flex tw:gap-2">
      <div className="tw:flex-1 tw:text-text-label">
        Best score ({numPlayers}p)
      </div>
      <div
        className={[
          "tw:text-right",
          perfect ? "tw:font-bold tw:text-green-text" : "",
        ].join(" ")}
      >
        {best === undefined ? NO_SCORE : best.score}
      </div>
    </div>
  );
}

function bestScoreAt(
  bestScores: BestScores,
  numPlayers: number,
): BestScores[number] | undefined {
  return bestScores.find((bestScore) => bestScore.numPlayers === numPlayers);
}

/** A user's name, in the color that shows whether they are us or our friend. */
function Name({ name }: { readonly name: string }) {
  const className = useNameClassName(name);
  return <span className={className}>{name}</span>;
}

/**
 * The name of a player, for a spectator: clicking on it shadows the player, which shows their cards
 * as they see them. Clicking on the player that we shadow stops shadowing them.
 */
function ShadowName({
  name,
  playerIndex,
  shadowed,
}: {
  readonly name: string;
  readonly playerIndex: PlayerIndex;
  readonly shadowed: boolean;
}) {
  const nameClassName = useNameClassName(name);
  const shadowClassName = shadowed ? UN_SHADOW_NAME : SHADOW_NAME;
  // The name does not dim while the server answers, since it is text more than a button.
  const tableRequestSent = useAppSelector(
    (state) => state.pregame.tableRequestSent,
  );
  return (
    <button
      className={[
        "tw:flex tw:min-w-0 tw:cursor-pointer tw:items-center tw:border-0 tw:bg-transparent tw:p-0 tw:[font:inherit] tw:text-inherit tw:disabled:cursor-default tw:disabled:hover:cursor-default",
        shadowClassName,
        nameClassName ?? "",
      ].join(" ")}
      disabled={tableRequestSent}
      onClick={(event) => {
        event.stopPropagation();
        changeShadow(shadowed ? undefined : playerIndex);
      }}
      type="button"
    >
      <FitText text={name} />
      {shadowed && <SpectatorsIcon className="tw:ml-[0.3em] tw:flex-none" />}
    </button>
  );
}

function useNameClassName(name: string): string | undefined {
  const isUs = useAppSelector((state) => state.session.username === name);
  const isFriend = useAppSelector((state) =>
    state.session.friends.includes(name),
  );
  if (isUs) {
    return "tw:text-name-me";
  }
  return isFriend ? "tw:text-friend" : undefined;
}

/** A link to the highest H-Group level that an online player chose, if they chose one. */
function PlayerBotIcon({ name }: { readonly name: string }) {
  const isBot = useAppSelector((state) => selectIsBot(state, name));
  return isBot ? (
    <BotIcon className="tw:flex-none tw:text-[0.9em]" />
  ) : undefined;
}

function HGroupLevelBadge({ name }: { readonly name: string }) {
  const level = useAppSelector((state) => selectHGroupLevel(state, name));

  if (level === undefined) {
    return undefined;
  }

  return (
    <a
      className={[
        "tw:col-start-2 tw:justify-self-start tw:rounded-[1em] tw:border tw:border-solid tw:border-current",
        "tw:px-[0.6em] tw:py-[0.1em] tw:text-[0.8em] tw:leading-[1.3] tw:font-normal",
        "tw:whitespace-nowrap tw:text-inherit tw:no-underline tw:hover:underline",
      ].join(" ")}
      href={`${H_GROUP_LEVEL_URL_PREFIX}${level}`}
      ref={tooltipRefHtml(
        `This player wants to play with H-Group conventions up to level <strong>${level}</strong>.`,
      )}
      rel="noopener noreferrer"
      target="_blank"
    >
      Level {level}
    </a>
  );
}

/**
 * Changes the player that we shadow, or stops shadowing when the index is `undefined`. The names
 * are disabled until the server answers, like the pregame's other buttons that send a table
 * request.
 */
function changeShadow(shadowingPlayerIndex: PlayerIndex | undefined) {
  const tableId = getJoinedTableId();
  sendTableRequest((onReply) => {
    globals.connection.send(
      "tableSpectate",
      {
        tableId,
        shadowingPlayerIndex,
      },
      onReply,
    );
  });
}
