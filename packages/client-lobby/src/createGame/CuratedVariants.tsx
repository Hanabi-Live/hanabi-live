// The menu of curated variants of Create Game, in a modal. "ModalHost.tsx" draws it.

import { getCardBackgroundCss } from "@hanabi-live/client-core/cardArt/suitGradient.ts";
import { NO_BREAK_SPACE } from "@hanabi-live/client-core/constants.ts";
import { ModalHeader } from "@hanabi-live/client-core/ModalHeader.tsx";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { getRecipeName } from "@hanabi-live/game";
import { useEffect, useRef } from "react";
import { MENU_ITEM_CLASS } from "../menuItemClass.ts";
import { SuitDot } from "./SuitDot.tsx";
import {
  getRecipeDeckSuits,
  getRecipeDescription,
  getRecipeSuit,
} from "./variantBuilder.ts";
import {
  CRITICAL_ICON,
  SCARCE_ICON,
  getFlagIcon,
} from "./variantDescriptions.ts";

/** The choice of the dropdown that opens the modal of curated variants, and the modal's title. */
export const CURATED_VARIANTS = "Other curated variants";

/** The icon of each curated variant that adds a rule, which marks it in the menu. */
export const RULE_ICONS: ReadonlyMap<string, string> = new Map([
  ["r-y-g-b-p_cb_nb", "fa-person-walking-with-cane"],
  ["r-y-g-b-p_cb", getFlagIcon("cb")],
  ["r-y-g-b-p_cowpig", getFlagIcon("cowpig")],
  ["r-y-g-b-p_duck", getFlagIcon("duck")],
  ["r-y-g-b-p_nb", getFlagIcon("nb")],
  ["r-y-g-b-p_oe", getFlagIcon("oe")],
  ["r-y-g-b-p_sudoku", getFlagIcon("sudoku")],
  ["r-y-g-b-p-t_1scarce", SCARCE_ICON],
  ["r-y-g-b-p-t_2crit", CRITICAL_ICON],
  ["r-y-g-b-p-t_3crit", CRITICAL_ICON],
  ["r-y-g-b-p-t_4crit", CRITICAL_ICON],
  ["r-y-g-b-p-t_hole", getFlagIcon("hole")],
  ["r-y-g-b-p-t_updown", getFlagIcon("updown")],
  ["r-y-g-b-p.rev", "fa-arrow-down-9-1"],
]);

/** The columns of groups of variants, which wrap on a narrow screen. Each column is a section. */
export const VARIANT_GROUPS_CLASS =
  "tw:flex tw:flex-wrap tw:gap-x-[1em] tw:gap-y-[1.25em] tw:[&>section]:flex-auto";

/**
 * The curated variants, in a modal. Each group has its own column, and the columns wrap on a narrow
 * screen. No Variant is not here, because the dropdown has it. A suit's variants show the suit's
 * color, and the current variant has the row highlight, which does not change the width of its
 * name. Each variant's tooltip says what the variant adds to a game without a variant.
 */
export function CuratedVariants({
  currentRecipe,
  onPick,
}: {
  readonly currentRecipe: string;
  readonly onPick: (recipe: string) => void;
}): React.JSX.Element {
  const navRef = useRef<HTMLElement>(null);

  // The focus starts on the current variant, if the menu has it. Otherwise, it starts on the menu,
  // so that no other variant looks chosen.
  useEffect(() => {
    const nav = navRef.current!;
    (nav.querySelector<HTMLElement>("button[data-current]") ?? nav).focus();
  }, []);

  return (
    <nav
      aria-label={CURATED_VARIANTS}
      className="tw:w-max tw:max-w-full tw:outline-none"
      ref={navRef}
      tabIndex={-1}
    >
      <ModalHeader heading={CURATED_VARIANTS} />
      <div className={`tw:mt-[0.5em] ${VARIANT_GROUPS_CLASS}`}>
        {CURATED_VARIANT_GROUPS.map(({ label, recipes, showSuitColor }) =>
          label === undefined ? null : (
            <section key={label}>
              <GroupHeading label={label} />
              <VariantList
                currentRecipe={currentRecipe}
                onPick={onPick}
                swatches={showSuitColor}
                variants={recipes.map((recipe) => ({
                  recipe,
                  name: getRecipeName(recipe),
                }))}
              />
            </section>
          ),
        )}
      </div>
    </nav>
  );
}

