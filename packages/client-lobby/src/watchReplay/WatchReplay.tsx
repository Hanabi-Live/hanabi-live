// The "Watch a Specific Replay" page. It starts with what was used last time.

import { LOCAL_STORAGE_KEY } from "@hanabi-live/client-core/constants.ts";
import {
  FADE_IN_CLASS,
  getFadeStyle,
  useReducedMotion,
  useRevealClassName,
} from "@hanabi-live/client-core/fade.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { setReplayHypothetical } from "@hanabi-live/client-core/replayHypothetical.ts";
import {
  WaitingLabel,
  getWaitingButtonClass,
} from "@hanabi-live/client-core/WaitingCard.tsx";
import { parseIntSafe } from "complete-common";
import { useEffect, useRef, useState } from "react";
import { CheckedInput } from "../CheckedInput.tsx";
import { HelpLink } from "../createGame/CreateGame.tsx";
import { getGameIdError } from "../createGameForm.ts";
import type { GameJson } from "../gameJson.ts";
import { parseGameJson } from "../gameJson.ts";
import { HELP } from "../help.ts";
import * as lobbyPage from "../lobbyPage.ts";
import { PageTitle } from "../PageTitle.tsx";
import { replayVisibility } from "../replayVisibility.ts";
import { Segmented } from "../Segmented.tsx";

export function show(): void {
  lobbyPage.show("watchReplay");
}

