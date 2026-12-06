// The variant builder of Create Game: rows of suits and rules that a player turns on and off, and
// the deck of the variant that they make.

import {
  CARD_CORNER_PER_WIDTH,
  CARD_HEIGHT_PER_WIDTH,
} from "@hanabi-live/client-core/cardArt/constants.ts";
import { Pip } from "@hanabi-live/client-core/cardArt/Pip.tsx";
import { CopyVariantNameButton } from "@hanabi-live/client-core/CopyVariantNameButton.tsx";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { Tooltip } from "@hanabi-live/client-core/Tooltip.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import {
  findVariant,
  findVariantByStart,
  loadVariantNames,
} from "@hanabi-live/client-core/variantNames.ts";
import type { Suit, SuitIndex, Variant } from "@hanabi-live/game";
import {
  DEFAULT_CARD_RANKS,
  DEFAULT_VARIANT_NAME,
  DEFAULT_VARIANT_RECIPE,
  getNameRecipe,
  getRankWord,
  getRecipeName,
  SUIT_INVERTED_SUFFIX,
  SUIT_REVERSED_SUFFIX,
  VALID_SUIT_INDEXES,
} from "@hanabi-live/game";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckedInput } from "../CheckedInput.tsx";
import type {
  Choice,
  FlagPart,
  RecipeFlag,
  SuitGroup,
} from "./variantBuilder.ts";
import {
  addSpecialRank,
  canAddSuit,
  dropUselessRules,
  getAbundantBlockReason,
  getAbundantDescription,
  getAddSuitBlockReason,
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
  getFreeSpecialRank,
  getInvertedIds,
  getNumSuits,
  getOtherVersion,
  getParts,
  getRecipe,
  getReverseBlocker,
  getReversedIds,
  getScarceBlockReason,
  getSharedColorBlockReason,
  getSmallDeckBlockReason,
  getSpecialRankBlockReason,
  getSpecialRankTooltip,
  getSuitBackground,
  getSuitBlockReason,
  getSuitDescription,
  getSuitDescriptionById,
  getSuitName,
  getUselessInvertReason,
  getUselessReverseReason,
  INVERTED_DESCRIPTION,
  isDark,
  removeSpecialRank,
  REVERSED_DESCRIPTION,
  SCARCE_ONES_DESCRIPTION,
  setNumSuits,
  setSpecialRank,
  toggleAbundantRank,
  toggleCriticalRank,
  toggleDark,
  toggleFlag,
  toggleInverted,
  toggleReversed,
  toggleScarceOnes,
  toggleSuit,
} from "./variantBuilder.ts";

/**
 * The icon buttons after the variant's name. The padding makes a target that is easy to tap, and
 * the negative margin keeps the height of the line. The padding also spaces the icons apart.
 */
const NAME_ICON_BUTTON_CLASS =
  "tw:-my-[0.5em] tw:cursor-pointer tw:border-none tw:bg-transparent tw:p-[0.5em] tw:text-text-label tw:hover:text-green";

/** The letters that take "an" before a name that starts with them. */
const VOWELS: ReadonlySet<string> = new Set(["A", "E", "I", "O", "U"]);

/** The rows of suits, in the order that the builder shows them. */
const SUIT_GROUPS = [
  {
    group: "special",
    label: "Special",
  },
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
    // A non-breaking hyphen, so that a narrow row wraps the label before "dual-color".
    label: "Ambiguous dual\u{2011}color",
  },
  {
    group: "matryoshka",
    label: "Matryoshka",
  },
] as const satisfies ReadonlyArray<{
  readonly group: SuitGroup;
  readonly label: string;
}>;

