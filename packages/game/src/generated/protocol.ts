// Generated from server/protocol. Run bash scripts/dev/generate-protocol.sh.
import * as z from "zod";

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const DEFAULT_PLAYER_NAMES = [
  "Alice",
  "Bob",
  "Cathy",
  "Donald",
  "Emily",
] as const;
export const DEFAULT_VARIANT_NAME = "No Variant";
export const DEFAULT_VARIANT_ID = 0 as z.output<typeof variantIdSchema>;
export const DEFAULT_VARIANT_RECIPE = "r-y-g-b-p";
export const BASIC_VARIANT_RECIPES = [
  "r-y-g-b-p",
  "r-y-g-b-p-bk",
  "r-y-g-b-ra",
] as const;
export const MAX_RECENT_VARIANTS = 5;
export const MAX_SUITS = 8;
export const USUAL_SUITS = 5;
export const SUIT_REVERSED_SUFFIX = " Reversed";
export const SUIT_INVERTED_SUFFIX = " Inverted";
export const RECIPE_SUIT_SEPARATOR = "-";
export const UNKNOWN_SUIT_ID = "uk";
export const RECIPE_SUIT_FLAG_SEPARATOR = ".";
export const RECIPE_MODIFIER_SEPARATOR = "_";
export const RECIPE_DECEPTIVE_RANK = "de";
export const RECIPE_CRITICAL_RANK = "crit";
export const RECIPE_SCARCE_RANK = "scarce";
export const RECIPE_ABUNDANT_RANK = "abundant";
export const NORMAL_SUIT_IDS = ["r", "y", "g", "b", "p", "t"] as const;
export const RECIPE_FLAG_NAME_ENTRIES = [
  ["emptyclues", "Empty Clues"],
  ["starved", "Clue Starved"],
  ["alt", "Alternating Clues"],
  ["cowpig", "Cow and Pig"],
  ["duck", "Duck"],
  ["cb", "Color Blind"],
  ["cm", "Color Mute"],
  ["nb", "Number Blind"],
  ["nm", "Number Mute"],
  ["oe", "Odds and Evens"],
  ["syn", "Synesthesia"],
  ["funnels", "Funnels"],
  ["chimneys", "Chimneys"],
  ["allornothing", "All or Nothing"],
  ["deckplays", "Bottom-Deck Blind Plays"],
  ["updown", "Up or Down"],
  ["hole", "Throw It in a Hole"],
  ["sudoku", "Sudoku"],
  ["extracard", "One Extra Card"],
  ["lesscard", "One Less Card"],
] as const;
export const TOTALLY_BLIND = "Totally Blind";
export const RANK_WORDS = ["Ones", "Twos", "Threes", "Fours", "Fives"] as const;
export const SUIT_SETS = [
  ["Ambiguous", ["tomato", "mahogany", "emerald", "olive", "berry", "navy"]],
  ["Very Ambiguous", ["tomato", "mahogany", "carrot", "berry", "navy", "sky"]],
  [
    "Extremely Ambiguous",
    ["berry", "navy", "sky", "iceea", "aquaea", "oceanea"],
  ],
  ["Matryoshka", ["ruby", "yam", "geas"]],
  ["Matryoshka", ["ruby", "yam", "geas", "beatnik"]],
  ["Matryoshka", ["ruby", "yam", "geas", "beatnik", "plum"]],
  ["Matryoshka", ["ruby", "yam", "geas", "beatnik", "plum", "taupe"]],
  ["Dual-Color", ["peach", "cardinal", "lime", "cyan", "indigo"]],
  ["Dual-Color", ["peach", "gold", "magenta", "lime", "jade", "cyan"]],
] as const;
export const MIX_NAMES = [
  ["peach-tangerine-magenta-violet-lime-jungle", "Ambiguous & Dual-Color Mix"],
] as const;
export const MIN_RANK = 1;
export const MAX_RANK = 5;
export const MAX_NORMAL_HAND_SIZE = 5;
export const MAX_HAND_SIZE = 6;
export const MIN_CARDS_DEALT = 8;
export const START_CARD_RANK = 7;
export const ODD_RANK_CLUE = 1;
export const EVEN_RANK_CLUE = 2;
export const MAX_CLUES = 8;
export const MAX_STRIKES = 3;
export const MAX_DECK_SIZE = 120;
export const DEFAULT_CARD_RANKS = [1, 2, 3, 4, 5] as const;

