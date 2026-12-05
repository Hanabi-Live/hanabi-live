// The variant builder of Create Game: rows of suits and rules that a player turns on and off, and
// the deck of the variant that they make.

import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { Tooltip } from "@hanabi-live/client-core/Tooltip.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import type { Suit, SuitIndex, Variant } from "@hanabi-live/game";
import {
  DEFAULT_CARD_RANKS,
  getRankWord,
  getRecipeName,
  SUIT_INVERTED_SUFFIX,
  SUIT_REVERSED_SUFFIX,
  VALID_SUIT_INDEXES,
} from "@hanabi-live/game";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  Choice,
  FlagPart,
  RecipeFlag,
  SpecialRankRule,
  SuitGroup,
  SuitPart,
} from "./variantBuilder.ts";
import {
  dropUselessRules,
  getAbundantBlockReason,
  getAbundantDescription,
  getChangeBlockReason,
  getChoice,
  getChosenSuitIds,
  getChosenVersion,
  getCriticalDescription,
  getCriticalRankBlockReason,
  getDeckSuitIds,
  getDeckVariant,
  getFlagBlockReason,
  getFlagTooltip,
  getIncompleteReason,
  getInvertedIds,
  getMissingSuits,
  getNoRoomReason,
  getNumSuits,
  getNumSuitsBlockReason,
  getOtherVersion,
  getParts,
  getRecipe,
  getReverseBlocker,
  getReversedIds,
  getReverseSuitBlockReason,
  getScarceBlockReason,
  getSharedColorBlockReason,
  getSmallDeckBlockReason,
  getSpecialRankBlockReason,
  getSpecialRule,
  getSuitBackground,
  getSuitBlockReason,
  getSuitDescription,
  getSuitDescriptionById,
  getSuitName,
  getUselessInvertReason,
  getUselessReverseReason,
  INVERTED_DESCRIPTION,
  isDark,
  REVERSED_DESCRIPTION,
  SCARCE_ONES_DESCRIPTION,
  setNumSuits,
  setRankRule,
  toggleAbundantRank,
  toggleCriticalRank,
  toggleDark,
  toggleFlag,
  toggleInverted,
  toggleReversed,
  toggleReversedSuit,
  toggleScarceOnes,
  toggleSuit,
} from "./variantBuilder.ts";

