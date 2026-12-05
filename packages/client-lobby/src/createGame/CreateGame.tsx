// The form of the "Create Game" page. It starts again each time that the page shows: from the table
// that we created last time, or from the options of the table that we are at.

import {
  DIMMED_OPACITY,
  LOCAL_STORAGE_KEY,
} from "@hanabi-live/client-core/constants.ts";
import {
  getFadeStyle,
  useReducedMotion,
  useRevealClassName,
} from "@hanabi-live/client-core/fade.ts";
import { globals } from "@hanabi-live/client-core/Globals.ts";
import { getJoinedTableId } from "@hanabi-live/client-core/joinedTable.ts";
import type { LengthLimit } from "@hanabi-live/client-core/LengthCounter.tsx";
import {
  LengthCounter,
  countCharacters,
  getLengthCounterPadding,
  rejectTooLong,
} from "@hanabi-live/client-core/LengthCounter.tsx";
import {
  closeCuratedVariantsModal,
  showCuratedVariantsModal,
} from "@hanabi-live/client-core/modals.ts";
import { creatingTableChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import type { RootState } from "@hanabi-live/client-core/store.ts";
import { store, useAppSelector } from "@hanabi-live/client-core/store.ts";
import {
  tooltipRef,
  tooltipRefHtml,
} from "@hanabi-live/client-core/tooltipRef.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { escapeHtml } from "@hanabi-live/client-core/utils.ts";
import {
  WaitingLabel,
  getWaitingButtonClass,
} from "@hanabi-live/client-core/WaitingCard.tsx";
import {
  CURATED_VARIANT_GROUPS,
  MAX_SEED_LENGTH,
  MAX_TABLE_NAME_LENGTH,
  defaultSettings,
} from "@hanabi-live/data";
import type { GameOptions } from "@hanabi-live/game";
import {
  DEFAULT_VARIANT_RECIPE,
  VALID_NUM_PLAYERS,
  getRecipeName,
  isValidNumPlayers,
} from "@hanabi-live/game";
import { ReadonlySet, getRandomArrayElement } from "complete-common";
import equal from "fast-deep-equal";
import { useEffect, useRef, useState } from "react";
import { CheckedInput } from "../CheckedInput.tsx";
import { remember } from "../createGame.ts";
import type {
  CreateGameForm,
  CreateTable,
  ExtraOption,
} from "../createGameForm.ts";
import {
  DEFAULT_TIME_CONTROL,
  formFromTable,
  getDefaultTableName,
  getErrors,
  readFormSeedSuffix,
  readTable,
} from "../createGameForm.ts";
import type { Help } from "../help.ts";
import { HELP } from "../help.ts";
import * as lobbyPage from "../lobbyPage.ts";
import { PageTitle } from "../PageTitle.tsx";
import type { Game } from "../pregame/pregameSlice.ts";
import { Segmented } from "../Segmented.tsx";
import { CURATED_VARIANTS } from "./CuratedVariants.tsx";
import { VariantBuilder } from "./VariantBuilder.tsx";

/**
 * The website offers thousands of variants. To prevent confusion, the dropdown only shows the basic
 * ones. Its last choice opens a modal of curated variants, and the variant builder makes the rest.
 */
const CURATED_VARIANT_RECIPES: readonly string[] =
  CURATED_VARIANT_GROUPS.flatMap(({ recipes }) => recipes);

/** No Variant, Black (6 Suits), and Rainbow. */
const BASIC_VARIANT_RECIPES = [
  DEFAULT_VARIANT_RECIPE,
  "r-y-g-b-p-bk",
  "r-y-g-b-ra",
] as const;

const BASIC_VARIANT_RECIPES_SET = new ReadonlySet<string>(
  BASIC_VARIANT_RECIPES,
);

/** The checkboxes under "Extra Options", with what describes each one. */
const EXTRA_OPTION_ROWS = [
  {
    option: "deckPlays",
    id: "createTableDeckPlays",
    icon: "fa-person-walking-with-cane",
    label: "Bottom-Deck Blind Plays",
    help: HELP.deckPlays,
  },
  {
    option: "emptyClues",
    id: "createTableEmptyClues",
    icon: "fa-expand",
    label: "Empty Clues",
    help: HELP.emptyClues,
  },
  {
    option: "oneExtraCard",
    id: "createTableOneExtraCard",
    icon: "fa-circle-plus",
    label: "One Extra Card",
    help: HELP.oneExtraCard,
  },
  {
    option: "oneLessCard",
    id: "createTableOneLessCard",
    icon: "fa-circle-minus",
    label: "One Less Card",
    help: HELP.oneLessCard,
  },
  {
    option: "allOrNothing",
    id: "createTableAllOrNothing",
    icon: "fa-layer-group",
    label: "All or Nothing",
    help: HELP.allOrNothing,
  },
] as const satisfies ReadonlyArray<{
  readonly option: ExtraOption;
  readonly id: string;
  readonly icon: string;
  readonly label: string;
  readonly help: Help;
}>;

/** A game cannot have both one extra card and one less card. */
function getExclusiveOption(option: ExtraOption): ExtraOption | undefined {
  switch (option) {
    case "oneExtraCard": {
      return "oneLessCard";
    }

    case "oneLessCard": {
      return "oneExtraCard";
    }

    default: {
      return undefined;
    }
  }
}

/** Text fields, the variant picker, and the replay row share one width, so their edges line up. */
const FIELD_WIDTH =
  "tw:flex-[0_0_20em] tw:w-[20em] tw:narrow-640:basis-auto tw:narrow-640:w-full";

/**
 * The times of the clock share a row with the box that turns it on. They leave room for the box
 * (1.8em) and the gap of the row (1.5em), so that their left edge lines up with the other fields.
 */
const TIME_FIELDS_WIDTH = "tw:w-[calc(20em-3.3em)] tw:narrow-640:w-full";

/**
 * Whether the form creates a table, changes the options of our table, or suggests options to the
 * owner of the table that we are at. The server only applies the options of the owner.
 */
type Mode = "create" | "change" | "suggest";

const TITLES = {
  create: "Create a New Game",
  change: "Change Game Options",
  suggest: "Suggest Game Options",
} as const satisfies Record<Mode, string>;

function getSubmitLabel(mode: Mode, game: Game | undefined): string {
  switch (mode) {
    case "create": {
      return "Create";
    }

    case "change": {
      return "Change";
    }

    case "suggest": {
      return game === undefined
        ? "Suggest to Table Owner"
        : `Suggest to Table Owner (${game.owner.username})`;
    }
  }
}

/** What the submit button says while it waits for the server. */
const WAITING_LABELS = {
  create: "Creating...",
  change: "Changing...",
  suggest: "Suggesting...",
} as const satisfies Record<Mode, string>;

/**
 * The clock that replaces an invalid time: the one of our last timed table, or else the default.
 */
function rememberedTimeControl(): NonNullable<GameOptions["timeControl"]> {
  return (
    store.getState().session.settings.createTable.options.timeControl
    ?? DEFAULT_TIME_CONTROL
  );
}

function getOurDefaultTableName(): string {
  return getDefaultTableName(store.getState().session.username);
}

/** The form from our last table, or from the options of the table that we are at. */
function getInitialForm(mode: Mode, game: Game | undefined): CreateGameForm {
  if (mode === "create" || game === undefined) {
    const { createTable } = store.getState().session.settings;
    return {
      name:
        localStorage.getItem(LOCAL_STORAGE_KEY.CREATE_TABLE_NAME)
        ?? getOurDefaultTableName(),
      // Passwords are not stored on the server, so the last one is stored here.
      password:
        localStorage.getItem(LOCAL_STORAGE_KEY.CREATE_TABLE_PASSWORD) ?? "",
      seed: "",
      ...formFromTable(createTable),
    };
  }

  const { settings } = game;
  const { options } = settings;
  return {
    name: settings.name,
    password: "",
    seed: settings.seedSuffix ?? "",
    ...formFromTable({
      maxPlayers: isValidNumPlayers(settings.maxPlayers)
        ? settings.maxPlayers
        : defaultSettings.createTable.maxPlayers,
      options,
    }),
  };
}

/** Whether the form has a seed or an extra option. */
function hasExtraOptions(form: CreateGameForm): boolean {
  return form.seed !== "" || Object.values(form.extraOptions).some(Boolean);
}

/** The limit of a table name, which the server counts after it trims the name. */
const TABLE_NAME_LENGTH_LIMIT = {
  max: MAX_TABLE_NAME_LENGTH,
  left: (text) => MAX_TABLE_NAME_LENGTH - countCharacters(text.trim()),
  tooLongText: "Name is too long.",
} as const satisfies LengthLimit;

function selectMode(state: RootState): Mode {
  const { game } = state.pregame;
  if (game === undefined || state.session.screen === Screen.Lobby) {
    return "create";
  }
  return game.owner.userId === state.session.userId ? "change" : "suggest";
}

export function CreateGame(): React.JSX.Element {
  // The table can change while the page is open: it can become ours, and its owner can change its
  // options.
  const mode = useAppSelector(selectMode);
  const game = useAppSelector((state) => state.pregame.game);
  const initialForm = getInitialForm(mode, game);
  const [form, setForm] = useState(initialForm);
  // Only show the extra options when one of them is chosen or when the user asks for them.
  const [extraOptionsShown, setExtraOptionsShown] = useState(() =>
    hasExtraOptions(form),
  );

  // When the options of the table change, a form without changes follows them, so that it does not
  // suggest the old options again. A form with changes keeps them.
  const [lastInitialForm, setLastInitialForm] = useState(initialForm);
  if (!equal(initialForm, lastInitialForm)) {
    setLastInitialForm(initialForm);
    if (equal(form, lastInitialForm)) {
      setForm(initialForm);
      if (hasExtraOptions(initialForm)) {
        setExtraOptionsShown(true);
      }
    }
  }

  const errors = getErrors(form);
  const fadeStyle = getFadeStyle(useReducedMotion());
  const extraOptionsClass = useRevealClassName(extraOptionsShown);
  // Changing or suggesting the options that the table already has would do nothing.
  const unchanged = mode !== "create" && equal(form, initialForm);
  // From the click on the submit button until the server answers. The page stays open, so that a
  // refusal keeps what the user entered.
  const [waiting, setWaiting] = useState(false);
  const [building, setBuilding] = useState(false);
  // Why the variant builder's deck is not a variant yet, such as a deck with an empty place.
  const [builderIncomplete, setBuilderIncomplete] = useState<
    string | undefined
  >();
  const blockedReason = unchanged ? "Nothing has changed." : builderIncomplete;
  const blocked = blockedReason !== undefined;
  const nameRef = useRef<HTMLInputElement>(null);

  /** Changes the form. Changes to the table are remembered for next time when `save` is true. */
  function change(changed: Partial<CreateGameForm>, save: boolean) {
    const next = {
      ...form,
      ...changed,
    };
    setForm(next);
    if (save) {
      remember(readTable(next, rememberedTimeControl()));
    }
  }

  function changeExtraOption(option: ExtraOption, checked: boolean) {
    change(
      {
        extraOptions: {
          ...form.extraOptions,
          [option]: checked,
        },
      },
      true,
    );
  }

  function submit() {
    if (
      waiting
      || blocked
      || rejectTooLong(nameRef.current!, form.name, TABLE_NAME_LENGTH_LIMIT)
    ) {
      return;
    }

    // Leave the page open while any value is invalid, showing the extra options only when the
    // problem is among them.
    if (Object.keys(errors).length > 0) {
      if (Object.keys(errors).every((field) => field === "seed")) {
        setExtraOptionsShown(true);
      }
      return;
    }

    const table: CreateTable = readTable(form, rememberedTimeControl());
    remember(table);

    const isNew = mode === "create";
    const { name, password } = form;

    // Table names are stored locally. The default name is not stored, so that it follows the
    // current username.
    if (isNew) {
      if (name.trim() === "" || name === getOurDefaultTableName()) {
        localStorage.removeItem(LOCAL_STORAGE_KEY.CREATE_TABLE_NAME);
      } else {
        localStorage.setItem(LOCAL_STORAGE_KEY.CREATE_TABLE_NAME, name);
      }
      localStorage.setItem(LOCAL_STORAGE_KEY.CREATE_TABLE_PASSWORD, password);
    }

    // Seeds are not saved, so that a new game does not accidentally repeat a deal.
    const seedSuffix = readFormSeedSuffix(form);
    const settings = {
      name: name.trim() === "" ? getOurDefaultTableName() : name,
      maxPlayers: table.maxPlayers,
      options: table.options,
      ...(seedSuffix !== undefined && { seedSuffix }),
    };

    setWaiting(true);
    if (isNew) {
      store.dispatch(creatingTableChanged(true));
      globals.connection.send(
        "tableCreate",
        {
          settings,
          ...(password !== "" && { password }),
        },
        () => {
          // On success, the new table's pregame arrives before the reply and closes the page.
          store.dispatch(creatingTableChanged(false));
          setWaiting(false);
        },
      );
    } else {
      globals.connection.send(
        "tableUpdate",
        {
          tableId: getJoinedTableId(),
          settings,
        },
        (reply) => {
          setWaiting(false);
          // The user may have left the page while waiting.
          if (reply.ok && store.getState().session.lobbyPage === "createGame") {
            lobbyPage.hide();
          }
        },
      );
    }
  }

  // Enter in a field of the form submits it. A menu in a tooltip is outside of the form, so Enter
  // there does not.
  return (
    <form
      className="tw:contents"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <PageTitle>{TITLES[mode]}</PageTitle>

      <div className="lobby-group">
        <h3>Table</h3>
        <ul className="lobby-rows">
          <li className="lobby-row">
            <RowLabel htmlFor="createTableName" icon="fa-signature">
              Name
            </RowLabel>
            {/* The counter is positioned in the input's container, which takes the input's place in
                the row. */}
            <span className="tw:relative tw:flex-[0_0_20em] tw:narrow-640:basis-auto">
              <input
                className="tw:w-full"
                id="createTableName"
                onChange={(event) => {
                  change({ name: event.target.value }, false);
                }}
                placeholder="Name"
                ref={nameRef}
                style={{
                  paddingRight: getLengthCounterPadding(
                    TABLE_NAME_LENGTH_LIMIT,
                    form.name,
                  ),
                }}
                type="text"
                value={form.name}
              />
              <LengthCounter
                input={nameRef}
                limit={TABLE_NAME_LENGTH_LIMIT}
                text={form.name}
              />
            </span>
          </li>
          <li className="lobby-row">
            <div className="lobby-row-label">
              <RowLabel
                htmlFor="create-game-variant-dropdown1"
                icon="fa-palette"
              >
                Variant
              </RowLabel>
              <HelpLink help={HELP.variants} />
            </div>
            <VariantPicker
              building={building}
              onBuild={() => {
                setBuilding(!building);
              }}
              onChange={(variantRecipe) => {
                change({ variantRecipe }, true);
              }}
              recipe={form.variantRecipe}
            />
          </li>
          {building && (
            <li className="lobby-row" id="create-game-variant-builder">
              <VariantBuilder
                onChange={(variantRecipe) => {
                  change({ variantRecipe }, true);
                }}
                onIncomplete={setBuilderIncomplete}
                recipe={form.variantRecipe}
              />
            </li>
          )}
          <li className="lobby-row">
            <span className="lobby-row-text" id="createTableMaxPlayersLabel">
              <i className="fas fa-users fa-fw" />
              Max Players
            </span>
            {/* As wide as the text fields, so that their edges line up. */}
            <Segmented
              className="tw:w-[20em] tw:narrow-640:w-auto tw:[&>label]:flex-1"
              labelId="createTableMaxPlayersLabel"
              name="createTableMaxPlayers"
              onChange={(maxPlayers) => {
                change({ maxPlayers }, true);
              }}
              options={VALID_NUM_PLAYERS.map(
                (numPlayers) => [numPlayers, numPlayers.toString()] as const,
              )}
              value={form.maxPlayers}
            />
          </li>
          {/* The password cannot change once the table exists. */}
          {mode === "create" && (
            <li className="lobby-row">
              <div className="lobby-row-label">
                <RowLabel htmlFor="createTablePassword" icon="fa-key">
                  Password
                </RowLabel>
                <HelpLink help={HELP.password} />
              </div>
              <input
                id="createTablePassword"
                onChange={(event) => {
                  change({ password: event.target.value }, false);
                }}
                placeholder="Optional"
                type="text"
                value={form.password}
              />
            </li>
          )}
        </ul>
      </div>

      <div className="lobby-group">
        <h3>Timer</h3>
        <ul className="lobby-rows">
          <CheckboxRow
            checked={form.timed}
            fields={
              // Dimmed while the table is untimed. A click on them then checks the box, like a
              // click anywhere else on the row.
              <div
                className={`tw:flex tw:items-center tw:gap-[0.5em] tw:whitespace-nowrap ${TIME_FIELDS_WIDTH}${form.timed ? " tw:relative tw:z-1" : ""}`}
                style={form.timed ? undefined : { opacity: DIMMED_OPACITY }}
              >
                <CheckedInput
                  aria-label="Base time (minutes)"
                  className="tw:min-w-0 tw:flex-1 tw:text-center"
                  disabled={!form.timed}
                  error={errors.timeBaseMinutes}
                  id="createTableTimeBaseMinutes"
                  inputMode="decimal"
                  onBlur={() => {
                    change({}, true);
                  }}
                  onChange={(value) => {
                    change({ timeBaseMinutes: value }, false);
                  }}
                  value={form.timeBaseMinutes}
                />
                min +
                <CheckedInput
                  aria-label="Time per turn (seconds)"
                  className="tw:min-w-0 tw:flex-1 tw:text-center"
                  disabled={!form.timed}
                  error={errors.timePerTurnSeconds}
                  id="createTableTimePerTurnSeconds"
                  inputMode="numeric"
                  onBlur={() => {
                    change({}, true);
                  }}
                  onChange={(value) => {
                    change({ timePerTurnSeconds: value }, false);
                  }}
                  value={form.timePerTurnSeconds}
                />
                sec per turn
              </div>
            }
            help={HELP.timed}
            icon="fa-clock"
            id="createTableTimed"
            onChange={(checked) => {
              change({ timed: checked }, true);
            }}
          >
            Timed
          </CheckboxRow>
        </ul>
      </div>

      {/* Most games do not use the extra options, so they start out hidden. A click on the heading
          shows them. */}
      <div className="lobby-group">
        <h3 className="tw:mb-0">
          <button
            aria-controls="create-game-extra-options"
            aria-expanded={extraOptionsShown}
            className="tw:flex tw:cursor-pointer tw:items-center tw:gap-[0.5em] tw:border-none tw:bg-transparent tw:p-0 tw:tracking-[inherit] tw:text-inherit tw:[font:inherit] tw:hover:text-text"
            id="create-game-show-extra-options"
            onClick={() => {
              setExtraOptionsShown(!extraOptionsShown);
            }}
            type="button"
          >
            <i
              className={`fas fa-chevron-right tw:text-[0.75em] tw:transition-transform${extraOptionsShown ? " tw:rotate-90" : ""}`}
              style={fadeStyle}
            />
            Extra Options
          </button>
        </h3>
        {/* The wrapper grows and shrinks, and the space above the rows grows and shrinks with it. */}
        <div
          className={extraOptionsClass}
          id="create-game-extra-options"
          style={fadeStyle}
        >
          <div className="tw:pt-[0.6em]">
            <ul className="lobby-rows">
              {EXTRA_OPTION_ROWS.map(({ option, id, icon, label, help }) => {
                const exclusive = getExclusiveOption(option);
                const disabled =
                  exclusive !== undefined && form.extraOptions[exclusive];
                return (
                  <CheckboxRow
                    checked={form.extraOptions[option]}
                    disabled={disabled}
                    help={help}
                    icon={icon}
                    id={id}
                    key={option}
                    onChange={(checked) => {
                      changeExtraOption(option, checked);
                    }}
                  >
                    {label}
                  </CheckboxRow>
                );
              })}
              <li className="lobby-row">
                <div className="lobby-row-label">
                  <RowLabel htmlFor="create-game-seed" icon="fa-seedling">
                    Custom Seed
                  </RowLabel>
                  <HelpLink help={HELP.customSeed} />
                </div>
                <CheckedInput
                  autoComplete="off"
                  error={extraOptionsShown ? errors.seed : undefined}
                  id="create-game-seed"
                  maxLength={MAX_SEED_LENGTH}
                  onChange={(value) => {
                    change({ seed: value }, false);
                  }}
                  placeholder="Optional"
                  spellCheck={false}
                  value={form.seed}
                />
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* A disabled button gets no pointer events, so this one only looks disabled, to keep its
          tooltip. */}
      <button
        aria-busy={waiting}
        aria-disabled={blocked || waiting}
        className={`button fit primary tw:mt-6 ${getWaitingButtonClass(waiting)}${blocked ? " disabled" : ""}`}
        id="create-game-submit"
        ref={tooltipRef(blockedReason)}
        type="submit"
      >
        <WaitingLabel waiting={waiting} waitingText={WAITING_LABELS[mode]}>
          {getSubmitLabel(mode, game)}
        </WaitingLabel>
      </button>
    </form>
  );
}