/**
 * An entry in `colors.json`.
 */
export const catalogColorSchema = z
  .strictObject({
    /**
     * If not specified, assume that it is the first letter of the color.
     */
    abbreviation: z.string().min(1).max(1).optional(),
    fill: z.string().min(1),
    /**
     * An alternate fill when "Colorblind mode" is enabled. If not specified, assume that it is
     * the same as the default fill.
     */
    fillColorblind: z.string().min(1).optional(),
    name: z.string().min(1),
  })
  .readonly();

/**
 * How the dark version of a suit looks. It has `fill` or `fillColors`, but not both.
 */
export const catalogDarkSuitSchema = z
  .strictObject({
    /**
     * When omitted, the abbreviation of the light suit.
     */
    abbreviation: z.string().min(1).max(1).optional(),
    fill: z.string().min(1).optional(),
    fillColors: z.array(z.string()).min(2).readonly().optional(),
    /**
     * When omitted, "Dark" and the name of the light suit, such as "Dark Rainbow".
     */
    name: z.string().min(1).optional(),
  })
  .readonly();

/**
 * A card's rank. 7 is the rank of a stack's start card.
 */
export const cardRankSchema = z.literal([1, 2, 3, 4, 5, 7]);

/**
 * A rank of a variant with a special rule, such as the ones in "Rainbow-Ones". The flags say
 * how clues touch the rank, as the flags of a suit do, that the rank is deceptive, or that
 * it is inverted, as the cards of Orange are.
 */
export const catalogSpecialRankSchema = z
  .strictObject({
    allClueColors: z.literal(true).optional(),
    allClueRanks: z.literal(true).optional(),
    /**
     * A rank clue does not touch the rank, but the other rank clues do, each in its own
     * suits.
     */
    deceptive: z.literal(true).optional(),
    /**
     * A play request discards a card of the rank, and a discard request plays it.
     */
    inverted: z.literal(true).optional(),
    noClueColors: z.literal(true).optional(),
    noClueRanks: z.literal(true).optional(),
    rank: cardRankSchema,
  })
  .readonly();

/**
 * An entry in `suits.json`. This is similar to `Suit`, but it only has primitive types.
 */
export const catalogSuitSchema = z
  .strictObject({
    /**
     * The one-letter abbreviation to use when representing this suit as a card note. If not
     * specified, use the abbreviation of the color with the same name, or else the first
     * letter of the suit.
     */
    abbreviation: z.string().min(1).max(1).optional(),
    allClueColors: z.literal(true).optional(),
    allClueRanks: z.literal(true).optional(),
    /**
     * The colors that touch this suit. When omitted, the color with the suit's name does.
     */
    clueColors: z.array(z.string()).readonly().optional(),
    /**
     * The suit's dark version, if it has one. It has the rules of this suit, with one card of
     * each rank, and its ID is this suit's ID with `.dark` added. Each side adds it to the
     * catalog after the suits of `suits.json`. The rules of a variant list it as a suit of its
     * own, without this field.
     */
    dark: catalogDarkSuitSchema.optional(),
    /**
     * A simplified version of the suit name to show to end-users. If not specified, use the
     * normal suit name.
     */
    displayName: z.string().min(1).optional(),
    /**
     * The background color of cards of the suit. A suit with `fillColors` has none.
     */
    fill: z.string().min(1).optional(),
    /**
     * The colors of a gradient background, used instead of `fill`.
     */
    fillColors: z.array(z.string()).min(2).readonly().optional(),
    /**
     * A short code that names the suit, in lowercase letters, such as `r` for Red or `tomato`
     * for Tomato. A dark suit adds `.dark` to the ID of its light suit, such as `ra.dark` for
     * Dark Rainbow. Recipes name suits by these IDs, so an ID never changes.
     */
    id: z.string().min(1),
    inverted: z.literal(true).optional(),
    name: z.string().min(1),
    noClueColors: z.literal(true).optional(),
    noClueRanks: z.literal(true).optional(),
    oneOfEach: z.literal(true).optional(),
    /**
     * The symbol that represents this suit: a pip name, "auto", or "none".
     */
    pip: z.string().min(1),
    prism: z.literal(true).optional(),
  })
  .readonly();

