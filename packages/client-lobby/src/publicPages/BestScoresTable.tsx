// A player's best scores in the curated variants, with each number of players from 2 to 5. A max
// score stands out, so that a player sees at a glance which variants they have mastered.

import { PATH } from "@hanabi-live/client-core/constants.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import type { publicPageTableSchema } from "@hanabi-live/data";
import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { VALID_NUM_PLAYERS } from "@hanabi-live/game";
import { ReadonlyMap } from "complete-common";
import type * as z from "zod";

type PublicPageTable = z.infer<typeof publicPageTableSchema>;
type BestScores = Extract<PublicPageTable, { type: "bestScores" }>;
type VariantBestScores = BestScores["rows"][number];

/** A cell without a score. */
const NONE = "\u{2013}";

interface Row {
  readonly recipe: string;
  readonly name: string;
  readonly maxScore: number;
  readonly scores: ReadonlyMap<number, VariantBestScores["scores"][number]>;
}

/**
 * The rows of a group. The server sends a row for each curated variant, including one that no table
 * has used yet, such as Critical Twos.
 */
function getRows(
  recipes: readonly string[],
  sent: ReadonlyMap<string, VariantBestScores>,
): readonly Row[] {
  return recipes.flatMap((recipe): Row[] => {
    const row = sent.get(recipe);
    if (row === undefined) {
      return [];
    }
    return [
      {
        recipe,
        name: row.variantName,
        maxScore: row.maxScore,
        scores: new ReadonlyMap(
          row.scores.map((score) => [score.numPlayers, score]),
        ),
      },
    ];
  });
}

/** Whether a score is a max score. */
function isMax(
  score: VariantBestScores["scores"][number] | undefined,
  maxScore: number,
): boolean {
  return score !== undefined && score.score === maxScore;
}

function ScoreCell({
  maxScore,
  score,
}: {
  readonly maxScore: number;
  readonly score: VariantBestScores["scores"][number] | undefined;
}): React.JSX.Element {
  if (score === undefined) {
    return <span className="tw:text-text-label">{NONE}</span>;
  }
  const max = isMax(score, maxScore);
  const className = max
    ? "tw:inline-block tw:min-w-[2.2em] tw:rounded-full tw:bg-green tw:px-1.5 tw:font-semibold tw:text-text-on-accent"
    : "";
  // The count has only the games that ended normally, but a best score can come from any game, such
  // as a strikeout. A count of 0 next to a score would look wrong, so it is left out.
  const games = score.numGames === 1 ? "game" : "games";
  const hasGames = score.numGames > 0;
  const tooltip = hasGames
    ? `<strong>${score.score}</strong> of ${maxScore}, in <strong>${score.numGames}</strong> ${games}.`
    : `<strong>${score.score}</strong> of ${maxScore}.`;
  return (
    <span className="tw:inline-flex tw:flex-col tw:items-center tw:leading-tight">
      {/* The link keeps the look of the score, so that the table stays calm. The tooltip and the
          underline on hover show that it opens the game. */}
      <a
        className={`${className} tw:no-underline tw:hover:underline ${max ? "" : "tw:text-inherit"}`}
        href={`${PATH.REPLAY}/${score.gameId}`}
        ref={tooltipRefHtml(
          `${tooltip} Click to show game <strong>${score.gameId}</strong> (the first game with this score).`,
        )}
      >
        {score.score}
      </a>
      {hasGames && (
        <span className="tw:text-[0.75em] tw:text-text-label">
          {score.numGames} {games}
        </span>
      )}
    </span>
  );
}

export function BestScoresTable({
  table,
}: {
  readonly table: BestScores;
}): React.JSX.Element {
  const sent = new ReadonlyMap(table.rows.map((row) => [row.recipe, row]));
  const groups = CURATED_VARIANT_GROUPS.map(({ label, recipes }) => ({
    label,
    rows: getRows(recipes, sent),
  }));
  const allRows = groups.flatMap(({ rows }) => rows);

  return (
    <table className="tw:mx-auto tw:w-full tw:max-w-[42em] tw:border-collapse tw:text-left">
      <thead>
        <tr>
          <th className="tw:px-2 tw:pb-2 tw:align-bottom tw:text-[0.9em] tw:font-semibold">
            Variant
          </th>
          {VALID_NUM_PLAYERS.map((numPlayers) => {
            const maxScores = allRows.filter((row) =>
              isMax(row.scores.get(numPlayers), row.maxScore),
            ).length;
            return (
              <th
                className="tw:w-[4.5em] tw:px-1 tw:pb-2 tw:text-center tw:align-bottom tw:text-[0.9em] tw:font-semibold"
                key={numPlayers}
                scope="col"
              >
                <span className="tw:block">{numPlayers}p</span>
                <span
                  className="tw:block tw:text-[0.8em] tw:font-normal tw:whitespace-nowrap tw:text-text-label tw:tabular-nums"
                  ref={tooltipRefHtml(
                    `Max scores with <strong>${numPlayers}</strong> players: <strong>${maxScores}</strong> of ${allRows.length}`,
                  )}
                >
                  {maxScores}/{allRows.length}
                </span>
              </th>
            );
          })}
        </tr>
      </thead>
      {groups.map(({ label, rows }) => (
        <tbody key={label ?? "top"}>
          {label !== undefined && (
            <tr>
              <th
                className="tw:px-2 tw:pt-4 tw:pb-1 tw:text-[0.85em] tw:font-semibold tw:text-text-label"
                colSpan={VALID_NUM_PLAYERS.length + 1}
                scope="colgroup"
              >
                {label}
              </th>
            </tr>
          )}
          {rows.map((row) => (
            <tr className="tw:border-t tw:border-border" key={row.recipe}>
              {/* The site's stylesheet shrinks a table's header cells. */}
              <th
                className="tw:px-2 tw:py-1 tw:text-[1em] tw:font-normal"
                scope="row"
              >
                {row.name}
              </th>
              {VALID_NUM_PLAYERS.map((numPlayers) => (
                <td
                  className="tw:px-1 tw:py-1 tw:text-center tw:tabular-nums"
                  key={numPlayers}
                >
                  <ScoreCell
                    maxScore={row.maxScore}
                    score={row.scores.get(numPlayers)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