export function VariantBuilder({
  onChange,
  recipe: formRecipe,
}: {
  /** The chosen parts make a variant, by its recipe, which the form takes. */
  readonly onChange: (recipe: string) => void;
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

  function choose(changed: Choice) {
    const next = dropUselessRules(changed);
    setChoice(next);
    onChange(getRecipe(next));
  }

  const deckIds = getDeckSuitIds(choice);
  const newSuitBlockReason =
    getAddSuitBlockReason(choice)
    ?? getSharedColorBlockReason(
      choice,
      setNumSuits(choice, getNumSuits(choice) + 1),
    );
  const fewerSuitsBlockReason = getFewerSuitsBlockReason(choice);
  const freeSpecialRank = getFreeSpecialRank(choice);
  const deck = getDeckVariant(choice, getRecipeName(recipe));
  const tableVariantName = useTableVariant(recipe, deck.name);
  const deckLayout = useDeckLayout();

  return (
    <div className="tw:flex tw:w-full tw:flex-col tw:gap-[1.5em]">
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
          getUselessReverseReason: (id) => getUselessReverseReason(choice, id),
          getRemoveBlockReason: (id) => {
            const next = toggleSuit(choice, id);
            return (
              getSharedColorBlockReason(choice, next)
              ?? getChangeBlockReason(choice, next)
            );
          },
        }}
        chosen={getChosenSuitIds(choice)}
        count={{
          onAdd:
            newSuitBlockReason === undefined
              ? () => {
                  choose(setNumSuits(choice, getNumSuits(choice) + 1));
                }
              : undefined,
          addBlockedReason: newSuitBlockReason ?? "",
          // Only a normal suit goes, since the player picked the others.
          onRemove:
            fewerSuitsBlockReason === undefined
              ? () => {
                  choose(setNumSuits(choice, getNumSuits(choice) - 1));
                }
              : undefined,
          removeBlockedReason: fewerSuitsBlockReason ?? "",
        }}
        ids={deckIds}
        inverted={getInvertedIds(choice)}
        layout={deckLayout}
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
        reverseBlocker={getReverseBlocker(choice)}
        reversed={getReversedIds(choice)}
        tableVariantName={tableVariantName}
        variant={deck}
      />

      <PartSection heading="Suits">
        {SUIT_GROUPS.map(({ group, label }) => (
          <PartRow key={group} label={label}>
            {parts.suits
              .filter((part) => part.group === group)
              .map(({ id, suit }) => (
                <Chip
                  disabledReason={
                    getChosenVersion(choice, id) === undefined
                      ? (getSuitBlockReason(choice, suit)
                        ?? getSharedColorBlockReason(
                          choice,
                          toggleSuit(choice, id),
                        )
                        ?? getChangeBlockReason(choice, toggleSuit(choice, id)))
                      : undefined
                  }
                  enabled={canAddSuit(choice, id)}
                  key={id}
                  label={suit.displayName}
                  onClick={() => {
                    choose(toggleSuit(choice, id));
                  }}
                  pressed={getChosenVersion(choice, id) !== undefined}
                  suit={suit}
                  tooltip={getSuitDescription(suit)}
                />
              ))}
          </PartRow>
        ))}
      </PartSection>

      <PartSection heading="Ranks">
        <PartRow label="Special">
          {parts.specialRanks.map((rule) => (
            <Chip
              disabledReason={
                freeSpecialRank === undefined
                  ? "Every rank has a special rule."
                  : getSpecialRankBlockReason(choice, rule)
              }
              enabled
              key={rule.code}
              label={rule.name}
              // A suit of the same name can be in the rows above.
              name={`Add ${VOWELS.has(rule.name.charAt(0)) ? "an" : "a"} ${rule.name} rank`}
              onClick={() => {
                choose(addSpecialRank(choice, rule.code));
              }}
              tooltip={rule.description}
            />
          ))}
        </PartRow>

        {choice.specialRanks.map(({ rank: chosenRank, code }, index) => {
          const rule = parts.specialRanks.find((part) => part.code === code);
          if (rule === undefined) {
            return null;
          }
          return (
            // A row keeps its place while its rank changes.
            <PartRow key={index} label={`${rule.name} rank`}>
              {DEFAULT_CARD_RANKS.map((rank) => {
                const other = choice.specialRanks.find(
                  (special, i) => i !== index && special.rank === rank,
                );
                const otherRule = parts.specialRanks.find(
                  (part) => part.code === other?.code,
                );
                return (
                  <Chip
                    disabledReason={
                      otherRule === undefined
                        ? getChangeBlockReason(
                            choice,
                            setSpecialRank(choice, index, rank),
                          )
                        : `The ${rank}s already have the ${otherRule.name} rule.`
                    }
                    enabled
                    key={rank}
                    label={rank.toString()}
                    name={`${rule.name} rank ${rank}`}
                    onClick={() => {
                      choose(setSpecialRank(choice, index, rank));
                    }}
                    pressed={rank === chosenRank}
                    tooltip={getSpecialRankTooltip(rule, rank)}
                  />
                );
              })}
              <Chip
                enabled
                label="Remove"
                name={`Remove the ${rule.name} rank`}
                onClick={() => {
                  choose(removeSpecialRank(choice, index));
                }}
              />
            </PartRow>
          );
        })}

        <PartRow label="Critical">
          {DEFAULT_CARD_RANKS.map((rank) => (
            <Chip
              disabledReason={getCriticalRankBlockReason(choice, rank)}
              enabled
              key={rank}
              label={rank.toString()}
              name={`Critical ${getRankWord(rank)}`}
              onClick={() => {
                choose(toggleCriticalRank(choice, rank));
              }}
              pressed={choice.criticalRanks.includes(rank)}
              tooltip={getCriticalDescription(rank)}
            />
          ))}
        </PartRow>
        <PartRow label="Scarce">
          <Chip
            disabledReason={
              choice.scarceOnes ? undefined : getScarceBlockReason(choice)
            }
            enabled
            label="1"
            name="Scarce Ones"
            onClick={() => {
              choose(toggleScarceOnes(choice));
            }}
            pressed={choice.scarceOnes}
            tooltip={SCARCE_ONES_DESCRIPTION}
          />
        </PartRow>
        <PartRow label="Abundant">
          {DEFAULT_CARD_RANKS.map((rank) => (
            <Chip
              disabledReason={
                choice.abundantRanks.includes(rank)
                  ? getSmallDeckBlockReason(
                      choice,
                      toggleAbundantRank(choice, rank),
                    )
                  : getAbundantBlockReason(choice, rank)
              }
              enabled
              key={rank}
              label={rank.toString()}
              name={`Abundant ${getRankWord(rank)}`}
              onClick={() => {
                choose(toggleAbundantRank(choice, rank));
              }}
              pressed={choice.abundantRanks.includes(rank)}
              tooltip={getAbundantDescription(rank)}
            />
          ))}
        </PartRow>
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
          enabled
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

/** Why the deck cannot lose a normal suit, or `undefined` when it can. */
function getFewerSuitsBlockReason(choice: Choice): string | undefined {
  if (getNumSuits(choice) === 1) {
    return "A deck has at least one suit.";
  }
  if (getChosenSuitIds(choice).length === getNumSuits(choice)) {
    return "This deck has no normal suit. Remove another suit from its card's menu.";
  }
  const next = setNumSuits(choice, getNumSuits(choice) - 1);
  return (
    getSharedColorBlockReason(choice, next)
    ?? getChangeBlockReason(choice, next)
  );
}

/**
 * The smallest width of each card of the deck, in CSS pixels. Six of them fit at the narrowest
 * width. The cards grow to fill the width of the deck.
 */
const MIN_DECK_CARD_WIDTH = 36;

/**
 * The width of the area that a deck card's pip is drawn in, as a fraction of the card's width. The
 * pip itself fills about half of it.
 */
const PIP_PER_CARD_WIDTH = 1.2;

/** The gap between the cards of the deck, in CSS pixels. */
const DECK_GAP = 4;

/** The width of the deck's cards, and the elements that it comes from. */
interface DeckLayout {
  readonly cardWidth: number;
  readonly figureRef: React.RefObject<HTMLElement | null>;
  /** The buttons that add or remove a suit. */
  readonly countRef: React.RefObject<HTMLSpanElement | null>;
}

/**
 * The width of the deck's cards. Its cards (and the empty slots up to the most suits) and the
 * buttons that add or remove a suit fill the width of the deck in one row. A card is never narrower
 * than `MIN_DECK_CARD_WIDTH`, so the row wraps on a screen too narrow for that.
 */
function useDeckLayout(): DeckLayout {
  const figureRef = useRef<HTMLElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const slots = VALID_SUIT_INDEXES.length;
  const [cardWidth, setCardWidth] = useState(MIN_DECK_CARD_WIDTH);
  useLayoutEffect(() => {
    const figure = figureRef.current!;
    const countButtons = countRef.current!;
    // The width of the deck does not depend on its cards, so a new width of the cards does not
    // change it again.
    function fit() {
      // `clientWidth` and `offsetWidth` round to whole pixels. The buttons can be a fraction of a
      // pixel wider than that, and then they wrap under the cards.
      const room =
        Math.floor(figure.getBoundingClientRect().width)
        - Math.ceil(countButtons.getBoundingClientRect().width)
        - DECK_GAP * slots;
      setCardWidth(Math.max(MIN_DECK_CARD_WIDTH, Math.floor(room / slots)));
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(figure);
    return () => {
      observer.disconnect();
    };
  }, [slots]);
  return {
    cardWidth,
    figureRef,
    countRef,
  };
}

/** A card of a suit, face up, with the suit's color and a white pip. */
function SuitFace({
  cardWidth,
  suitIndex,
  variant,
}: {
  readonly cardWidth: number;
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
        width: cardWidth,
        height: cardWidth * CARD_HEIGHT_PER_WIDTH,
        borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
        background: getSuitBackground(suit),
      }}
    >
      <Pip
        fill="white"
        shadow
        size={cardWidth * PIP_PER_CARD_WIDTH}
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

/** The buttons that add or remove a normal suit. Each is absent when it cannot. */
interface CountActions {
  readonly onAdd: (() => void) | undefined;
  /** Why no suit can be added, while `onAdd` is absent. */
  readonly addBlockedReason: string;
  readonly onRemove: (() => void) | undefined;
  /** Why no suit can be removed, while `onRemove` is absent. */
  readonly removeBlockedReason: string;
}

/** The variant's suits, drawn as the cards of a game, without ranks. */
function Deck({
  actions,
  chosen,
  count,
  ids,
  inverted,
  layout,
  onReset,
  onRecipe,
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
  readonly count: CountActions;
  /** The ID of each suit of the deck, in order. */
  readonly ids: readonly string[];
  readonly inverted: ReadonlySet<string>;
  readonly layout: DeckLayout;
  /** Absent when the deck is already No Variant. */
  readonly onReset: (() => void) | undefined;
  /** Takes the recipe of a name that the player typed or pasted. */
  readonly onRecipe: (recipe: string) => void;
  readonly reversed: ReadonlySet<string>;
  /** The rule that stops a suit from being reversed, such as "Up or Down". */
  readonly reverseBlocker: RecipeFlag | undefined;
  /** The name of the variant that a table with this deck gets, when it is another variant. */
  readonly tableVariantName: string | undefined;
  readonly variant: Variant;
}) {
  const { cardWidth, figureRef, countRef } = layout;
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
    <figure
      className="tw:m-0 tw:flex tw:flex-col tw:items-start tw:gap-[0.6em]"
      ref={figureRef}
    >
      {/* The buttons wrap below the cards on a narrow screen. */}
      <div
        className="tw:flex tw:flex-wrap"
        role="group"
        style={{ gap: DECK_GAP }}
      >
        {VALID_SUIT_INDEXES.slice(0, variant.suits.length).map((suitIndex) => {
          const id = ids[suitIndex];
          return (
            id !== undefined && (
              <DeckCard
                actions={menuActions}
                cardWidth={cardWidth}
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
        {/* Empty slots fill the deck to the most suits, so that the buttons stay in place. */}
        {VALID_SUIT_INDEXES.slice(variant.suits.length).map((suitIndex) => (
          <EmptySlot
            cardWidth={cardWidth}
            key={suitIndex}
            onAdd={count.onAdd}
          />
        ))}
        <span
          className="tw:flex tw:items-center tw:gap-[0.3em] tw:pl-[0.2em]"
          ref={countRef}
        >
          <CountButton
            icon="fa-minus"
            label="Remove a suit"
            onClick={count.onRemove}
            tooltip={
              count.onRemove === undefined
                ? count.removeBlockedReason
                : "Remove a normal suit."
            }
          />
          <CountButton
            icon="fa-plus"
            label="Add a suit"
            onClick={count.onAdd}
            tooltip={
              count.onAdd === undefined
                ? count.addBlockedReason
                : "Add a normal suit."
            }
          />
        </span>
      </div>
      {/* The name has its own line under the deck, so that it stays in place while the deck
          grows or shrinks. The reset button is at the right, level with the top of the name, so
          that the deck has the full width. */}
      <div className="tw:flex tw:w-full tw:flex-wrap tw:items-start tw:justify-between tw:gap-[0.6em]">
        <div className="tw:flex tw:min-w-0 tw:flex-col">
          {/* The copy button follows the name that a table gets, which players type in /setvariant. */}
          <figcaption className="tw:flex tw:max-w-full tw:flex-col tw:gap-[0.15em]">
            <NameField
              copy={tableVariantName === undefined}
              name={variant.name}
              onRecipe={onRecipe}
            />
            {tableVariantName !== undefined && (
              <span className="tw:text-[0.9em] tw:text-text-label">
                <span
                  ref={tooltipRef(
                    `This deck plays the same game as ${tableVariantName}, with other suits. A table with this deck gets ${tableVariantName}, so that the players of the same game share their scores.`,
                  )}
                >
                  Plays as:{" "}
                  <span className="tw:font-bold tw:text-text">
                    {tableVariantName}
                  </span>
                </span>
                <CopyVariantNameButton
                  className={NAME_ICON_BUTTON_CLASS}
                  name={tableVariantName}
                />
              </span>
            )}
          </figcaption>
          <p className="tw:m-0 tw:text-[0.9em] tw:text-text-label">
            Click a card to make it dark, inverted, or reversed.
          </p>
        </div>
        <ResetButton onReset={onReset} />
      </div>
    </figure>
  );
}

/**
 * The place of a suit that the deck does not have. A click adds a suit, like the plus button. It is
 * not in the tab order, because the plus button already does this.
 */
function EmptySlot({
  cardWidth,
  onAdd,
}: {
  readonly cardWidth: number;
  readonly onAdd: (() => void) | undefined;
}) {
  const enabled = onAdd !== undefined;
  return (
    <div
      aria-hidden
      className={`tw:group tw:flex tw:items-center tw:justify-center tw:border tw:border-dashed tw:border-border ${enabled ? "tw:cursor-pointer tw:hover:border-green" : ""}`}
      onClick={onAdd}
      style={{
        width: cardWidth,
        height: cardWidth * CARD_HEIGHT_PER_WIDTH,
        borderRadius: cardWidth * CARD_CORNER_PER_WIDTH,
      }}
    >
      {enabled && (
        <i className="fas fa-plus tw:text-[0.8em] tw:text-text-label tw:opacity-0 tw:group-hover:opacity-100" />
      )}
    </div>
  );
}

/**
 * The variant's name, with a pencil that turns it into a text field. A paste, or Enter, looks up
 * the name in the field, such as one that the copy button copied. Escape or a click elsewhere puts
 * back the name.
 */
function NameField({
  copy,
  name,
  onRecipe,
}: {
  /** Whether the copy button follows the name. */
  readonly copy: boolean;
  readonly name: string;
  readonly onRecipe: (recipe: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  /**
   * The text in the field while the player edits the name, which a change of the buttons does not
   * replace.
   */
  const [draft, setDraft] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  /** Counts the lookups, so that an old one that finishes late does nothing. */
  const lookups = useRef(0);
  const editing = draft !== undefined;

  // The field starts with the whole name selected, so that a paste replaces it.
  useEffect(() => {
    if (editing) {
      ref.current?.select();
    }
  }, [editing]);

  function stopEditing() {
    lookups.current++;
    setDraft(undefined);
    setError(undefined);
  }

  function lookUp(text: string) {
    if (text.trim() === "") {
      return;
    }
    lookups.current++;
    const lookup = lookups.current;
    // The same order as /setvariant. Without the list of variants, such as when it fails to load,
    // only a name that parses can match.
    loadVariantNames()
      .catch(() => undefined)
      .then(() => {
        if (lookup !== lookups.current) {
          return;
        }
        const recipe =
          findVariant(text)?.recipe
          ?? getNameRecipe(text)
          ?? findVariantByStart(text)?.recipe;
        if (recipe === undefined) {
          setError(`There is no variant named "${text.trim()}".`);
          return;
        }
        stopEditing();
        onRecipe(recipe);
      })
      .catch((error_: unknown) => {
        console.error(error_);
      });
  }

  if (!editing) {
    // The buttons follow the last word of the name when it wraps.
    return (
      <span>
        <span className="tw:font-bold">{name}</span>
        <button
          aria-label="Edit the name of the variant"
          className={NAME_ICON_BUTTON_CLASS}
          onClick={() => {
            setDraft(name);
          }}
          ref={tooltipRef("Type or paste a variant name.")}
          type="button"
        >
          <i aria-hidden className="fas fa-pen" />
        </button>
        {copy && (
          <CopyVariantNameButton
            className={NAME_ICON_BUTTON_CLASS}
            name={name}
          />
        )}
      </span>
    );
  }

  return (
    <CheckedInput
      aria-label="Variant name"
      autoComplete="off"
      // The field takes the focus as it appears, as the pencil that it replaces had it.
      autoFocus
      className="tw:w-[30em] tw:max-w-full"
      error={error}
      onBlur={stopEditing}
      onChange={(value) => {
        setDraft(value);
        setError(undefined);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          // Enter looks up the name, and does not submit Create Game.
          event.preventDefault();
          lookUp(draft);
        } else if (event.key === "Escape") {
          stopEditing();
        }
      }}
      onPaste={(event) => {
        const pasted = event.clipboardData.getData("text").trim();
        if (pasted === "") {
          return;
        }

        event.preventDefault();
        setDraft(pasted);
        setError(undefined);
        lookUp(pasted);
      }}
      placeholder="Type or paste a variant name"
      ref={ref}
      spellCheck={false}
      value={draft}
    />
  );
}

/** A small round button beside the deck that adds or removes a suit. */
function CountButton({
  icon,
  label,
  onClick,
  tooltip,
}: {
  /** The Font Awesome icon, such as "fa-plus". */
  readonly icon: string;
  readonly label: string;
  /** Absent when the button cannot do anything. */
  readonly onClick: (() => void) | undefined;
  readonly tooltip: string;
}) {
  const enabled = onClick !== undefined;
  return (
    // A disabled button gets no pointer events, so this one only looks disabled, to keep its
    // tooltip.
    <button
      aria-disabled={!enabled}
      aria-label={label}
      className={`tw:flex tw:size-[1.4em] tw:items-center tw:justify-center tw:rounded-full tw:border tw:border-solid tw:border-border tw:bg-surface tw:p-0 tw:text-[1.1em] tw:leading-none tw:text-text ${enabled ? "tw:cursor-pointer tw:hover:border-green" : "tw:cursor-not-allowed tw:opacity-35"}`}
      onClick={onClick}
      ref={tooltipRef(tooltip)}
      type="button"
    >
      <i aria-hidden className={`fas ${icon} tw:text-[0.7em]`} />
    </button>
  );
}

/**
 * A card of the deck. Resting the pointer on it shows its suit's name and what the suit does, as
 * the suit's chip does. A click opens its menu in the site's tooltip, which makes the suit dark,
 * inverted, or reversed, or removes it.
 */
function DeckCard({
  actions,
  cardWidth,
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
  readonly cardWidth: number;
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
          <SuitFace
            cardWidth={cardWidth}
            suitIndex={suitIndex}
            variant={variant}
          />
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

/**
 * The button that sets the builder back to No Variant. It is an action on the whole builder, not a
 * part of the variant, so it is one of the site's buttons and not a chip.
 */
function ResetButton({
  onReset,
}: {
  /** Absent when the deck is already No Variant. */
  readonly onReset: (() => void) | undefined;
}) {
  const enabled = onReset !== undefined;
  return (
    // A disabled button gets no pointer events, so this one only looks disabled, to keep its
    // tooltip.
    <button
      aria-disabled={enabled ? undefined : true}
      className={`button small tw:ml-auto tw:shrink-0${enabled ? "" : " disabled"}`}
      onClick={onReset}
      ref={tooltipRef(
        enabled ? undefined : `The deck is already ${DEFAULT_VARIANT_NAME}.`,
      )}
      type="button"
    >
      Reset to {DEFAULT_VARIANT_NAME}
    </button>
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
  enabled,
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
  readonly enabled: boolean;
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
      className={`tw:inline-flex tw:items-center tw:gap-[0.45em] tw:rounded-full tw:border tw:border-solid tw:px-[0.8em] tw:py-[0.25em] tw:text-[0.9em] tw:disabled:cursor-not-allowed tw:disabled:opacity-35 ${blocked ? "tw:cursor-not-allowed tw:opacity-35" : "tw:cursor-pointer"} ${
        pressed === true
          ? "tw:border-green tw:bg-green tw:text-text-on-accent"
          : `tw:border-border tw:bg-surface tw:text-text ${blocked ? "" : "tw:enabled:hover:border-green"}`
      }`}
      disabled={!enabled}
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
function useTableVariant(recipe: string, name: string): string | undefined {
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
  if (found?.recipe !== recipe) {
    return undefined;
  }
  // A recipe in another order, or another name for the same recipe, is the same variant.
  const { variant } = found;
  return variant.recipe === recipe || variant.name === name
    ? undefined
    : variant.name;
}