/**
 * The name of a group of variants. A group without a name keeps the space of one, so that its rows
 * line up with the rows of the groups beside it.
 */
export function GroupHeading({
  label,
}: {
  readonly label: string | undefined;
}): React.JSX.Element {
  return (
    <h3
      aria-hidden={label === undefined ? true : undefined}
      className="tw:m-0 tw:mb-[0.25em] tw:px-[0.5em] tw:text-[0.9em] tw:font-normal tw:text-text-label"
    >
      {label ?? NO_BREAK_SPACE}
    </h3>
  );
}

/**
 * A list of variants, each a button that picks it. A list with `swatches` marks each variant with
 * the color of its suit. The variant with `currentRecipe` has the row highlight. A variant with
 * `numGames` shows it at the end of its row.
 */
export function VariantList({
  currentRecipe,
  onPick,
  swatches,
  variants,
}: {
  readonly currentRecipe?: string;
  readonly onPick: (recipe: string) => void;
  readonly swatches: boolean;
  readonly variants: ReadonlyArray<{
    readonly recipe: string;
    readonly name: string;
    readonly numGames?: number;
  }>;
}): React.JSX.Element {
  return (
    <ul className="tw:m-0 tw:list-none tw:p-0">
      {variants.map(({ recipe, name, numGames }) => {
        const current = recipe === currentRecipe;
        const suit = swatches ? getRecipeSuit(recipe) : undefined;
        return (
          <li key={recipe}>
            <button
              aria-current={current ? "true" : undefined}
              aria-label={
                numGames === undefined
                  ? name
                  : `${name}, ${numGames.toLocaleString()} games`
              }
              className={`${MENU_ITEM_CLASS} tw:gap-[0.5em] tw:px-[0.5em] tw:py-[0.15em] tw:leading-snug ${current ? "tw:bg-(--row-hover-bg)" : "tw:bg-transparent"}`}
              data-current={current ? "" : undefined}
              onClick={() => {
                onPick(recipe);
              }}
              // A tap picks the variant, so it does not open the tooltip.
              ref={tooltipRefHtml(getTooltip(recipe, name), {
                tapOpens: false,
              })}
              type="button"
            >
              {!swatches && <Marker recipe={recipe} />}
              {swatches && <SuitDot size="tw:size-[0.75em]" suit={suit} />}
              {name}
              {numGames !== undefined && (
                <span className="tw:ml-auto tw:pl-[1.5em] tw:tabular-nums">
                  {numGames.toLocaleString()}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What marks a variant of a group without suit colors: the icon of its rule, or else the colors of
 * its deck, such as for a themed set. Each kind has a fixed width, so that the names line up.
 */
function Marker({ recipe }: { readonly recipe: string }) {
  const icon = RULE_ICONS.get(recipe);
  if (icon !== undefined) {
    return (
      <i
        aria-hidden
        className={`fas ${icon} fa-fw tw:shrink-0 tw:text-[0.85em] tw:text-text-label`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="tw:flex tw:h-[0.75em] tw:w-[1.8em] tw:shrink-0 tw:overflow-hidden tw:rounded-[3px] tw:border tw:border-solid tw:border-black/40"
    >
      {getRecipeDeckSuits(recipe).map((suit) => (
        <span
          className="tw:flex-1"
          key={suit.name}
          style={{ background: getCardBackgroundCss(suit) }}
        />
      ))}
    </span>
  );
}

/** The tooltip of a variant: its name, then a line for each part that it adds. */
function getTooltip(recipe: string, name: string): string {
  return [name, ...getRecipeDescription(recipe)]
    .map((line, i) =>
      i === 0 ? `<strong>${escapeHtml(line)}</strong>` : escapeHtml(line),
    )
    .join("<br>");
}
