// The variant builder of Create Game: rows of suits and rules that a player turns on and off, and
// the deck of the variant that they make (see "DeckEditor.tsx").

import { globals } from "@hanabi-live/client-core/Globals.ts";
import { tooltipRef } from "@hanabi-live/client-core/tooltipRef.ts";
import { pluralize } from "@hanabi-live/client-core/utils.ts";
import type { Suit } from "@hanabi-live/game";
import {
  DEFAULT_CARD_RANKS,
  DEFAULT_VARIANT_RECIPE,
  getRankWord,
  getRecipeName,
  VALID_SUIT_INDEXES,
} from "@hanabi-live/game";
import { useEffect, useId, useRef, useState } from "react";
import { Deck, useDeckLayout } from "./DeckEditor.tsx";
import { SuitDot } from "./SuitDot.tsx";
import {
  dropUselessRules,
  getAbundantBlockReason,
  getCriticalRankBlockReason,
  getFlagBlockReason,
  getNumSuitsBlockReason,
  getScarceBlockReason,
  getSmallDeckBlockReason,
  getSpecialRankBlockReason,
  getSuitToggleBlockReason,
} from "./variantBlockReasons.ts";
import type {
  Choice,
  FlagPart,
  SpecialRankRule,
  SuitGroup,
  SuitPart,
} from "./variantBuilder.ts";
import {
  getChoice,
  getChosenVersion,
  getDeckVariant,
  getFlagTooltip,
  getIncompleteReason,
  getNumSuits,
  getParts,
  getRecipe,
  getSpecialRule,
  setNumSuits,
  setRankRule,
  toggleAbundantRank,
  toggleCriticalRank,
  toggleFlag,
  toggleScarceOnes,
  toggleSuit,
} from "./variantBuilder.ts";
import {
  ABUNDANT_ICON,
  CRITICAL_ICON,
  getAbundantDescription,
  getCriticalDescription,
  getSuitDescription,
  SCARCE_ICON,
  SCARCE_ONES_DESCRIPTION,
} from "./variantDescriptions.ts";

/** The groups of suits that the picker of colored suits shows, in order. */
const COLORED_SUIT_GROUPS = [
  {
    group: "ambiguous",
    label: "Ambiguous",
  },
  {
    group: "dualColor",
    label: "Dual-color",
  },
  {
    group: "ambiguousDualColor",
    label: "Ambiguous dual-color",
  },
  {
    group: "matryoshka",
    label: "Matryoshka",
  },
] as const satisfies ReadonlyArray<{
  readonly group: SuitGroup;
  readonly label: string;
}>;

/** The numbers of suits that a player can pick, from 1 to the most that a deck has. */
const NUM_SUITS_OPTIONS: readonly number[] = VALID_SUIT_INDEXES.map(
  (suitIndex) => suitIndex + 1,
);