/**
 * The basic variants in a dropdown. Its last choice opens a modal of curated variants. A variant
 * from elsewhere, such as the variant builder, shows after the basic variants.
 */
function VariantPicker({
  building,
  onBuild,
  onChange,
  recipe,
}: {
  /** Whether the variant builder is open. */
  readonly building: boolean;
  readonly onBuild: () => void;
  /** A variant was chosen, by its recipe. */
  readonly onChange: (recipe: string) => void;
  readonly recipe: string;
}) {
  const selectRef = useRef<HTMLSelectElement>(null);
  // The menu of curated variants picks a variant with the form as it is then, not as it was when
  // the menu opened.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // The page starts with the focus on the variant.
  useEffect(() => {
    selectRef.current!.focus();
  }, []);

  // The modal does not stay open after Create Game closes.
  useEffect(() => closeCuratedVariantsModal, []);

  return (
    <div className={`tw:flex tw:items-center tw:gap-[0.9em] ${FIELD_WIDTH}`}>
      <div className="tw:min-w-0 tw:flex-1">
        <select
          className="tw:w-full"
          id="create-game-variant-dropdown1"
          onChange={(event) => {
            if (event.target.value === CURATED_VARIANTS) {
              // The dropdown keeps showing the variant, since its value does not change.
              showCuratedVariantsModal(recipe, (curated) => {
                onChangeRef.current(curated);
              });
            } else {
              onChange(event.target.value);
            }
          }}
          // The page starts with the focus here, so Enter creates the game, as it does in a text
          // field. A browser does not submit a form from a dropdown. In the open list, Enter only
          // chooses an option.
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.currentTarget.matches(":open")) {
              return;
            }

            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
          ref={selectRef}
          value={recipe}
        >
          {BASIC_VARIANT_RECIPES.map((basic) => (
            <option key={basic} value={basic}>
              {getRecipeName(basic)}
            </option>
          ))}
          {/* After the basic variants, so that they keep their places. */}
          {!BASIC_VARIANT_RECIPES_SET.has(recipe) && (
            <option value={recipe}>{getRecipeName(recipe)}</option>
          )}
          <hr />
          <option value={CURATED_VARIANTS}>{CURATED_VARIANTS}</option>
        </select>
      </div>
      <button
        aria-label="Choose a random curated variant"
        className="tw:cursor-pointer tw:border-none tw:bg-transparent tw:p-0 tw:text-[1.2em] tw:text-green-text tw:hover:text-(--dice-hover)"
        onClick={() => {
          // A different variant each time, so that a click always changes it.
          onChange(
            getRandomArrayElement(
              CURATED_VARIANT_RECIPES.filter((curated) => curated !== recipe),
            ),
          );
        }}
        ref={tooltipRef("Choose a random curated variant")}
        type="button"
      >
        <i className="fas fa-dice" id="dice" />
      </button>
      <button
        aria-controls="create-game-variant-builder"
        aria-expanded={building}
        aria-label="Build a variant"
        className={`tw:cursor-pointer tw:border-none tw:bg-transparent tw:p-0 tw:text-[1.2em] tw:hover:text-(--dice-hover) ${building ? "tw:text-green" : "tw:text-green-text"}`}
        onClick={onBuild}
        ref={tooltipRef("Build a variant from its suits and rules")}
        type="button"
      >
        <i className="fas fa-sliders" />
      </button>
    </div>
  );
}