/**
 * A rank that clues can name.
 */
export const clueRankSchema = z.literal([1, 2, 3, 4, 5]);

/**
 * The number of cards in each stack of a variant.
 */
export const stackSizeSchema = z.literal([1, 2, 3, 4, 5]);

/**
 * A variant's number in the `variants` table. "No Variant" is 0. The database stores it as an
 * `INTEGER`.
 */
export const variantIdSchema = z
  .number()
  .int()
  .min(0)
  .max(2_147_483_647)
  .brand<"VariantId">();

/**
 * A variant's rules, as the engine makes them from its recipe. This is similar to `Variant`,
 * but it only has primitive types.
 */
export const catalogVariantSchema = z
  .strictObject({
    /**
     * The ranks that have one more copy in each suit, in increasing order.
     */
    abundantRanks: z.array(cardRankSchema).readonly().optional(),
    /**
     * The game goes on after the deck runs out, until every stack is complete.
     */
    allOrNothing: z.literal(true).optional(),
    alternatingClues: z.literal(true).optional(),
    chimneys: z.literal(true).optional(),
    /**
     * The colors that players can clue. When omitted, the suits' clue colors.
     */
    clueColors: z.array(z.string()).readonly().optional(),
    /**
     * The ranks that players can clue. When omitted, 1 through 5.
     */
    clueRanks: z.array(clueRankSchema).readonly().optional(),
    clueStarved: z.literal(true).optional(),
    colorCluesTouchNothing: z.literal(true).optional(),
    cowAndPig: z.literal(true).optional(),
    /**
     * The ranks that have one copy in each suit, in increasing order.
     */
    criticalRanks: z.array(cardRankSchema).readonly().optional(),
    /**
     * When one card is left in the deck, the player who would draw it may blind-play it.
     */
    deckPlays: z.literal(true).optional(),
    duck: z.literal(true).optional(),
    /**
     * A clue may touch no cards.
     */
    emptyClues: z.literal(true).optional(),
    funnels: z.literal(true).optional(),
    /**
     * A number from 0 to N. For example, "No Variant" is variant 0, "6 Suits" is variant 1,
     * and so on. The database and seeds name a variant by this number.
     */
    id: variantIdSchema,
    name: z.string().min(1),
    oddsAndEvens: z.literal(true).optional(),
    /**
     * Each player gets one more card than usual.
     */
    oneExtraCard: z.literal(true).optional(),
    /**
     * Each player gets one less card than usual.
     */
    oneLessCard: z.literal(true).optional(),
    rankCluesTouchNothing: z.literal(true).optional(),
    /**
     * The variant's suits and modifiers, from which the engine builds its rules. Each variant
     * has exactly one recipe. For example, "No Variant" is `r-y-g-b-p`. See `recipe.rs` for
     * the grammar.
     */
    recipe: z.string().min(1),
    scarceOnes: z.literal(true).optional(),
    /**
     * The ranks that clues touch in a special way, in increasing order of rank. A rank has
     * at most one entry.
     */
    specialRanks: z.array(catalogSpecialRankSchema).readonly().optional(),
    /**
     * The number of cards in each stack. When omitted, 5.
     */
    stackSize: stackSizeSchema.optional(),
    sudoku: z.literal(true).optional(),
    /**
     * Suit names, which may end in " Reversed".
     */
    suits: z.array(z.string()).min(1).readonly(),
    synesthesia: z.literal(true).optional(),
    throwItInAHole: z.literal(true).optional(),
    upOrDown: z.literal(true).optional(),
  })
  .readonly();

/**
 * A card's position in the initial deck, which identifies it. Stack bases follow the cards of
 * the largest deck.
 */
export const cardOrderSchema = z
  .number()
  .int()
  .min(0)
  .max(127)
  .brand<"CardOrder">();

/**
 * The index of a color in the variant's clue colors.
 */
export const colorIndexSchema = z.literal([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

/**
 * A clue's type and value: a color clue names one of the variant's clue colors, and a rank clue
 * names a rank.
 */
export const clueSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ color: colorIndexSchema, type: z.literal("color") })
    .readonly(),
  z.strictObject({ rank: clueRankSchema, type: z.literal("rank") }).readonly(),
]);