export function VariantBuilder({
  onChange,
  onIncomplete,
  recipe: formRecipe,
}: {
  /** The chosen parts make a variant, by its recipe, which the form takes. */
  readonly onChange: (recipe: string) => void;
  /**
   * Why the chosen parts do not make a variant yet, such as a deck with an empty place, or
   * `undefined` when they do. The form keeps its last variant until then.
   */
  readonly onIncomplete: (reason: string | undefined) => void;
  /** The recipe of the variant that the form shows. */
  readonly recipe: string;
}): React.JSX.Element {
  const parts = getParts();
  const [choice, setChoice] = useState<Choice>(() => getChoice(formRecipe));
  const recipe = getRecipe(choice);

  // A variant that the player chose outside of the builder, such as from the curated menu, starts a
  // new choice. Only a new variant from outside the builder changes it, not a new choice.
  const [shownRecipe, setShownRecipe] = useState(formRecipe);
  if (formRecipe !== shownRecipe) {
    setShownRecipe(formRecipe);
    if (formRecipe !== recipe) {
      setChoice(getChoice(formRecipe));
    }
  }

  const incompleteReason = getIncompleteReason(choice);
  useEffect(() => {
    onIncomplete(incompleteReason);
  }, [incompleteReason, onIncomplete]);
  useEffect(
    () => () => {
      onIncomplete(undefined);
    },
    [onIncomplete],
  );

  function choose(changed: Choice) {
    const next = dropUselessRules(changed);
    setChoice(next);
    if (getIncompleteReason(next) === undefined) {
      onChange(getRecipe(next));
    }
  }

  const deck = getDeckVariant(choice, getRecipeName(recipe));
  const tableVariant = useTableVariant(
    incompleteReason === undefined ? recipe : undefined,
    deck.name,
  );
  const deckLayout = useDeckLayout();

  /** The chip of a suit, which adds the suit to the deck, or removes it. */
  function suitChip(part: SuitPart) {
    const { id, suit } = part;
    const pressed = getChosenVersion(choice, id) !== undefined;
    const next = toggleSuit(choice, id);
    return (
      <Chip
        disabledReason={getSuitToggleBlockReason(choice, part)}
        dot
        key={id}
        label={suit.displayName}
        onClick={() => {
          choose(next);
        }}
        pressed={pressed}
        suit={suit}
        tooltip={getSuitDescription(suit)}
      />
    );
  }

  const coloredSuits = parts.suits.filter(({ group }) =>
    COLORED_SUIT_GROUPS.some((colored) => colored.group === group),
  );
  return (
    <div className="tw:flex tw:w-full tw:flex-col tw:gap-[1.5em]">
      <Deck
        choice={choice}
        choose={choose}
        incompleteReason={incompleteReason}
        layout={deckLayout}
        onApply={
          tableVariant === undefined
            ? undefined
            : () => {
                choose(getChoice(tableVariant.recipe));
              }
        }
        onRecipe={(found) => {
          choose(getChoice(found));
        }}
        onReset={
          recipe === DEFAULT_VARIANT_RECIPE
            ? undefined
            : () => {
                choose(getChoice(DEFAULT_VARIANT_RECIPE));
              }
        }
        tableVariantName={tableVariant?.name}
        variant={deck}
      />

      <PartSection heading="Suits">
        <PartRow label="Total suits">
          {NUM_SUITS_OPTIONS.map((numSuits) => (
            <Chip
              disabledReason={getNumSuitsBlockReason(choice, numSuits)}
              key={numSuits}
              label={numSuits.toString()}
              name={`${numSuits} ${pluralize(numSuits, "suit")}`}
              onClick={() => {
                choose(setNumSuits(choice, numSuits));
              }}
              pressed={numSuits === getNumSuits(choice)}
            />
          ))}
        </PartRow>
        <PartRow label="Special">
          {parts.suits.filter(({ group }) => group === "special").map(suitChip)}
        </PartRow>
        <PartRow label="Colored">
          {/* The colored suits that the deck has show in the row, and the picker has them all. */}
          {coloredSuits
            .filter(({ id }) => getChosenVersion(choice, id) !== undefined)
            .map(suitChip)}
          <AddPicker label="Add" name="Add a colored suit">
            {COLORED_SUIT_GROUPS.map(({ group, label }) => (
              <PickerGroup key={group} label={label}>
                {coloredSuits
                  .filter((part) => part.group === group)
                  .map(suitChip)}
              </PickerGroup>
            ))}
          </AddPicker>
        </PartRow>
      </PartSection>

      <PartSection heading="Ranks">
        {DEFAULT_CARD_RANKS.map((rank) => (
          <RankRow
            choice={choice}
            choose={choose}
            key={rank}
            rank={rank}
            rules={parts.specialRanks}
          />
        ))}
      </PartSection>

      <PartSection heading="Rules">
        <FlagRow
          choice={choice}
          choose={choose}
          flags={parts.allClueFlags}
          label="All clues"
        />
        <FlagRow
          choice={choice}
          choose={choose}
          flags={parts.colorClueFlags}
          label="Color clues"
        />
        <FlagRow
          choice={choice}
          choose={choose}
          flags={parts.rankClueFlags}
          label="Rank clues"
        />
        <FlagRow
          choice={choice}
          choose={choose}
          flags={parts.playFlags}
          label="Play"
        />
        <FlagRow
          choice={choice}
          choose={choose}
          flags={parts.handFlags}
          label="Hand"
        />
      </PartSection>
    </div>
  );
}

/**
 * The rules of one rank: Critical, Abundant, and for the ones Scarce, which can go with a special
 * rule. Then the rank's special rule if it has one, and a picker of the special rules, such as Pink
 * or Deceptive.
 */
