// The table of the max scores that players are missing in the curated variants.

import { getCuratedLabel } from "@hanabi-live/client-core/curatedVariants.ts";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import type { publicPageTableSchema } from "@hanabi-live/data";
import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { ReadonlyMap } from "complete-common";
import type * as z from "zod";
import { MissingScoresFilters } from "./MissingScoresFilters.tsx";

type PublicPageTable = z.infer<typeof publicPageTableSchema>;
type MissingScoresTable = Extract<PublicPageTable, { type: "missingScores" }>;
type MissingScore = MissingScoresTable["rows"][number];
type ScoreModifierOption = NonNullable<MissingScore["modifier"]>;

/** The name of each option that keeps a score from counting as a normal one. */
const MODIFIER_NAMES = {
  allOrNothing: "All or Nothing",
  deckPlays: "Bottom-Deck Blind Plays",
  emptyClues: "Empty Clues",
  oneExtraCard: "One Extra Card",
  oneLessCard: "One Less Card",
} as const satisfies Record<ScoreModifierOption, string>;

/** A cross that explains which option kept a score from counting as a normal one. */
export function ModifierIcon({
  modifier,
}: {
  readonly modifier: ScoreModifierOption;
}): React.JSX.Element {
  return (
    <i
      className="fas fa-xmark score-modifier red"
      ref={tooltipRefHtml(
        `This score is not legitimate since the <strong>${MODIFIER_NAMES[modifier]}</strong> option was used.`,
        { instant: true },
      )}
    />
  );
}

/** A cell without a score. */
const NONE = "\u{2013}";

/**
 * The curated variants in which the players have no max score with this number of players, in the
 * groups of the "Best scores" tab of a profile. A group without a missing score is left out.
 */
export function MissingScoresTable({
  table,
}: {
  readonly table: MissingScoresTable;
}): React.JSX.Element {
  const sent = new ReadonlyMap(table.rows.map((row) => [row.recipe, row]));
  const groups = CURATED_VARIANT_GROUPS.map(({ label, recipes }) => ({
    label,
    rows: recipes.flatMap((recipe) => sent.get(recipe) ?? []),
  })).filter(({ rows }) => rows.length > 0);
  const numPlayers = table.rows[0]?.numPlayers;

  return (
    <>
      <MissingScoresFilters filters={table.filters} />
      {groups.length === 0 ? (
        <p className="tw:text-center">
          The players have a max score in every curated variant.
        </p>
      ) : (
        <table className="tw:mx-auto tw:w-full tw:max-w-[42em] tw:border-collapse tw:text-left">
          <thead>
            <tr>
              <th className="tw:px-2 tw:pb-2 tw:align-bottom tw:text-[0.9em] tw:font-semibold">
                Variant
              </th>
              <th
                className="tw:w-[7em] tw:px-1 tw:pb-2 tw:text-center tw:align-bottom tw:text-[0.9em] tw:font-semibold"
                scope="col"
              >
                Best score
                {numPlayers !== undefined && (
                  <span className="tw:block tw:text-[0.8em] tw:font-normal tw:text-text-label">
                    {numPlayers}p
                  </span>
                )}
              </th>
            </tr>
          </thead>
          {groups.map(({ label, rows }) => (
            <tbody key={label ?? "top"}>
              {label !== undefined && (
                <tr>
                  <th
                    className="tw:px-2 tw:pt-4 tw:pb-1 tw:text-[0.85em] tw:font-semibold tw:text-text-label"
                    colSpan={2}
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
                    {getCuratedLabel(
                      row.variantName,
                      rows.map(({ variantName }) => variantName),
                    )}
                  </th>
                  <td className="tw:px-1 tw:py-1 tw:text-center tw:whitespace-nowrap tw:tabular-nums">
                    {row.score ?? NONE} / {row.maxScore}
                    {row.modifier !== undefined && (
                      <>
                        {" "}
                        <ModifierIcon modifier={row.modifier} />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
    </>
  );
}