/**
 * A card's suit.
 */
export const suitIndexSchema = z.literal([0, 1, 2, 3, 4, 5, 6, 7]);

/**
 * A card's suit and rank.
 */
export const cardIdentitySchema = z
  .strictObject({ rank: cardRankSchema, suitIndex: suitIndexSchema })
  .readonly();

/**
 * How a game ended.
 */
export const endConditionSchema = z.enum([
  "normal",
  "strikeout",
  "timeout",
  "terminatedByPlayer",
  "idleTimeout",
  "allOrNothingFail",
  "allOrNothingSoftlock",
  "terminatedByVote",
]);

/**
 * A length of time in milliseconds, such as how long a turn has taken.
 */
export const millisecondsSchema = z
  .number()
  .int()
  .min(0)
  .max(9_007_199_254_740_991);

/**
 * A player's clock in milliseconds: the time left in a timed game, which goes below 0 when it
 * runs out, or the time taken in an untimed one.
 */
export const playerClockSchema = z
  .number()
  .int()
  .min(-9_007_199_254_740_991)
  .max(9_007_199_254_740_991);

/**
 * Every player's time when a game ends.
 */
export const gameTimingSchema = z
  .strictObject({
    durationMs: millisecondsSchema,
    /**
     * Each player's clock, in seat order.
     */
    playerTimesMs: z.array(playerClockSchema).min(2).max(5).readonly(),
  })
  .readonly();

/**
 * A seat in a game. The game library's `PlayerIndex` type.
 */
export const playerIndexSchema = z.literal([0, 1, 2, 3, 4]);

/**
 * A turn of a game, or a position in its replay, counting from 0. A game records at most
 * `MAX_GAME_ACTIONS` actions, so it has no more turns than that.
 */
export const turnSchema = z.number().int().min(0).max(512);

/**
 * A clue as the recipient of an event sees it: its type, and its value unless the variant hides
 * the value from them, as "Cow and Pig" does.
 */
export const visibleClueSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      color: colorIndexSchema.optional(),
      type: z.literal("color"),
    })
    .readonly(),
  z
    .strictObject({ rank: clueRankSchema.optional(), type: z.literal("rank") })
    .readonly(),
]);

/**
 * One game event as a particular recipient sees it.
 */