function RankRow({
  choice,
  choose,
  rank,
  rules,
}: {
  readonly choice: Choice;
  readonly choose: (next: Choice) => void;
  readonly rank: number;
  /** The special rank rules, such as Pink. */
  readonly rules: readonly SpecialRankRule[];
}) {
  const rankWord = getRankWord(rank);
  const rule = getSpecialRule(choice, rank);
  const scarce = choice.scarceOnes;
  const scarceChip = (
    <Chip
      disabledReason={scarce ? undefined : getScarceBlockReason(choice)}
      icon={SCARCE_ICON}
      key="scarce"
      label="Scarce"
      name="Scarce Ones"
      onClick={() => {
        choose(toggleScarceOnes(choice));
      }}
      pressed={scarce}
      tooltip={SCARCE_ONES_DESCRIPTION}
    />
  );

  function ruleChip(part: SpecialRankRule) {
    const pressed = part.code === rule?.code;
    return (
      <Chip
        disabledReason={
          pressed ? undefined : getSpecialRankBlockReason(choice, rank, part)
        }
        dot
        key={part.code}
        label={part.name}
        name={`${part.name} ${rankWord}`}
        onClick={() => {
          choose(setRankRule(choice, rank, pressed ? undefined : part.code));
        }}
        pressed={pressed}
        suit={part.suit}
        tooltip={
          rule === undefined || pressed
            ? part.description
            : `${part.description} Replaces ${rule.name}.`
        }
      />
    );
  }

  return (
    <PartRow label={rankWord}>
      <Chip
        disabledReason={getCriticalRankBlockReason(choice, rank)}
        icon={CRITICAL_ICON}
        label="Critical"
        name={`Critical ${rankWord}`}
        onClick={() => {
          choose(toggleCriticalRank(choice, rank));
        }}
        pressed={choice.criticalRanks.includes(rank)}
        tooltip={getCriticalDescription(rank)}
      />
      <Chip
        disabledReason={
          choice.abundantRanks.includes(rank)
            ? getSmallDeckBlockReason(choice, toggleAbundantRank(choice, rank))
            : getAbundantBlockReason(choice, rank)
        }
        icon={ABUNDANT_ICON}
        label="Abundant"
        name={`Abundant ${rankWord}`}
        onClick={() => {
          choose(toggleAbundantRank(choice, rank));
        }}
        pressed={choice.abundantRanks.includes(rank)}
        tooltip={getAbundantDescription(rank)}
      />
      {rank === 1 && scarceChip}
      {rule !== undefined && ruleChip(rule)}
      <AddPicker
        label="More"
        name={`More rules for the ${rankWord.toLowerCase()}`}
      >
        <div className="tw:flex tw:flex-wrap tw:gap-[0.4em]" role="group">
          {rules.map(ruleChip)}
        </div>
      </AddPicker>
    </PartRow>
  );
}

/**
 * A dashed button at the end of a row that opens a panel of more parts under the row's other chips,
 * such as the colored suits or the other rules of a rank. The panel stays open while the player
 * picks parts, until a second click or Escape.
 */
