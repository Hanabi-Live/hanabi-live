// The filters of the shared missing scores page. They are query parameters, which keeps the URL
// shareable, so the page reloads to apply them.

import {
  getFadeStyle,
  useRevealClassName,
} from "@hanabi-live/client-core/fade.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import type { publicPageTableSchema } from "@hanabi-live/data";
import { useState } from "react";
import type * as z from "zod";

type Filters = Extract<
  z.infer<typeof publicPageTableSchema>,
  { type: "missingScores" }
>["filters"];

/**
 * The page can leave out some of its players, such as a player who will not play. For example,
 * "/shared-missing-scores/3/Alice/Bob/Cathy?excludePlayers=Cathy".
 */
export function MissingScoresFilters({
  filters,
}: {
  readonly filters: Filters;
}): React.JSX.Element {
  const [open, setOpen] = useState(filters.active);
  const filtersClass = useRevealClassName(open);
  const [included, setIncluded] = useState(
    () => new Set(filters.players.flatMap((p) => (p.excluded ? [] : p.name))),
  );
  const [problem, setProblem] = useState<string>();

  function apply(event: React.FormEvent) {
    event.preventDefault();
    if (included.size === 0) {
      setProblem("At least one player must be included.");
      return;
    }

    const params = new URLSearchParams();
    const excluded = filters.players
      .filter((player) => !included.has(player.name))
      .map((player) => player.name)
      .join(",");
    if (excluded !== "") {
      params.set("excludePlayers", excluded);
    }
    const search = params.toString();
    globalThis.location.assign(
      globalThis.location.pathname + (search === "" ? "" : `?${search}`),
    );
  }

  return (
    <>
      <div className="tw:mb-4 tw:text-right">
        <button
          aria-controls="advanced-filters"
          aria-expanded={open}
          aria-label="Advanced filters"
          className={`button small${filters.active ? " primary" : ""}`}
          id="advanced-filters-toggle"
          onClick={() => {
            setOpen(!open);
          }}
          ref={tooltipRef("Advanced filters")}
          type="button"
        >
          {filters.active ? (
            <>
              <i className="fas fa-gear icon-label" />
              Filters active
            </>
          ) : (
            <i className="fas fa-gear" />
          )}
        </button>
      </div>

      {/* The wrapper grows and shrinks, and the space below the form grows and shrinks with it. */}
      <div
        className={`${filtersClass} ${open ? "tw:flow-root" : ""}`}
        // A public page reads the setting once, from the browser's cache (see
        // "reducedMotionCache.ts").
        style={getFadeStyle(store.getState().session.settings.reducedMotion)}
      >
        <form
          className="tw:mb-8 tw:rounded-[var(--radius)] tw:border tw:border-border tw:p-6"
          id="advanced-filters"
          onSubmit={apply}
        >
          <div className="row gtr-uniform">
            <div className="col-12">
              <strong>Players included in the calculation</strong>
              <ul className="horizontal tw:mt-2 tw:mr-0 tw:mb-0 tw:ml-0">
                {filters.players.map((player, index) => (
                  <li className="tw:mr-6" key={player.name}>
                    <input
                      checked={included.has(player.name)}
                      id={`include-player-${index}`}
                      onChange={(event) => {
                        const next = new Set(included);
                        if (event.target.checked) {
                          next.add(player.name);
                        } else {
                          next.delete(player.name);
                        }
                        setIncluded(next);
                      }}
                      type="checkbox"
                    />
                    <label htmlFor={`include-player-${index}`}>
                      {player.name}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <div className="col-12">
              <p className="red" hidden={problem === undefined} role="alert">
                {problem}
              </p>
              <ul className="actions">
                <li>
                  <input className="primary" type="submit" value="Apply" />
                </li>
                <li>
                  <input
                    onClick={() => {
                      globalThis.location.assign(globalThis.location.pathname);
                    }}
                    type="button"
                    value="Reset"
                  />
                </li>
              </ul>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