function RowLabel({
  children,
  htmlFor,
  icon,
}: {
  readonly children: React.ReactNode;
  readonly htmlFor: string;
  readonly icon: string;
}) {
  return (
    <label htmlFor={htmlFor}>
      <i className={`fas ${icon} fa-fw`} />
      {children}
    </label>
  );
}

/**
 * A link to the manual beside a description. Its tooltip shows what the manual says. A tap on a
 * touch screen opens the manual.
 */
export function HelpLink({ help }: { readonly help: Help }): React.JSX.Element {
  const html = help.paragraphs
    .map((paragraph) => `<p class="tw:m-0">${escapeHtml(paragraph)}</p>`)
    .join("");
  return (
    <a
      aria-label={help.label}
      href={help.href}
      ref={tooltipRefHtml(
        `<div class="tw:flex tw:flex-col tw:gap-[0.5em]">${html}</div>`,
        { tapOpens: false },
      )}
      rel="noopener noreferrer"
      target="_blank"
    >
      <i className="fas fa-circle-question tw:hover:text-(--link)" />
    </a>
  );
}

function CheckboxRow({
  checked,
  children,
  disabled = false,
  fields,
  help,
  icon,
  id,
  onChange,
}: {
  readonly checked: boolean;
  readonly children: React.ReactNode;
  readonly disabled?: boolean;
  /** Fields between the description and the box. A narrow screen puts them below both. */
  readonly fields?: React.ReactNode;
  readonly help?: Help;
  readonly icon: string;
  readonly id: string;
  readonly onChange: (checked: boolean) => void;
}) {
  const label = (
    <RowLabel htmlFor={id} icon={icon}>
      {children}
    </RowLabel>
  );

  return (
    <li
      className={
        fields === undefined
          ? "lobby-row"
          : "lobby-row tw:narrow-640:flex-row tw:narrow-640:flex-wrap tw:narrow-640:items-center"
      }
      style={disabled ? { opacity: DIMMED_OPACITY } : undefined}
    >
      {help === undefined ? (
        label
      ) : (
        <div className="lobby-row-label">
          {label}
          <HelpLink help={help} />
        </div>
      )}
      {fields !== undefined && (
        <div className="tw:narrow-640:order-last tw:narrow-640:basis-full">
          {fields}
        </div>
      )}
      <span className="lobby-row-checkbox">
        <input
          checked={checked}
          disabled={disabled}
          id={id}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
          type="checkbox"
        />
        <label htmlFor={id} />
      </span>
    </li>
  );
}