function AddPicker({
  children,
  label,
  name,
}: {
  readonly children: React.ReactNode;
  readonly label: string;
  /** The accessible name, which tells what the button adds. */
  readonly name: string;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  return (
    <>
      <button
        aria-controls={panelId}
        aria-expanded={open}
        aria-label={name}
        className={`tw:inline-flex tw:cursor-pointer tw:items-center tw:gap-[0.45em] tw:rounded-full tw:border tw:border-dashed tw:bg-transparent tw:px-[0.8em] tw:py-[0.25em] tw:text-[0.9em] tw:hover:border-green tw:hover:text-text ${open ? "tw:border-green tw:text-text" : "tw:border-text-label tw:text-text-label"}`}
        onClick={() => {
          setOpen(!open);
        }}
        ref={buttonRef}
        type="button"
      >
        <i
          aria-hidden
          className={`fas ${open ? "fa-xmark" : "fa-plus"} tw:text-[0.8em]`}
        />
        {label}
      </button>
      {open && (
        // The panel takes a line of its own, under the chips of its row.
        <div
          className="tw:flex tw:basis-full tw:flex-col tw:gap-[0.6em] tw:rounded-[0.5em] tw:border tw:border-solid tw:border-border tw:bg-surface-sunken tw:p-[0.6em]"
          id={panelId}
          onKeyDown={(event) => {
            if (event.key !== "Escape") {
              return;
            }

            event.stopPropagation();
            setOpen(false);
            buttonRef.current?.focus();
          }}
        >
          {children}
        </div>
      )}
    </>
  );
}

/** A labeled group of chips in the panel of an `AddPicker`. */
function PickerGroup({
  children,
  label,
}: {
  readonly children: React.ReactNode;
  readonly label: string;
}) {
  const labelId = useId();
  return (
    <div className="tw:flex tw:flex-col tw:gap-[0.3em]">
      <span className="tw:text-[0.85em] tw:text-text-label" id={labelId}>
        {label}
      </span>
      <div
        aria-labelledby={labelId}
        className="tw:flex tw:flex-wrap tw:gap-[0.4em]"
        role="group"
      >
        {children}
      </div>
    </div>
  );
}

function FlagRow({
  choice,
  choose,
  flags,
  label,
}: {
  readonly choice: Choice;
  readonly choose: (next: Choice) => void;
  readonly flags: readonly FlagPart[];
  readonly label: string;
}) {
  return (
    <PartRow label={label}>
      {flags.map(({ flag, name, icon }) => (
        <Chip
          disabledReason={getFlagBlockReason(choice, flag)}
          icon={icon}
          key={flag}
          label={name}
          onClick={() => {
            choose(toggleFlag(choice, flag));
          }}
          pressed={choice.flags.has(flag)}
          tooltip={getFlagTooltip(choice, flag)}
        />
      ))}
    </PartRow>
  );
}

/** A group of rows under a heading, such as the rows of suits. */
function PartSection({
  children,
  heading,
}: {
  readonly children: React.ReactNode;
  readonly heading: string;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="tw:flex tw:flex-col tw:gap-[0.9em]"
    >
      <h4
        className="tw:m-0 tw:border-b tw:border-border tw:pb-[0.2em] tw:text-[1em] tw:font-bold tw:text-text"
        id={headingId}
      >
        {heading}
      </h4>
      {children}
    </section>
  );
}

function PartRow({
  children,
  label,
}: {
  readonly children: React.ReactNode;
  readonly label: string;
}) {
  return (
    <div className="tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-[1em] tw:gap-y-[0.4em] tw:narrow-640:flex-col">
      <span className="tw:w-[8.5em] tw:shrink-0 tw:text-text-label tw:narrow-640:w-auto">
        {label}
      </span>
      <div
        className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-wrap tw:gap-[0.4em]"
        role="group"
      >
        {children}
      </div>
    </div>
  );
}

function Chip({
  disabledReason,
  dot = false,
  icon,
  label,
  name = label,
  onClick,
  pressed,
  suit,
  tooltip,
}: {
  /**
   * Why the chip does nothing, if it does nothing. Such a chip only looks disabled, so that it
   * keeps its tooltip, which gives the reason.
   */
  readonly disabledReason?: string;
  /** Whether the chip has the dot of `suit`, or the dot of no suit when `suit` is undefined. */
  readonly dot?: boolean;
  /** The Font Awesome icon before the label, such as "fa-battery-full". */
  readonly icon?: string;
  readonly label: string;
  /** The accessible name, when the label leaves out what the row tells. */
  readonly name?: string;
  readonly onClick: () => void;
  /** Whether the chip is on. A chip without it is a plain button. */
  readonly pressed?: boolean;
  readonly suit?: Suit | undefined;
  /** What the part does. The tooltip waits for the pointer to rest on the chip. */
  readonly tooltip?: string;
}) {
  const blocked = disabledReason !== undefined;
  return (
    <button
      aria-disabled={blocked ? true : undefined}
      aria-label={name === label ? undefined : name}
      aria-pressed={pressed}
      className={`tw:inline-flex tw:items-center tw:gap-[0.45em] tw:rounded-full tw:border tw:border-solid tw:px-[0.8em] tw:py-[0.25em] tw:text-[0.9em] ${blocked ? "tw:cursor-not-allowed tw:opacity-35" : "tw:cursor-pointer"} ${
        pressed === true
          ? "tw:border-green tw:bg-green tw:text-text-on-accent"
          : `tw:border-border tw:bg-surface tw:text-text ${blocked ? "" : "tw:hover:border-green"}`
      }`}
      onClick={blocked ? undefined : onClick}
      ref={tooltipRef(disabledReason ?? tooltip)}
      type="button"
    >
      {dot && <SuitDot size="tw:size-[0.85em]" suit={suit} />}
      {icon !== undefined && (
        <i aria-hidden className={`fas ${icon} tw:text-[0.8em]`} />
      )}
      {label}
    </button>
  );
}

/**
 * The variant that a new table with this recipe gets, which the server finds (see the
 * `tableVariant` request), when it is another variant than `name`. It is undefined until the server
 * answers for this recipe.
 */
function useTableVariant(
  recipe: string | undefined,
  name: string,
):
  | {
      readonly name: string;
      readonly recipe: string;
    }
  | undefined {
  const [found, setFound] = useState<
    | {
        readonly recipe: string;
        readonly variant: {
          readonly name: string;
          readonly recipe: string;
        };
      }
    | undefined
  >();
  useEffect(() => {
    if (recipe === undefined) {
      return undefined;
    }
    let current = true;
    globals.connection.send("tableVariant", { recipe }, (reply) => {
      if (current && reply.ok) {
        setFound({
          recipe,
          variant: reply.data,
        });
      }
    });
    return () => {
      current = false;
    };
  }, [recipe]);
  if (recipe === undefined || found?.recipe !== recipe) {
    return undefined;
  }
  // A recipe in another order, or another name for the same recipe, is the same variant.
  const { variant } = found;
  return variant.recipe === recipe || variant.name === name
    ? undefined
    : variant;
}