export const gameEventSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("draw"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("play"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("discard"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("misplay"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see even the clue's type, as in a "Duck" variant.
       */
      clue: visibleClueSchema.optional(),
      /**
       * Whether the cards that the clue does not touch learn nothing from it. Only a hypothetical's
       * clue can set it.
       */
      ignoreNegative: z.boolean().optional(),
      /**
       * The orders of the cards the clue touched.
       */
      orders: z.array(cardOrderSchema).max(6).readonly(),
      /**
       * The player who gives the clue.
       */
      playerIndex: playerIndexSchema,
      /**
       * The player who receives the clue.
       */
      receiverIndex: playerIndexSchema,
      type: z.literal("clue"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent once the game has ended.
       */
      currentPlayerIndex: playerIndexSchema.optional(),
      turn: turnSchema,
      type: z.literal("turn"),
    })
    .readonly(),
  z
    .strictObject({
      endCondition: endConditionSchema,
      /**
       * The player who ended the game, such as the one who timed out. Absent when no player did.
       */
      playerIndex: playerIndexSchema.optional(),
      /**
       * Every player's time and the game's length. Absent when the server did not time the game,
       * such as in a saved replay.
       */
      timing: gameTimingSchema.optional(),
      type: z.literal("gameOver"),
      /**
       * The players who voted to end the game. Empty when a vote did not end it.
       */
      voters: z.array(playerIndexSchema).max(5).readonly(),
    })
    .readonly(),
]);

/**
 * The starting clock of each player of a timed game, in seconds.
 */
export const baseSecondsSchema = z.number().int().min(1).max(604_800);

/**
 * The time that a timed game adds to a player's clock after each of their turns, in seconds.
 */
export const perTurnSecondsSchema = z.number().int().min(1).max(86_400);

/**
 * The clock of a timed game.
 */
export const timeControlSchema = z
  .strictObject({
    baseSeconds: baseSecondsSchema,
    perTurnSeconds: perTurnSecondsSchema,
  })
  .readonly();

/**
 * A game's options. Missing fields take their defaults. The player count is not an option: a game
 * has one player name for each seat, and a table counts the players who join it.
 */
export const gameOptionsSchema = z
  .strictObject({
    /**
     * The clock of a timed game. Absent when the game is untimed.
     */
    timeControl: timeControlSchema.optional(),
    /**
     * The recipe of the game's variant. In a request, the server uses the variant of the recipe,
     * or of the same suits in another order, or creates it.
     */
    variantRecipe: z.string().min(1).prefault("r-y-g-b-p"),
  })
  .readonly();

/**
 * The identity that a hypothetical shows a card as. A player can name only its suit or only its
 * rank, so each is absent when the player leaves it unknown.
 */
export const morphedIdentitySchema = z
  .strictObject({
    rank: cardRankSchema.optional(),
    suitIndex: suitIndexSchema.optional(),
  })
  .readonly();

/**
 * One event in a hypothetical. The server relays these; each client applies them to its own copy
 * of the game.
 */
export const hypotheticalEventSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("draw"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("play"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("discard"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see the card.
       */
      identity: cardIdentitySchema.optional(),
      order: cardOrderSchema,
      playerIndex: playerIndexSchema,
      type: z.literal("misplay"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the recipient may not see even the clue's type, as in a "Duck" variant.
       */
      clue: visibleClueSchema.optional(),
      /**
       * Whether the cards that the clue does not touch learn nothing from it. Only a hypothetical's
       * clue can set it.
       */
      ignoreNegative: z.boolean().optional(),
      /**
       * The orders of the cards the clue touched.
       */
      orders: z.array(cardOrderSchema).max(6).readonly(),
      /**
       * The player who gives the clue.
       */
      playerIndex: playerIndexSchema,
      /**
       * The player who receives the clue.
       */
      receiverIndex: playerIndexSchema,
      type: z.literal("clue"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent once the game has ended.
       */
      currentPlayerIndex: playerIndexSchema.optional(),
      turn: turnSchema,
      type: z.literal("turn"),
    })
    .readonly(),
  z
    .strictObject({
      identity: morphedIdentitySchema,
      order: cardOrderSchema,
      type: z.literal("morph"),
    })
    .readonly(),
  z
    .strictObject({ order: cardOrderSchema, type: z.literal("unmorph") })
    .readonly(),
]);

/**
 * A number of players.
 */
export const numPlayersSchema = z.literal([2, 3, 4, 5]);

/**
 * A modifier of a variant that takes no rank, in the order that a recipe writes them. This is
 * also the order of the variant builder's rows: the rules about every clue, then about color
 * clues, rank clues, play, and the hand. See "Variant order" in `AGENTS.md`.
 */
export const recipeFlagSchema = z.enum([
  "emptyclues",
  "starved",
  "alt",
  "cowpig",
  "duck",
  "cb",
  "cm",
  "nb",
  "nm",
  "oe",
  "syn",
  "funnels",
  "chimneys",
  "allornothing",
  "deckplays",
  "updown",
  "hole",
  "sudoku",
  "extracard",
  "lesscard",
]);

/**
 * A flag after a suit ID, in the order that a recipe writes them. `dark` names the dark
 * version of the suit, which has one copy of each card. `rev` plays the suit from 5 down to 1.
 * `inv` makes the suit's cards inverted, as the cards of Orange are.
 */
export const suitFlagSchema = z.enum(["dark", "rev", "inv"]);

/**
 * The rules of a variant, from which a client builds it: its entry (see `CatalogVariant`), and
 * the entries of the suits and colors that it uses. A client needs no catalog to build it.
 */
export const variantRulesSchema = z
  .strictObject({
    /**
     * The colors that the suits and the clues use.
     */
    colors: z.array(catalogColorSchema).readonly(),
    /**
     * Each suit of the variant once, without its reversed version, which the client derives.
     */
    suits: z.array(catalogSuitSchema).min(1).max(8).readonly(),
    variant: catalogVariantSchema,
  })
  .readonly();
