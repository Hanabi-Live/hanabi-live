// The menu of curated variants of Create Game, in a modal. "ModalHost.tsx" draws it.

import { ModalHeader } from "@hanabi-live/client-core/ModalHeader.tsx";
import { tooltipRefHtml } from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { getRecipeName } from "@hanabi-live/game";
import { useEffect, useRef } from "react";
import {
  getRecipeDescription,
  getRecipeSuit,
  getRecipeSuits,
  getSuitBackground,
} from "./variantBuilder.ts";

/** The choice of the dropdown that opens the modal of curated variants, and the modal's title. */
export const CURATED_VARIANTS = "Other curated variants";

/** The icon of each curated variant that adds a rule, which marks it in the menu. */
export const RULE_ICONS: ReadonlyMap<string, string> = new Map([
  ["r-y-g-b-p_cb_nb", "fa-person-walking-with-cane"],
  ["r-y-g-b-p_cb", "fa-eye-slash"],
  ["r-y-g-b-p_cowpig", "fa-cow"],
  ["r-y-g-b-p_duck", "fa-dove"],
  ["r-y-g-b-p_nb", "fa-eye-low-vision"],
  ["r-y-g-b-p_oe", "fa-divide"],
  ["r-y-g-b-p_sudoku", "fa-table-cells"],
  ["r-y-g-b-p-t_1scarce", "fa-battery-quarter"],
  ["r-y-g-b-p-t_2crit", "fa-triangle-exclamation"],
  ["r-y-g-b-p-t_3crit", "fa-triangle-exclamation"],
  ["r-y-g-b-p-t_4crit", "fa-triangle-exclamation"],
  ["r-y-g-b-p-t_hole", "fa-circle-dot"],
  ["r-y-g-b-p-t_updown", "fa-arrows-up-down"],
  ["r-y-g-b-p.rev", "fa-arrow-down-9-1"],
]);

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
      className="tw:w-[80em] tw:max-w-full tw:outline-none"
      ref={navRef}
      tabIndex={-1}
    >
      <ModalHeader heading={CURATED_VARIANTS} />
      <div className="tw:mt-[0.5em] tw:grid tw:grid-cols-[repeat(auto-fit,minmax(10.5em,1fr))] tw:gap-x-[1em] tw:gap-y-[1.25em]">
        {CURATED_VARIANT_GROUPS.map(({ label, recipes, showSuitColor }) =>
          label === undefined ? null : (
            <section key={label}>
              <h3 className="tw:m-0 tw:mb-[0.25em] tw:px-[0.5em] tw:text-[0.9em] tw:font-normal tw:text-text-label">
                {label}
              </h3>
              <CuratedList
                currentRecipe={currentRecipe}
                onPick={onPick}
                recipes={recipes}
                swatches={showSuitColor}
              />
            </section>
          ),
        )}
      </div>
    </nav>
  );
}

function CuratedList({
  currentRecipe,
  onPick,
  recipes,
  swatches,
}: {
  readonly currentRecipe: string;
  readonly onPick: (recipe: string) => void;
  readonly recipes: readonly string[];
  readonly swatches: boolean;
}) {
  return (
    <ul className="tw:m-0 tw:list-none tw:p-0">
      {recipes.map((recipe) => {
        const current = recipe === currentRecipe;
        const name = getRecipeName(recipe);
        const suit = swatches ? getRecipeSuit(recipe) : undefined;
        return (
          <li key={recipe}>
            <button
              aria-current={current ? "true" : undefined}
              aria-label={name}
              className={`tw:flex tw:w-full tw:cursor-pointer tw:items-center tw:gap-[0.5em] tw:rounded-[3px] tw:border-none tw:px-[0.5em] tw:py-[0.15em] tw:text-left tw:leading-snug tw:[font-family:inherit] tw:[font-size:inherit] tw:text-(--text) tw:hover:bg-(--row-hover-bg) tw:hover:text-(--menu-hover-text) tw:[font-weight:inherit] ${current ? "tw:bg-(--row-hover-bg)" : "tw:bg-transparent"}`}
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
              {swatches
                && (suit === undefined ? (
                  // A variant without a suit, such as Deceptive-Ones, has an outlined dot with a
                  // mark, so that its name lines up with the others and the dot does not look
                  // missing.
                  <span
                    aria-hidden
                    className="tw:flex tw:size-[0.75em] tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:border tw:border-solid tw:border-current tw:opacity-70"
                  >
                    <span className="tw:text-[0.6em] tw:leading-none tw:font-bold">
                      ?
                    </span>
                  </span>
                ) : (
                  <span
                    aria-hidden
                    className="tw:block tw:size-[0.75em] tw:shrink-0 tw:rounded-full tw:border tw:border-solid tw:border-black/40"
                    style={{ background: getSuitBackground(suit) }}
                  />
                ))}
              {name}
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
      {getRecipeSuits(recipe).map((suit) => (
        <span
          className="tw:flex-1"
          key={suit.name}
          style={{ background: getSuitBackground(suit) }}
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
