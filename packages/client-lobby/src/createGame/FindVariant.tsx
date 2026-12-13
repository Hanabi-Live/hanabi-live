// The variants that "/findvariant" offers, in a modal. "ModalHost.tsx" draws it.

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { ModalHeader } from "@hanabi-live/client-core/ModalHeader.tsx";
import { ModalButton } from "@hanabi-live/client-core/ModalParts.tsx";
import { closeModals } from "@hanabi-live/client-core/modals.ts";
import type { ServerEventData } from "@hanabi-live/data";
import { CURATED_VARIANT_GROUPS } from "@hanabi-live/data";

import { VariantList } from "./CuratedVariants.tsx";

/** The modal's title. */
const FIND_VARIANT = "Find a variant";

type VariantChoices = ServerEventData["variantChoices"];
type VariantChoice = VariantChoices["variants"][number];

interface Group {
  readonly label: string | undefined;
  readonly swatches: boolean;
  readonly variants: readonly VariantChoice[];
}

/**
 * The variants that "/findvariant" offers, with a button that picks a random one. A pick by the
 * owner of a table that has not started sets its variant. Anyone else suggests the variant in the
 * chat. The curated variants are in the groups and columns of the menu of curated variants.
 */
export function FindVariant({
  choices,
}: {
  readonly choices: VariantChoices;
}): React.JSX.Element {
  function pick(recipe: string | undefined) {
    globals.connection.send("tableVariantPick", {
      tableId: choices.tableId,
      ...(recipe !== undefined && { recipe }),
    });
    closeModals();
  }

  return (
    <nav aria-label={FIND_VARIANT} className="tw:w-max tw:max-w-full">
      <ModalHeader heading={FIND_VARIANT} />
      <p className="tw:m-0 tw:max-w-[36em]">
        {getDescription(choices)}{" "}
        {choices.selects
          ? "Pick one to make it the variant of this table."
          : "Pick one to suggest it in the chat."}
      </p>
      <div className="tw:mt-[0.75em]">
        <ModalButton
          autoFocus
          onClick={() => {
            pick(undefined);
          }}
          variant="primary"
        >
          <i className="fas fa-dice" /> Random
        </ModalButton>
      </div>
      <div className="tw:mt-[0.75em] tw:flex tw:flex-wrap tw:gap-x-[1em] tw:gap-y-[1.25em]">
        {getGroups(choices).map(({ label, swatches, variants }) => (
          <section className="tw:flex-auto" key={label ?? ""}>
            {/* Beside the curated groups, a list without a heading keeps the space of one, so that
            its rows line up with theirs. */}
            {choices.kind === "curated" && (
              <h3
                aria-hidden={label === undefined}
                className="tw:m-0 tw:mb-[0.25em] tw:px-[0.5em] tw:text-[0.9em] tw:font-normal tw:text-text-label"
              >
                {label ?? "\u{A0}"}
              </h3>
            )}
            {choices.kind === "popular" && (
              <div
                aria-hidden
                className="tw:flex tw:justify-between tw:gap-[1.5em] tw:border-0 tw:border-b tw:border-solid tw:border-border tw:px-[0.5em] tw:pb-[0.25em] tw:mb-[0.25em] tw:text-[0.9em] tw:text-text-label"
              >
                <span>Variant</span>
                <span>Games</span>
              </div>
            )}
            <VariantList
              onPick={pick}
              swatches={swatches}
              variants={variants}
            />
          </section>
        ))}
      </div>
    </nav>
  );
}

/** What the offered variants are. */
function getDescription({ kind, numPlayers }: VariantChoices): string {
  const allCurated = `Everyone here has the ${numPlayers}-player max score in every curated variant.`;
  switch (kind) {
    case "curated": {
      return `No one here has the ${numPlayers}-player max score in these curated variants.`;
    }

    case "achievement": {
      return `${allCurated} Everyone here needs these variants for an achievement.`;
    }

    case "popular": {
      return `${allCurated} These are the most played variants in which no one here has the ${numPlayers}-player max score.`;
    }
  }
}

/** The curated variants in the groups of the curated menu, or else one list without a heading. */
function getGroups({ kind, variants }: VariantChoices): readonly Group[] {
  if (kind !== "curated") {
    return [
      {
        label: undefined,
        swatches: false,
        variants,
      },
    ];
  }

  const byRecipe = new Map(
    variants.map((variant) => [variant.recipe, variant]),
  );
  return CURATED_VARIANT_GROUPS.map(({ label, recipes, showSuitColor }) => ({
    label,
    swatches: showSuitColor,
    variants: recipes
      .map((recipe) => byRecipe.get(recipe))
      .filter((variant) => variant !== undefined),
  })).filter((group) => group.variants.length > 0);
}