export function WatchReplay(): React.JSX.Element {
  type Visibility = "solo" | "shared";
  type Source = "id" | "json";
  const [source, setSource] = useState<Source>(() =>
    localStorage.getItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_SOURCE) === "json"
      ? "json"
      : "id",
  );
  const [gameId, setGameId] = useState(
    () => localStorage.getItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_ID) ?? "",
  );
  const [json, setJson] = useState(
    () => localStorage.getItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_JSON) ?? "",
  );
  const [visibility, setVisibility] = useState<Visibility>(() =>
    localStorage.getItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_VISIBILITY) === "shared"
      ? "shared"
      : "solo",
  );
  const [spoilerFree, setSpoilerFree] = useState(
    () =>
      localStorage.getItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_SPOILER_FREE)
      === "true",
  );
  const [error, setError] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const fadeStyle = getFadeStyle(useReducedMotion());
  const sharedRowClass = useRevealClassName(visibility === "shared");
  const gameIdRef = useRef<HTMLInputElement>(null);
  // An empty ID is not wrong yet, so it gets no error until it is typed.
  const idError =
    source === "id" && gameId.trim() !== ""
      ? getGameIdError(gameId.trim())
      : undefined;
  const jsonRef = useRef<HTMLTextAreaElement>(null);

  // Select the field of the source, so that typing replaces what was used last time.
  useEffect(() => {
    (source === "id" ? gameIdRef : jsonRef).current!.select();
  }, [source]);

  function submit() {
    if (waiting) {
      return;
    }

    localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_SOURCE, source);
    setError(undefined);

    let replay:
      { type: "saved"; gameId: number } | { type: "imported"; game: GameJson };
    if (source === "id") {
      // The field explains an invalid ID itself, so only point to it.
      const id =
        idError === undefined ? parseIntSafe(gameId.trim()) : undefined;
      if (id === undefined) {
        gameIdRef.current!.focus();
        return;
      }
      localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_ID, gameId);
      replay = {
        type: "saved",
        gameId: id,
      };
    } else {
      const parsed = parseGameJson(json);
      if ("error" in parsed) {
        setError(parsed.error);
        return;
      }
      localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_JSON, json);
      replay = {
        type: "imported",
        game: parsed.gameJson,
      };
    }

    localStorage.setItem(LOCAL_STORAGE_KEY.WATCH_REPLAY_VISIBILITY, visibility);
    localStorage.setItem(
      LOCAL_STORAGE_KEY.WATCH_REPLAY_SPOILER_FREE,
      spoilerFree.toString(),
    );

    // The game screen starts the game's hypothetical, if it has one, when the replay loads.
    setReplayHypothetical(replay.type === "imported" ? replay.game : undefined);

    // The page stays open until the game screen replaces it. Closing it now would show the lobby
    // until then.
    setWaiting(true);
    globals.connection.send(
      "replayCreate",
      {
        source: replay,
        // Only shared replays can be spoiler-free reviews.
        visibility: replayVisibility(visibility === "shared", { spoilerFree }),
      },
      (reply) => {
        setWaiting(false);
        if (!reply.ok) {
          setReplayHypothetical(undefined);
        }
      },
    );
  }

  // Enter in a field of the form submits it. A menu in a tooltip is outside of the form, so Enter
  // there does not.
  return (
    <form
      className="tw:contents"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <PageTitle>Watch a Specific Replay</PageTitle>

      <div className="lobby-group">
        <h3>Replay</h3>
        <ul className="lobby-rows">
          <li className="lobby-row">
            <span className="lobby-row-text">
              <i className="fas fa-database fa-fw" />
              Source
            </span>
            <Segmented
              name="replay-source"
              onChange={setSource}
              options={[
                ["id", "Database ID"],
                ["json", "JSON Data"],
              ]}
              value={source}
            />
          </li>
          {source === "id" ? (
            <li className="lobby-row">
              <label htmlFor="replay-id">
                <i className="fas fa-fingerprint fa-fw" />
                ID
              </label>
              <CheckedInput
                autoComplete="off"
                error={idError}
                id="replay-id"
                inputMode="numeric"
                onChange={setGameId}
                placeholder="Game ID"
                ref={gameIdRef}
                value={gameId}
              />
            </li>
          ) : (
            // A pasted game is too long for one line, so its box goes below its description.
            <li className="lobby-row tw:flex-col tw:items-stretch tw:gap-2">
              <div className="lobby-row-label">
                <label htmlFor="replay-json">
                  <i className="fas fa-table fa-fw" />
                  JSON
                </label>
                <HelpLink help={HELP.jsonGames} />
              </div>
              <textarea
                className="tw:min-h-[9em] tw:resize-y"
                id="replay-json"
                onChange={(event) => {
                  setJson(event.target.value);
                }}
                // Enter adds a line here, so a modifier is needed to submit.
                onKeyDown={(event) => {
                  if (
                    event.key !== "Enter"
                    || (!event.ctrlKey && !event.metaKey)
                  ) {
                    return;
                  }

                  event.preventDefault();
                  submit();
                }}
                placeholder="Paste the game's JSON data (Ctrl+Enter to watch)"
                ref={jsonRef}
                value={json}
              />
            </li>
          )}
        </ul>
      </div>

      <div className="lobby-group">
        <h3>Viewing</h3>
        <ul className="lobby-rows">
          <li className="lobby-row">
            <span className="lobby-row-text">
              <i className="fas fa-share-nodes fa-fw" />
              Visibility
            </span>
            <Segmented
              name="replay-visibility"
              onChange={setVisibility}
              options={[
                ["solo", "Solo"],
                ["shared", "Shared"],
              ]}
              value={visibility}
            />
          </li>
          <li className={`lobby-row ${sharedRowClass}`} style={fadeStyle}>
            <div className="lobby-row-label">
              <label htmlFor="replay-spoiler-free">
                <i className="fas fa-eye-slash fa-fw" />
                Spoiler-free review
              </label>
              <HelpLink help={HELP.spoilerFree} />
            </div>
            <span className="lobby-row-checkbox">
              <input
                checked={spoilerFree}
                id="replay-spoiler-free"
                onChange={(event) => {
                  setSpoilerFree(event.target.checked);
                }}
                type="checkbox"
              />
              <label htmlFor="replay-spoiler-free" />
            </span>
          </li>
        </ul>
      </div>

      {error !== undefined && (
        <p
          className={`tw:mx-0 tw:mt-4 tw:mb-0 tw:text-(--error) ${FADE_IN_CLASS}`}
          // A new error fades in again.
          key={error}
          style={fadeStyle}
        >
          {error}
        </p>
      )}

      <button
        aria-busy={waiting}
        aria-disabled={waiting}
        className={`button fit primary tw:mt-6 ${getWaitingButtonClass(waiting)}`}
        id="replay-submit"
        type="submit"
      >
        <WaitingLabel waiting={waiting} waitingText="Opening...">
          Watch
        </WaitingLabel>
      </button>
    </form>
  );
}