/** The groups of suits that the colored suit picker shows, in order. */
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
  const incompleteReason = getIncompleteReason(choice);

  // A variant that the player chose outside of the builder, such as from the curated menu, starts a
  // new choice. Only a new variant from outside the builder changes it, not a new choice.
  const [shownRecipe, setShownRecipe] = useState(formRecipe);
  if (formRecipe !== shownRecipe) {
    setShownRecipe(formRecipe);
    if (formRecipe !== recipe) {
      setChoice(getChoice(formRecipe));
    }
  }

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

  /** The chip of a suit, which adds the suit to the deck, or removes it. */
  function suitChip({ id, suit }: SuitPart) {
    const pressed = getChosenVersion(choice, id) !== undefined;
    const next = toggleSuit(choice, id);
    return (
      <Chip
        disabledReason={
          pressed
            ? undefined
            : (getNoRoomReason(choice, id)
              ?? getSuitBlockReason(choice, suit)
              ?? getSharedColorBlockReason(choice, next)
              ?? getChangeBlockReason(choice, next))
        }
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
  const reverseBlocker = getReverseBlocker(choice);
  const reversed = getReversedIds(choice).size > 0;
  const deck = getDeckVariant(choice, getRecipeName(recipe));
  const tableVariantName = useTableVariant(
    incompleteReason === undefined ? recipe : undefined,
    deck.name,
  );

  return (
    <div className="tw:flex tw:w-full tw:flex-col tw:gap-[0.9em]">
      {/* The hint sits right under the variant's name. */}
      <div className="tw:flex tw:flex-col">
        <Deck
          actions={{
            onToggleDark: (id) => {
              choose(toggleDark(choice, id));
            },
            onToggleInverted: (id) => {
              choose(toggleInverted(choice, id));
            },
            onToggleReversed: (id) => {
              choose(toggleReversed(choice, id));
            },
            onRemove: (id) => {
              choose(toggleSuit(choice, id));
            },
            getDarkBlockReason: (id) =>
              getSmallDeckBlockReason(choice, toggleDark(choice, id)),
            getUselessInvertReason: (id) => getUselessInvertReason(choice, id),
            getUselessReverseReason: (id) =>
              getUselessReverseReason(choice, id),
            getRemoveBlockReason: (id) => {
              const next = toggleSuit(choice, id);
              return (
                getSharedColorBlockReason(choice, next)
                ?? getChangeBlockReason(choice, next)
              );
            },
          }}
          chosen={getChosenSuitIds(choice)}
          ids={getDeckSuitIds(choice)}
          incompleteReason={incompleteReason}
          inverted={getInvertedIds(choice)}
          missing={getMissingSuits(choice)}
          reverseBlocker={reverseBlocker}
          reversed={getReversedIds(choice)}
          tableVariantName={tableVariantName}
          variant={deck}
        />
        <p className="tw:m-0 tw:text-[0.9em] tw:text-text-label">
          Click a card to make it dark, inverted, or reversed.
        </p>
      </div>

      <PartRow label="Number of suits">
        {NUM_SUITS_OPTIONS.map((numSuits) => (
          <Chip
            disabledReason={getNumSuitsBlockReason(choice, numSuits)}
            key={numSuits}
            label={numSuits.toString()}
            name={`${numSuits} ${numSuits === 1 ? "suit" : "suits"}`}
            onClick={() => {
              choose(setNumSuits(choice, numSuits));
            }}
            pressed={numSuits === getNumSuits(choice)}
          />
        ))}
      </PartRow>

      <PartRow label="Modified suits">
        {parts.suits.filter(({ group }) => group === "modified").map(suitChip)}
        <Chip
          disabledReason={
            reversed
              ? undefined
              : (getReverseBlockReason(reverseBlocker)
                ?? getReverseSuitBlockReason(choice))
          }
          label="Reversed"
          onClick={() => {
            choose(toggleReversedSuit(choice));
          }}
          pressed={reversed}
          tooltip={
            reversed
              ? "Ends every reversed suit."
              : `${REVERSED_DESCRIPTION} This reverses the last normal suit. A card's menu reverses any suit.`
          }
        />
      </PartRow>

      <PartRow label="Special suits">
        {parts.suits.filter(({ group }) => group === "special").map(suitChip)}
        {coloredSuits
          .filter(({ id }) => getChosenVersion(choice, id) !== undefined)
          .map(suitChip)}
        <AddPicker label="Colored suit" name="Add a colored suit">
          {COLORED_SUIT_GROUPS.map(({ group, label }) => (
            <PickerGroup key={group} label={label}>
              {coloredSuits
                .filter((part) => part.group === group)
                .map(suitChip)}
            </PickerGroup>
          ))}
        </AddPicker>
      </PartRow>

      {DEFAULT_CARD_RANKS.map((rank) => {
        const rankWord = getRankWord(rank);
        const rule = getSpecialRule(choice, rank);
        const scarce = rank === 1 && choice.scarceOnes;
        const scarceChip = (
          <Chip
            disabledReason={scarce ? undefined : getScarceBlockReason(choice)}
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
                pressed
                  ? undefined
                  : getSpecialRankBlockReason(choice, rank, part)
              }
              key={part.code}
              label={part.name}
              name={`${part.name} ${rankWord}`}
              onClick={() => {
                choose(
                  setRankRule(choice, rank, pressed ? undefined : part.code),
                );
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
          <PartRow key={rank} label={rankWord}>
            <Chip
              disabledReason={getCriticalRankBlockReason(choice, rank)}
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
                  ? getSmallDeckBlockReason(
                      choice,
                      toggleAbundantRank(choice, rank),
                    )
                  : getAbundantBlockReason(choice, rank)
              }
              label="Abundant"
              name={`Abundant ${rankWord}`}
              onClick={() => {
                choose(toggleAbundantRank(choice, rank));
              }}
              pressed={choice.abundantRanks.includes(rank)}
              tooltip={getAbundantDescription(rank)}
            />
            {scarce && scarceChip}
            {rule !== undefined && ruleChip(rule)}
            <AddPicker
              label="More"
              name={`More rules for the ${rankWord.toLowerCase()}`}
            >
              <div className="tw:flex tw:flex-wrap tw:gap-[0.4em]" role="group">
                {rank === 1 && scarceChip}
                {parts.specialRanks.map(ruleChip)}
              </div>
            </AddPicker>
          </PartRow>
        );
      })}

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
    </div>
  );
}

/**
 * A button at the end of a row that opens a panel of more parts under the row's other chips, such
 * as the colored suits. The panel stays open while the player picks parts, until a second click or
 * Escape.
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
      {flags.map(({ flag, name }) => (
        <Chip
          disabledReason={getFlagBlockReason(choice, flag)}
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

/** The width of each card of the deck, in CSS pixels. Six of them fit at the narrowest width. */
const DECK_CARD_WIDTH = 36;

/**
 * The width of the area that a deck card's pip is drawn in, as a fraction of the card's width. The
 * pip itself fills about half of it.
 */
const PIP_PER_CARD_WIDTH = 1.2;

/** A card of a suit, face up, with the suit's color and a white pip. */
function SuitFace({
  suitIndex,
  variant,
}: {
  readonly suitIndex: SuitIndex;
  readonly variant: Variant;
}): React.JSX.Element | null {
  const suit = variant.suits[suitIndex];
  if (suit === undefined) {
    return null;
  }
  return (
    <div
      className="tw:flex tw:items-center tw:justify-center tw:shadow-[0_1px_3px_rgb(0_0_0/0.35)] tw:ring-1 tw:ring-black/30"
      style={{
        width: DECK_CARD_WIDTH,
        height: DECK_CARD_WIDTH * CARD_HEIGHT_PER_WIDTH,
        borderRadius: DECK_CARD_WIDTH * CARD_CORNER_PER_WIDTH,
        background: getSuitBackground(suit),
      }}
    >
      <Pip
        fill="white"
        shadow
        size={DECK_CARD_WIDTH * PIP_PER_CARD_WIDTH}
        suit={suit}
        variant={variant}
      />
    </div>
  );
}

/** What a deck card's menu can change about its suit. */
interface DeckActions {
  readonly onToggleDark: (id: string) => void;
  readonly onToggleInverted: (id: string) => void;
  readonly onToggleReversed: (id: string) => void;
  readonly onRemove: (id: string) => void;
  /** Why a suit cannot become dark or light, if it cannot. */
  readonly getDarkBlockReason: (id: string) => string | undefined;
  /** Why a suit cannot leave the deck, if it cannot. */
  readonly getRemoveBlockReason: (id: string) => string | undefined;
  /** Why inverting a suit would change nothing, if it would. */
  readonly getUselessInvertReason: (id: string) => string | undefined;
  /** Why reversing a suit would change nothing, if it would. */
  readonly getUselessReverseReason: (id: string) => string | undefined;
}

/** The variant's suits, drawn as the cards of a game, without ranks. */
function Deck({
  actions,
  chosen,
  ids,
  incompleteReason,
  inverted,
  missing,
  reversed,
  reverseBlocker,
  tableVariantName,
  variant,
}: {
  readonly actions: DeckActions;
  /**
   * The suits that the player picked, which the menu can remove. The normal suits fill the rest.
   */
  readonly chosen: readonly string[];
  /** The ID of each suit of the deck, in order. */
  readonly ids: readonly string[];
  /** Why the deck is not a variant yet, which shows in place of its name. */
  readonly incompleteReason: string | undefined;
  readonly inverted: ReadonlySet<string>;
  /** How many suits the deck lacks, which show as empty places. */
  readonly missing: number;
  readonly reversed: ReadonlySet<string>;
  /** The rule that stops a suit from being reversed, such as "Up or Down". */
  readonly reverseBlocker: RecipeFlag | undefined;
  /** The name of the variant that a table with this deck gets, when it is another variant. */
  readonly tableVariantName: string | undefined;
  readonly variant: Variant;
}) {
  // A dark swap changes a suit's ID, and so its card. The new card opens its menu again.
  const [reopenId, setReopenId] = useState<string | undefined>();
  const menuActions: DeckActions = {
    ...actions,
    onToggleDark: (id) => {
      setReopenId(getOtherVersion(id));
      actions.onToggleDark(id);
    },
  };

  return (
    <figure className="tw:m-0 tw:flex tw:flex-col tw:items-start tw:gap-[0.6em]">
      <div className="tw:flex tw:flex-wrap tw:gap-[0.3em]" role="group">
        {VALID_SUIT_INDEXES.slice(0, variant.suits.length).map((suitIndex) => {
          const id = ids[suitIndex];
          return (
            id !== undefined && (
              <DeckCard
                actions={menuActions}
                id={id}
                inverted={inverted.has(id)}
                key={id}
                onReopened={() => {
                  setReopenId(undefined);
                }}
                removable={chosen.includes(id)}
                reopen={reopenId === id}
                reverseBlocker={reverseBlocker}
                reversed={reversed.has(id)}
                suitIndex={suitIndex}
                variant={variant}
              />
            )
          );
        })}
        {Array.from({ length: missing }, (_, index) => (
          <EmptySlot key={index} />
        ))}
      </div>
      {/* The name has its own line under the deck, so that it stays in place while the deck
          grows or shrinks. */}
      <figcaption className="tw:flex tw:flex-col tw:gap-[0.15em]">
        {incompleteReason === undefined ? (
          <span className="tw:font-bold">{variant.name}</span>
        ) : (
          <span className="tw:text-error">
            <i
              aria-hidden
              className="fas fa-exclamation-triangle tw:mr-[0.4em]"
            />
            {incompleteReason}
          </span>
        )}
        {tableVariantName !== undefined && (
          <span
            className="tw:self-start tw:text-[0.9em] tw:text-text-label"
            ref={tooltipRef(
              `This deck plays the same game as ${tableVariantName}, with other suits. A table with this deck gets ${tableVariantName}, so that the players of the same game share their scores.`,
            )}
          >
            Plays as:{" "}
            <span className="tw:font-bold tw:text-text">
              {tableVariantName}
            </span>
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** The place of a suit that the deck lacks, until the player picks a special suit for it. */
function EmptySlot() {
  return (
    <div
      aria-hidden
      className="tw:border tw:border-dashed tw:border-error"
      style={{
        width: DECK_CARD_WIDTH,
        height: DECK_CARD_WIDTH * CARD_HEIGHT_PER_WIDTH,
        borderRadius: DECK_CARD_WIDTH * CARD_CORNER_PER_WIDTH,
      }}
    />
  );
}

/**
 * A card of the deck. Resting the pointer on it shows its suit's name and what the suit does, as
 * the suit's chip does. A click opens its menu in the site's tooltip, which makes the suit dark,
 * inverted, or reversed, or removes it.
 */
function DeckCard({
  actions,
  id,
  inverted,
  onReopened,
  removable,
  reopen,
  reverseBlocker,
  reversed,
  suitIndex,
  variant,
}: {
  readonly actions: DeckActions;
  readonly id: string;
  readonly inverted: boolean;
  readonly onReopened: () => void;
  readonly removable: boolean;
  /** Whether the card opens its menu as it appears, after a dark swap. */
  readonly reopen: boolean;
  readonly reverseBlocker: RecipeFlag | undefined;
  readonly reversed: boolean;
  readonly suitIndex: SuitIndex;
  readonly variant: Variant;
}) {
  const cardRef = useRef<HTMLButtonElement>(null);
  const [menu] = useState(() => document.createElement("div"));
  const menuRef = useRef<Tooltip>(null);
  const name = `${getSuitName(id)}${inverted ? SUIT_INVERTED_SUFFIX : ""}${reversed ? SUIT_REVERSED_SUFFIX : ""}`;

  useEffect(() => {
    const tooltip = new Tooltip(cardRef.current!, {
      content: menu,
      interactive: true,
    });
    menuRef.current = tooltip;
    return () => {
      tooltip.destroy();
    };
  }, [menu]);

  function openMenu() {
    menuRef.current?.openUntilClickElsewhere();
    menu.querySelector<HTMLElement>("input:not(:disabled), button")?.focus();
  }

  function closeMenu(returnFocus: boolean) {
    menuRef.current?.close();
    if (returnFocus) {
      cardRef.current?.focus();
    }
  }

  // Only a new card reopens its menu, after a dark swap.
  useEffect(() => {
    if (!reopen) {
      return;
    }
    openMenu();
    onReopened();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {/*
       * The description is on a wrapper, so that the menu of the card inside it closes it, as the
       * innermost tooltip shows. A tap opens the menu, which shows the description too.
       */}
      <span
        className="tw:inline-flex"
        ref={tooltipRefHtml(
          `<strong>${escapeHtml(name)}</strong><br>${escapeHtml(getSuitDescriptionById(id))}`,
          { tapOpens: false },
        )}
      >
        <button
          aria-haspopup="dialog"
          aria-label={name}
          className="tw:cursor-pointer tw:border-none tw:bg-transparent tw:p-0 tw:leading-none tw:hover:-translate-y-[2px]"
          onClick={() => {
            if (menuRef.current?.isOpen === true) {
              closeMenu(false);
            } else {
              openMenu();
            }
          }}
          ref={cardRef}
          type="button"
        >
          <SuitFace suitIndex={suitIndex} variant={variant} />
        </button>
      </span>
      {createPortal(
        <SuitMenu
          actions={actions}
          id={id}
          inverted={inverted}
          name={name}
          onClose={closeMenu}
          removable={removable}
          reverseBlocker={reverseBlocker}
          reversed={reversed}
        />,
        menu,
      )}
    </>
  );
}

/**
 * The menu of a deck card: whether its suit is dark, inverted, or reversed, and whether it stays.
 */
function SuitMenu({
  actions,
  id,
  inverted,
  name,
  onClose,
  removable,
  reverseBlocker,
  reversed,
}: {
  readonly actions: DeckActions;
  readonly id: string;
  readonly inverted: boolean;
  readonly name: string;
  /** Closes the menu. `returnFocus` moves the focus back to the card. */
  readonly onClose: (returnFocus: boolean) => void;
  readonly removable: boolean;
  readonly reverseBlocker: RecipeFlag | undefined;
  readonly reversed: boolean;
}) {
  const otherVersion = getOtherVersion(id);
  const dark = isDark(id);
  const darkId = dark ? id : otherVersion;
  const lightName = getSuitName(dark ? (otherVersion ?? id) : id);

  return (
    // Escape closes the menu, and the focus goes back to its card.
    <div
      aria-label={name}
      className="tw:flex tw:max-w-[16em] tw:flex-col tw:gap-[0.5em] tw:text-left"
      onKeyDown={(event) => {
        if (event.key !== "Escape") {
          return;
        }

        event.stopPropagation();
        onClose(true);
      }}
      role="dialog"
    >
      <div>
        <strong>{name}</strong>
        <p className="tw:m-0 tw:text-[0.85em] tw:leading-snug">
          {getSuitDescriptionById(id)}
        </p>
      </div>
      <MenuCheckbox
        checked={dark}
        disabledReason={
          darkId === undefined
            ? `${lightName} has no dark version.`
            : actions.getDarkBlockReason(id)
        }
        label={getDarkLabel(darkId)}
        note="One card of each rank."
        onChange={() => {
          actions.onToggleDark(id);
        }}
      />
      <MenuCheckbox
        checked={inverted}
        disabledReason={
          inverted ? undefined : actions.getUselessInvertReason(id)
        }
        label="Inverted"
        note={INVERTED_DESCRIPTION}
        onChange={() => {
          actions.onToggleInverted(id);
        }}
      />
      <MenuCheckbox
        checked={reversed}
        disabledReason={
          getReverseBlockReason(reverseBlocker)
          ?? (reversed ? undefined : actions.getUselessReverseReason(id))
        }
        label="Reversed"
        note={REVERSED_DESCRIPTION}
        onChange={() => {
          actions.onToggleReversed(id);
        }}
      />
      {removable && (
        <RemoveButton
          blockedReason={actions.getRemoveBlockReason(id)}
          onRemove={() => {
            onClose(false);
            actions.onRemove(id);
          }}
        />
      )}
    </div>
  );
}

/** The menu's button that takes its suit out of the deck, with the reason when it cannot. */
function RemoveButton({
  blockedReason,
  onRemove,
}: {
  readonly blockedReason: string | undefined;
  readonly onRemove: () => void;
}) {
  if (blockedReason === undefined) {
    return (
      <button
        className="tw:cursor-pointer tw:self-start tw:border-none tw:bg-transparent tw:p-0 tw:text-inherit tw:underline"
        onClick={onRemove}
        type="button"
      >
        Remove from deck
      </button>
    );
  }
  return (
    <div className="tw:opacity-60">
      <button
        className="tw:cursor-not-allowed tw:self-start tw:border-none tw:bg-transparent tw:p-0 tw:text-inherit tw:underline"
        disabled
        type="button"
      >
        Remove from deck
      </button>
      <span className="tw:block tw:text-[0.85em] tw:leading-snug tw:text-text-label">
        {blockedReason}
      </span>
    </div>
  );
}

function MenuCheckbox({
  checked,
  disabledReason,
  label,
  note,
  onChange,
}: {
  readonly checked: boolean;
  /** Why the box cannot change, if it cannot. */
  readonly disabledReason: string | undefined;
  readonly label: string;
  /** What the box does, under its label. */
  readonly note: string;
  readonly onChange: () => void;
}) {
  const disabled = disabledReason !== undefined;
  const id = useId();
  // The site's stylesheet draws the box from the label that follows the input.
  return (
    <div className={disabled ? "tw:opacity-60" : undefined}>
      <input
        checked={checked}
        disabled={disabled}
        id={id}
        onChange={onChange}
        type="checkbox"
      />
      <label
        className={disabled ? "tw:cursor-not-allowed" : undefined}
        htmlFor={id}
      >
        <span className="tw:block tw:leading-[1.8em]">{label}</span>
        <span className="tw:block tw:text-[0.85em] tw:leading-snug tw:text-text-label">
          {disabledReason ?? note}
        </span>
      </label>
    </div>
  );
}

/** The label of the dark box, with the dark suit's own name when it has one, such as Gray. */
function getDarkLabel(darkId: string | undefined): string {
  if (darkId === undefined) {
    return "Dark";
  }
  const darkName = getSuitName(darkId);
  return darkName.startsWith("Dark ") ? "Dark" : `Dark (${darkName})`;
}

function getReverseBlockReason(
  blocker: RecipeFlag | undefined,
): string | undefined {
  if (blocker === "updown") {
    return "In Up or Down, every suit can go up or down.";
  }
  if (blocker === "sudoku") {
    return "In Sudoku, every stack goes up.";
  }
  return undefined;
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
  readonly disabledReason?: string | undefined;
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
      {suit !== undefined && (
        <span
          aria-hidden
          className="tw:block tw:size-[0.85em] tw:rounded-full tw:border tw:border-solid tw:border-black/40"
          style={{ background: getSuitBackground(suit) }}
        />
      )}
      {label}
    </button>
  );
}

/**
 * The name of the variant that a new table with this recipe gets, which the server finds (see the
 * `tableVariant` request), when it is another variant than `name`. It is undefined until the server
 * answers for this recipe.
 */
function useTableVariant(
  recipe: string | undefined,
  name: string,
): string | undefined {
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
    : variant.name;
}
