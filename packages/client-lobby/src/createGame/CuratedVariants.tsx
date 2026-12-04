// The menu of curated variants of Create Game, in a modal. "ModalHost.tsx" draws it.

import { ModalHeader } from "@hanabi-live/client-core/ModalHeader.tsx";
import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";
import { getRecipeName } from "@hanabi-live/game";
import { useEffect, useRef } from "react";
import { getRecipeSuit, getSuitBackground } from "./variantBuilder.ts";

/** The choice of the dropdown that opens the modal of curated variants, and the modal's title. */
export const CURATED_VARIANTS = "Other curated variants";

/**
 * The curated variants, in a modal. Each group has its own column, and the columns wrap on a narrow
 * screen. No Variant is not here, because the dropdown has it. A suit's variants show the suit's
 * color, and the current variant has the row highlight, which does not change the width of its
 * name.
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
              type="button"
            >
              {/* A variant without a suit, such as Deceptive-Ones, keeps the dot's space, so that its
                  name lines up with the others. */}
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
