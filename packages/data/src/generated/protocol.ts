// Generated from server/protocol. Run bash scripts/dev/generate-protocol.sh.
import {
  cardIdentitySchema,
  cardOrderSchema,
  catalogColorSchema,
  catalogSuitSchema,
  catalogVariantSchema,
  clueSchema,
  endConditionSchema,
  gameEventSchema,
  gameOptionsSchema,
  hypotheticalEventSchema,
  millisecondsSchema,
  numPlayersSchema,
  playerClockSchema,
  playerIndexSchema,
  timeControlSchema,
  turnSchema,
  variantIdSchema,
} from "@hanabi-live/game";
import * as z from "zod";

export const DEFAULT_MAX_PLAYERS = 5;
export const MIN_ACHIEVEMENT_PLAYERS = 3;
export const MAX_SEED_LENGTH = 32;
export const MAX_CHAT_LENGTH = 300;
export const MAX_NOTE_LENGTH = 300;
export const WEBSITE_CHAT_COMMANDS = [
  "block",
  "blocked",
  "copy",
  "friend",
  "friends",
  "link",
  "links",
  "pm",
  "pmhistory",
  "r",
  "setleader",
  "setvariant",
  "shrug",
  "sl",
  "sv",
  "tag",
  "tagsearch",
  "unblock",
  "unfriend",
  "unlink",
  "untag",
  "w",
] as const;
export const SERVER_CHAT_COMMANDS = [
  "autosplit",
  "findvariant",
  "fv",
  "id",
  "impostor",
  "kick",
  "m",
  "missing",
  "random",
  "replay",
  "sa",
  "seed",
  "split",
  "splitauto",
  "tags",
  "token",
  "uptime",
] as const;
export const MAX_CLIENT_ERROR_MESSAGE_LENGTH = 1000;
export const MAX_CLIENT_ERROR_STACK_LENGTH = 4000;
export const API_PREFIX = "/api/v1";
export const SCRIPTS_PATH = "/public/js/bundles/";
export const MAX_GAME_SEARCH_LENGTH = 100;
export const MAX_TABLE_NAME_LENGTH = 45;
export const SECONDS_PER_MINUTE = 60;
export const IDLE_WARNING_MS = 300_000;
export const TYPING_TIMEOUT_MS = 2000;
export const MAX_BASE_SECONDS = 604_800;
export const MAX_PER_TURN_SECONDS = 86_400;
export const MAX_VOLUME = 100;
export const MAX_H_GROUP_LEVEL = 25;
export const DEFAULT_BASE_SECONDS = 120;
export const DEFAULT_PER_TURN_SECONDS = 20;
export const DEFAULT_PAGE_LIMIT = 10;
export const MAX_PAGE_LIMIT = 100;
export const PAGE_SIZES = [10, 20, 50, 100] as const;
export const MAX_EFFICIENCY_MODIFIER = 60;

/**
 * An achievement that a player can unlock.
 */
const achievementIdSchema = z.enum([
  "noVariant10Wins",
  "noVariant100Wins",
  "black10Wins",
  "rainbow10Wins",
  "pink10Wins",
  "white10Wins",
  "brown10Wins",
  "omni10Wins",
  "null10Wins",
  "muddyRainbow10Wins",
  "lightPink10Wins",
  "prism10Wins",
  "orange10Wins",
  "darkSuitsWins",
  "rainbowRank10Wins",
  "pinkRank10Wins",
  "whiteRank10Wins",
  "brownRank10Wins",
  "omniRank10Wins",
  "nullRank10Wins",
  "muddyRainbowRank10Wins",
  "lightPinkRank10Wins",
  "deceptiveRank10Wins",
  "ambiguous10Wins",
  "veryAmbiguous10Wins",
  "extremelyAmbiguous10Wins",
  "dualColor5Suits10Wins",
  "dualColor6Suits10Wins",
  "criticalTwos10Wins",
  "criticalThrees10Wins",
  "criticalFours10Wins",
  "scarceOnes10Wins",
  "clueStarved10Wins",
  "colorBlind10Wins",
  "numberBlind10Wins",
  "totallyBlind10Wins",
  "cowAndPig10Wins",
  "duck10Wins",
  "oddsAndEvens10Wins",
  "reversedSuit10Wins",
  "upOrDown10Wins",
  "throwItInAHole10Wins",
  "sudoku10Wins",
  "threePlayers10Wins",
  "fourPlayers10Wins",
  "fivePlayers10Wins",
  "noVariant5Streak",
]);

/**
 * An achievement that the player just unlocked, with the game that they just finished.
 */
export const achievementUnlockedSchema = z
  .strictObject({
    description: z.string(),
    id: achievementIdSchema,
    name: z.string(),
  })
  .readonly();

/**
 * A table's ID.
 */
export const tableIdSchema = z
  .number()
  .int()
  .min(1)
  .max(9_007_199_254_740_991)
  .brand<"TableId">();

/**
 * What a user is doing, and at which table. A solo replay is private, so it does not name its
 * table.
 */
export const activitySchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("lobby") }).readonly(),
  z
    .strictObject({ tableId: tableIdSchema, type: z.literal("pregame") })
    .readonly(),
  z
    .strictObject({ tableId: tableIdSchema, type: z.literal("playing") })
    .readonly(),
  z
    .strictObject({ tableId: tableIdSchema, type: z.literal("spectating") })
    .readonly(),
  z.strictObject({ type: z.literal("soloReplay") }).readonly(),
  z
    .strictObject({ tableId: tableIdSchema, type: z.literal("sharedReplay") })
    .readonly(),
]);

/**
 * A number of things, such as games or unread messages, or a position in a list of them.
 */
const countSchema = z.number().int().min(0).max(9_007_199_254_740_991);

/**
 * A player's longest run of max scores in a row, in one variant with one number of players. It
 * counts the same games as the streak achievements.
 */
export const bestStreakSchema = z
  .strictObject({
    length: countSchema,
    numPlayers: numPlayersSchema,
    recipe: z.string().min(1),
    variantName: z.string().min(1),
  })
  .readonly();

/**
 * The users whom we have blocked. It does not include the users who have blocked us.
 */
export const blockedSchema = z
  .strictObject({ blocked: z.array(z.string().min(1)).readonly() })
  .readonly();

/**
 * A chat message's ID in `chat_log`.
 */
export const chatIdSchema = z
  .number()
  .int()
  .min(1)
  .max(9_007_199_254_740_991)
  .brand<"ChatId">();

/**
 * Who wrote a chat message.
 */
const chatAuthorSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ type: z.literal("user"), username: z.string().min(1) })
    .readonly(),
  z
    .strictObject({
      type: z.literal("discord"),
      /**
       * The Discord user who wrote the message.
       */
      username: z.string().min(1),
    })
    .readonly(),
  z.strictObject({ type: z.literal("server") }).readonly(),
]);

/**
 * Who a chat message is for, and who wrote it.
 */
const chatKindSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ author: chatAuthorSchema, type: z.literal("public") })
    .readonly(),
  z
    .strictObject({
      author: chatAuthorSchema,
      recipient: z.string().min(1),
      type: z.literal("private"),
    })
    .readonly(),
]);

/**
 * A chat message, and the table whose chat shows it.
 */
export const chatSchema = z
  .strictObject({
    /**
     * Absent for a message that the chat log does not keep, or does not keep yet.
     */
    chatId: chatIdSchema.optional(),
    kind: chatKindSchema,
    sentAt: z.iso.datetime({ precision: 3 }),
    /**
     * The table whose chat shows the message. Absent for a message that belongs to no table: a
     * message in the lobby, or a private message, which shows in the chat that the recipient has
     * open.
     */
    tableId: tableIdSchema.optional(),
    /**
     * Plain text, which the client escapes. A newline starts a new line.
     */
    text: z.string().min(1),
  })
  .readonly();
export const chatDeletedSchema = z
  .strictObject({ chatId: chatIdSchema })
  .readonly();

/**
 * The table of a table's `chatList`, and what the recipient has read there. The server does not
 * track what a user has read in the lobby.
 */
const chatListTableSchema = z
  .strictObject({
    /**
     * How many of the messages the recipient has not read.
     */
    numUnread: countSchema,
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * A chat message, without the chat that shows it. A list of messages names their chat once.
 */
const chatMessageSchema = z
  .strictObject({
    /**
     * Absent for a message that the chat log does not keep, or does not keep yet.
     */
    chatId: chatIdSchema.optional(),
    kind: chatKindSchema,
    sentAt: z.iso.datetime({ precision: 3 }),
    /**
     * Plain text, which the client escapes. A newline starts a new line.
     */
    text: z.string().min(1),
  })
  .readonly();

/**
 * The past messages of the lobby's chat or of a table's chat, which a client receives when it
 * connects or joins the table.
 */
export const chatListSchema = z
  .strictObject({
    messages: z.array(chatMessageSchema).readonly(),
    /**
     * The table whose chat this is. Absent for the lobby's chat.
     */
    table: chatListTableSchema.optional(),
  })
  .readonly();
export const chatPmHistorySchema = z
  .strictObject({ messages: z.array(chatMessageSchema).readonly() })
  .readonly();

/**
 * The most rows that one page of a list can ask for.
 */
const pageLimitSchema = z.number().int().min(1).max(100);
export const chatPmHistoryRequestSchema = z
  .strictObject({
    limit: pageLimitSchema,
    /**
     * The other user in the conversation. Absent shows the messages with everyone.
     */
    recipient: z.string().min(1).optional(),
  })
  .readonly();
export const chatPmRequestSchema = z
  .strictObject({ recipient: z.string(), text: z.string() })
  .readonly();
export const chatRequestSchema = z
  .strictObject({
    /**
     * The table whose chat the message is for. Absent means the lobby.
     */
    tableId: tableIdSchema.optional(),
    text: z.string(),
  })
  .readonly();
export const chatTypingSchema = z
  .strictObject({
    tableId: tableIdSchema,
    typing: z.boolean(),
    username: z.string().min(1),
  })
  .readonly();

/**
 * An error that the website did not catch. The server logs it and alerts its developers.
 */
export const clientErrorRequestSchema = z
  .strictObject({
    /**
     * At most `MAX_CLIENT_ERROR_MESSAGE_LENGTH` characters.
     */
    message: z.string(),
    /**
     * The stack trace, which names the script, line, and column of each call. At most
     * `MAX_CLIENT_ERROR_STACK_LENGTH` characters.
     */
    stack: z.string(),
    /**
     * Whether a translator, such as the browser's, changed the page's text. It replaces nodes
     * that React manages, which can break React.
     */
    translated: z.boolean(),
  })
  .readonly();

/**
 * Every player's clock.
 */
export const clockSchema = z
  .strictObject({
    /**
     * Absent when the game has no active player.
     */
    currentPlayerIndex: playerIndexSchema.optional(),
    /**
     * Each player's clock, in seat order.
     */
    playerTimesMs: z.array(playerClockSchema).min(2).max(5).readonly(),
    tableId: tableIdSchema,
    /**
     * How long the current turn has taken. 0 when no turn is running, such as while the game is
     * paused.
     */
    turnElapsedMs: millisecondsSchema,
    /**
     * How long each turn took, by turn, starting at turn 0. A turn whose time the server did not
     * record has 0. The list can end before the current turn.
     */
    turnTimesMs: z.array(millisecondsSchema).max(512).readonly(),
  })
  .readonly();
const playerConnectionsSchema = z.array(z.boolean()).min(2).max(5).readonly();

/**
 * Whether each player has loaded the game, in seat order. Only a game in progress sends it.
 */
export const connectionsSchema = z
  .strictObject({
    connections: playerConnectionsSchema,
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * A group of the variants that players know to be fun, which the site features, such as in the
 * "Best scores" tab of a profile. `curatedVariants.json` holds the groups. Each variant is a
 * recipe, which is its identity. A recipe that no variant has yet is a variant that the server
 * creates once a table uses it.
 */
export const curatedVariantGroupSchema = z
  .strictObject({
    /**
     * Absent for the first group, which a menu shows above the others.
     */
    label: z.string().min(1).optional(),
    recipes: z.array(z.string()).min(1).readonly(),
    /**
     * Whether a menu of the group shows the color of each variant's suit, such as Pink for
     * Pink-Ones.
     */
    showSuitColor: z.boolean(),
  })
  .readonly();

/**
 * A payload without fields, for a message whose name says everything.
 */
export const emptySchema = z.strictObject({}).readonly();
export const friendsSchema = z
  .strictObject({ friends: z.array(z.string().min(1)).readonly() })
  .readonly();

/**
 * The events of one action, such as a play, the draw after it, and the next turn. A client applies
 * them together, as one move.
 */
export const gameEventMessageSchema = z
  .strictObject({
    events: z.array(gameEventSchema).min(1).readonly(),
    tableId: tableIdSchema,
  })
  .readonly();
const notesSchema = z.array(z.string()).readonly();

/**
 * One author's notes on every card.
 */
const authorNotesSchema = z
  .strictObject({
    notes: notesSchema,
    spectator: z.boolean(),
    username: z.string().min(1),
  })
  .readonly();

/**
 * A place on a hypothetical's timeline, counting from 0. The timeline is the game's segments
 * before the segment where the hypothetical started, and then the hypothetical's states: the
 * state where it started, and the state after each of its moves. A hypothetical has fewer
 * moves than events, so the timeline is no longer than the game's actions and the
 * hypothetical's events.
 */
const hypotheticalPositionSchema = z.number().int().min(0).max(4608);

/**
 * The hypothetical that a shared replay plays through.
 */
const activeHypotheticalSchema = z
  .strictObject({
    /**
     * The hypothetical's events so far, in order.
     */
    events: z.array(hypotheticalEventSchema).readonly(),
    /**
     * The place on the hypothetical's timeline that the leader shows. Absent while the leader
     * shows its newest move.
     */
    position: hypotheticalPositionSchema.optional(),
    showDrawnCards: z.boolean(),
  })
  .readonly();

/**
 * How far a shared replay's leader moved the count of cards that the efficiency uses.
 */
const efficiencyModifierSchema = z.number().int().min(-60).max(60);

/**
 * A user's ID.
 */
export const userIdSchema = z
  .number()
  .int()
  .min(1)
  .max(2_147_483_647)
  .brand<"UserId">();

/**
 * A user, by ID and by name. A successful `/login` and `/api/v1/identity` answer with the account.
 */
export const userRefSchema = z
  .strictObject({ userId: userIdSchema, username: z.string().min(1) })
  .readonly();

/**
 * The parts of a shared replay that change while people watch it, in a game's state and in
 * `gameFinished`. They are not in the reply to `gameInitLoad`: a reply can arrive after a newer
 * `replayAction`, and would then undo it.
 */
const sharedReplayStateSchema = z
  .strictObject({
    efficiencyModifier: efficiencyModifierSchema,
    /**
     * The hypothetical that the replay plays through, if any.
     */
    hypothetical: activeHypotheticalSchema.optional(),
    /**
     * The table's owner, who leads the replay.
     */
    owner: userRefSchema,
    /**
     * The seats of the players who will not play again if the leader restarts.
     */
    restartDecliners: z.array(playerIndexSchema).max(5).readonly(),
    turn: turnSchema,
  })
  .readonly();

/**
 * A saved game's ID.
 */
export const gameIdSchema = z
  .number()
  .int()
  .min(1)
  .max(2_147_483_647)
  .brand<"GameId">();

/**
 * How the recipient views a shared replay. It does not change while they watch it. What
 * changes is in `SharedReplayState`.
 */
const sharedReplayViewSchema = z
  .strictObject({
    /**
     * Whether the recipient played the game of this shared replay at this table, so that they can
     * play it again: the leader by restarting, and the other players by saying if they are ready.
     */
    canPlayAgain: z.boolean(),
    /**
     * Absent when the game is not saved, such as an imported one.
     */
    gameId: gameIdSchema.optional(),
    /**
     * The seat that the recipient played in or shadows, if any.
     */
    ourPlayerIndex: playerIndexSchema.optional(),
    /**
     * When the replay began: when the game ended, for a review of a game just played, or when the
     * table was created, for a replay of an older game. `GameInit.startedAt` is when the game began.
     */
    replayStartedAt: z.iso.datetime({ precision: 3 }),
    /**
     * Whether the shared replay hides what happens later in the game.
     */
    spoilerFree: z.boolean(),
  })
  .readonly();

/**
 * Sent when a game ends: its players and spectators now watch its shared replay.
 */
export const gameFinishedSchema = z
  .strictObject({
    /**
     * Every card's identity, by card order. The client rebuilds the game as a replay, which needs
     * the cards that were hidden from it.
     */
    deck: z.array(cardIdentitySchema).max(60).readonly(),
    /**
     * Every event of the game, with nothing hidden. A player saw some clues without their type
     * or value, as in a "Duck" variant, and the replay shows them in full.
     */
    events: z.array(gameEventSchema).readonly(),
    finishedAt: z.iso.datetime({ precision: 3 }),
    /**
     * Every player's and spectator's notes, which the recipient may now all see.
     */
    notes: z.array(authorNotesSchema).readonly(),
    /**
     * The game's seed, which `GameInit` leaves out while the game is in progress. Absent for a
     * game with its own deck instead of a seed.
     */
    seed: z.string().min(1).optional(),
    sharedReplay: sharedReplayStateSchema,
    tableId: tableIdSchema,
    /**
     * How the recipient views the shared replay, as `GameInit.mode` would show it.
     */
    view: sharedReplayViewSchema,
  })
  .readonly();

/**
 * The rules of a variant, from which a client builds it: its entry, as `variants.json` writes
 * it, and the entries of the suits and colors that it uses. A client needs no catalog to build it.
 */
const variantRulesSchema = z
  .strictObject({
    /**
     * The colors that the suits and the clues use.
     */
    colors: z.array(catalogColorSchema).readonly(),
    /**
     * Each suit of the variant once, without its reversed version, which the client derives.
     */
    suits: z.array(catalogSuitSchema).min(1).max(6).readonly(),
    variant: catalogVariantSchema,
  })
  .readonly();

/**
 * How the recipient takes part in a game, and what that needs. `ourPlayerIndex` is the seat that
 * the recipient sees the game from.
 */
const viewModeSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      ourPlayerIndex: playerIndexSchema,
      type: z.literal("playing"),
    })
    .readonly(),
  z.strictObject({ type: z.literal("spectating") }).readonly(),
  z
    .strictObject({
      ourPlayerIndex: playerIndexSchema,
      type: z.literal("shadowing"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Absent when the game is not saved, such as an imported one.
       */
      gameId: gameIdSchema.optional(),
      /**
       * The seat that the recipient played in or shadows, if any.
       */
      ourPlayerIndex: playerIndexSchema.optional(),
      type: z.literal("soloReplay"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Whether the recipient played the game of this shared replay at this table, so that they can
       * play it again: the leader by restarting, and the other players by saying if they are ready.
       */
      canPlayAgain: z.boolean(),
      /**
       * Absent when the game is not saved, such as an imported one.
       */
      gameId: gameIdSchema.optional(),
      /**
       * The seat that the recipient played in or shadows, if any.
       */
      ourPlayerIndex: playerIndexSchema.optional(),
      /**
       * When the replay began: when the game ended, for a review of a game just played, or when the
       * table was created, for a replay of an older game. `GameInit.startedAt` is when the game began.
       */
      replayStartedAt: z.iso.datetime({ precision: 3 }),
      /**
       * Whether the shared replay hides what happens later in the game.
       */
      spoilerFree: z.boolean(),
      type: z.literal("sharedReplay"),
    })
    .readonly(),
]);

/**
 * Everything a client needs to draw a game, before its events arrive. It is the reply to
 * `gameInitLoad`.
 */
export const gameInitSchema = z
  .strictObject({
    /**
     * Whether the table chose its deal, so that the deck does not count down to a new seed.
     */
    customDeal: z.boolean(),
    /**
     * Absent while the game is in progress.
     */
    finishedAt: z.iso.datetime({ precision: 3 }).optional(),
    mode: viewModeSchema,
    options: gameOptionsSchema,
    playerNames: z.array(z.string().min(1)).min(2).max(5).readonly(),
    /**
     * Absent for a game with its own deck instead of a seed, such as an imported one. Also absent
     * while the game is in progress, unless the table chose its deal: the seed finds other games
     * on the same deck. `GameFinished` sends it when the game ends.
     */
    seed: z.string().min(1).optional(),
    startedAt: z.iso.datetime({ precision: 3 }),
    /**
     * The rules of the variant that `options.variantId` names.
     */
    variant: variantRulesSchema,
  })
  .readonly();

/**
 * A column of the public game lists, which clients sort by `sort` and filter by
 * `filter[name]`.
 */
export const gameListColumnSchema = z.enum(["gameId", "numPlayers", "score"]);

/**
 * A game's score: the cards played, or less in a variant that scores some cards lower.
 */
const scoreSchema = z.number().int().min(0).max(30);

/**
 * A saved game, as the lists of games show it: a player's history, the games on a seed, and the
 * public lists.
 */
export const gameSummarySchema = z
  .strictObject({
    endCondition: endConditionSchema,
    finishedAt: z.iso.datetime({ precision: 3 }),
    gameId: gameIdSchema,
    /**
     * The max score of the variant of `options`.
     */
    maxScore: scoreSchema,
    /**
     * How many games used this seed.
     */
    numGamesOnSeed: countSchema,
    numTurns: turnSchema,
    options: gameOptionsSchema,
    /**
     * In seat order.
     */
    playerNames: z.array(z.string().min(1)).min(2).max(5).readonly(),
    score: scoreSchema,
    seed: z.string().min(1),
    startedAt: z.iso.datetime({ precision: 3 }),
    /**
     * The game's tags, in alphabetical order.
     */
    tags: z.array(z.string()).readonly(),
    /**
     * The name of the variant of `options`.
     */
    variantName: z.string().min(1),
  })
  .readonly();

/**
 * A page of a list of games: a player's own history, the games on a seed, or a public list.
 */
export const gamePageSchema = z
  .strictObject({
    games: z.array(gameSummarySchema).readonly(),
    /**
     * How many games the list has on all of its pages.
     */
    total: countSchema,
  })
  .readonly();

/**
 * Every player's clock, in the `clock` message and in a game's state.
 */
const clockStateSchema = z
  .strictObject({
    /**
     * Absent when the game has no active player.
     */
    currentPlayerIndex: playerIndexSchema.optional(),
    /**
     * Each player's clock, in seat order.
     */
    playerTimesMs: z.array(playerClockSchema).min(2).max(5).readonly(),
    /**
     * How long the current turn has taken. 0 when no turn is running, such as while the game is
     * paused.
     */
    turnElapsedMs: millisecondsSchema,
    /**
     * How long each turn took, by turn, starting at turn 0. A turn whose time the server did not
     * record has 0. The list can end before the current turn.
     */
    turnTimesMs: z.array(millisecondsSchema).max(512).readonly(),
  })
  .readonly();

/**
 * Whether the game is paused, as one player sees it, in the `pause` message and in a game's
 * state.
 */
const pauseStateSchema = z
  .strictObject({
    /**
     * The seat that paused the game. Absent when the game is not paused.
     */
    pausingPlayerIndex: playerIndexSchema.optional(),
    /**
     * Whether the recipient asked to pause the game at their next turn.
     */
    queued: z.boolean(),
  })
  .readonly();

/**
 * A number of votes: at most one for each player.
 */
const voteCountSchema = z.number().int().min(0).max(5);

/**
 * The votes to end the game, as one player sees them, in the `votes` message and in a game's
 * state. A player sees only their own vote, so that the votes of others do not tell them what
 * their teammates think of the game.
 */
const voteStateSchema = z
  .strictObject({
    /**
     * How many votes end the game.
     */
    numVotesNeeded: voteCountSchema,
    /**
     * Whether the recipient voted.
     */
    voted: z.boolean(),
  })
  .readonly();

/**
 * The parts of a game's state that only a game in progress or only a replay has.
 */
const gamePhaseSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      clock: clockStateSchema,
      connections: playerConnectionsSchema,
      /**
       * How long until the game ends because nobody took a turn, as in `idleWarning`. Present
       * only after the table was warned.
       */
      idleRemainingMs: millisecondsSchema.optional(),
      pause: pauseStateSchema,
      type: z.literal("playing"),
      /**
       * Present for a player of the game.
       */
      votes: voteStateSchema.optional(),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * Every card's identity, by card order.
       */
      deck: z.array(cardIdentitySchema).max(60).readonly(),
      /**
       * Present for a shared replay.
       */
      sharedReplay: sharedReplayStateSchema.optional(),
      type: z.literal("replay"),
    })
    .readonly(),
]);

/**
 * A user, by ID and by name. A successful `/login` and `/api/v1/identity` answer with the account.
 */
export const spectatorSchema = z
  .strictObject({
    /**
     * The seat being shadowed, if any.
     */
    shadowingPlayerIndex: playerIndexSchema.optional(),
    userId: userIdSchema,
    username: z.string().min(1),
  })
  .readonly();

/**
 * What a client shows of a game after its setup (`GameInit`), as the recipient may see it: the
 * events so far, and the state around them. It answers `gameStateLoad`. It is an event, not the
 * reply's data, so that it arrives before the table's later messages, which build on it.
 */
export const gameStateSchema = z
  .strictObject({
    events: z.array(gameEventSchema).readonly(),
    /**
     * The notes that the recipient may see: everyone's for spectators and replay viewers, and
     * their own for a player.
     */
    notes: z.array(authorNotesSchema).readonly(),
    phase: gamePhaseSchema,
    spectators: z.array(spectatorSchema).readonly(),
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * Sent when an ongoing game is about to end because nobody has taken a turn for too long.
 */
export const idleWarningSchema = z
  .strictObject({
    /**
     * How long until the game ends, unless someone takes a turn or keeps it going. At most
     * `IDLE_WARNING_MS`.
     */
    idleRemainingMs: millisecondsSchema,
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * The typed cause of a failure that a notice reports. The clients' schema cannot describe each
 * code, so their descriptions are comments.
 */
export const noticeCodeSchema = z.enum([
  "commandFailed",
  "commandIgnored",
  "connectionLimit",
  "databaseConnectionFailed",
  "databaseConstraintFailed",
  "databaseDuplicate",
  "databaseError",
  "databaseLockTimeout",
  "databasePoolTimeout",
  "databaseQueryCancelled",
  "databaseQueryTimeout",
  "databaseReferenceConflict",
  "databaseResultInvalid",
  "databaseTransactionConflict",
  "databaseUnavailable",
  "discordAnnouncementTimeout",
  "discordChannelInvalid",
  "discordConfiguration",
  "internalOperationFailed",
  "liveStateUnavailable",
  "lobbyLoadTimeout",
  "lobbyQueueFull",
  "maintenance",
  "noAccount",
  "operationTimeout",
  "outdatedClient",
  "passwordProcessingBusy",
  "passwordProcessingFailed",
  "passwordRateLimited",
  "passwordResetRequired",
  "persistenceUncertain",
  "recordNotFound",
  "savedGameInconsistentPlayers",
  "savedGameInvalidAction",
  "savedGameInvalidSeed",
  "savedGameUnknownVariant",
  "serverDataInvalid",
  "serverDraining",
  "serverIoError",
  "serverUnavailable",
  "sessionGenerationExhausted",
  "signInRequired",
  "sessionReplaced",
  "tableFailed",
  "tableUnreadable",
  "upstreamConnectionFailed",
  "upstreamHttpError",
  "upstreamRequestInvalid",
  "upstreamResponseInvalid",
  "upstreamTimeout",
  "upstreamUnauthorized",
  "workerFailed",
]);
export const lobbyStatusSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("loading") }).readonly(),
  z
    .strictObject({
      /**
       * The typed cause of a server failure.
       */
      code: noticeCodeSchema.optional(),
      /**
       * The server's client release, with the code `outdatedClient`, so that the client can show
       * both releases.
       */
      latestVersion: z.string().min(1).optional(),
      message: z.string().min(1),
      type: z.literal("error"),
    })
    .readonly(),
  z.strictObject({ type: z.literal("ready") }).readonly(),
]);

/**
 * The kind of program that logs in, in the `/login` form and the `/ws` query. Only the website
 * (`web`) sends `version`, and the server rejects a version from another release. A `bot` login
 * marks the account as a bot, which other players see and which can play at several tables at
 * once. An `app` is a program for people, such as a mobile client. Its account is a normal
 * account.
 */
const clientKindSchema = z.enum(["web", "bot", "app"]);

/**
 * The `/login` form.
 */
export const loginRequestSchema = z
  .strictObject({
    client: clientKindSchema.prefault("web"),
    /**
     * Creates the account if the username is free. Without it, an unknown username fails with
     * `NoticeCode::NoAccount`, so that a typo does not create an account.
     */
    createAccount: z.boolean().prefault(false),
    /**
     * Sets a new password after the current one is verified. A blank value is absent, as forms
     * send a blank input.
     */
    newPassword: z.string().optional(),
    password: z.string().prefault(""),
    username: z.string().prefault(""),
    /**
     * The client's release. Only the website sends it. A blank value is absent, as forms send a
     * blank input.
     */
    version: z.string().optional(),
  })
  .readonly();

/**
 * The number of max scores at one player count, or at all of them.
 */
export const maxScoreCountSchema = z
  .strictObject({
    /**
     * The percentage of the variants that the player has a max score on, from 0 to 100.
     */
    percentage: z.number(),
    total: countSchema,
  })
  .readonly();

/**
 * A player's max scores: the total and the count at each player count.
 */
export const maxScoreSummarySchema = z
  .strictObject({
    /**
     * From the fewest players to the most.
     */
    perType: z.array(maxScoreCountSchema).min(4).max(4).readonly(),
    /**
     * The percentage of the variants and player counts that the player has a max score on, from 0
     * to 100.
     */
    percentage: z.number(),
    total: countSchema,
  })
  .readonly();

/**
 * One author's note on a single card.
 */
const authorNoteSchema = z
  .strictObject({
    spectator: z.boolean(),
    text: z.string(),
    username: z.string().min(1),
  })
  .readonly();

/**
 * A note that someone else changed, sent to the spectators who may see it.
 */
export const noteSchema = z
  .strictObject({
    note: authorNoteSchema,
    order: cardOrderSchema,
    tableId: tableIdSchema,
  })
  .readonly();
export const noteRequestSchema = z
  .strictObject({
    order: cardOrderSchema,
    tableId: tableIdSchema,
    /**
     * The server keeps at most `MAX_NOTE_LENGTH` characters of it.
     */
    text: z.string(),
  })
  .readonly();

/**
 * A problem that the client shows: an `error` message, after which the connection closes, a
 * recoverable `warning`, a lobby statistics failure, or the body of a JSON HTTP error response. The
 * text is plain text, which the client escapes; a newline starts a new line. A server failure
 * also names its typed cause, and its text ends with the diagnostic ID that its log entry carries.
 */
export const noticeSchema = z
  .strictObject({
    /**
     * The typed cause of a server failure.
     */
    code: noticeCodeSchema.optional(),
    /**
     * The server's client release, with the code `outdatedClient`, so that the client can show
     * both releases.
     */
    latestVersion: z.string().min(1).optional(),
    message: z.string().min(1),
  })
  .readonly();

/**
 * A game's options without its variant, for the payloads that name the variant by its recipe:
 * the replay format and the table requests. Missing fields take their defaults.
 */
export const optionsWithoutVariantSchema = z
  .strictObject({
    allOrNothing: z.boolean().prefault(false),
    deckPlays: z.boolean().prefault(false),
    emptyClues: z.boolean().prefault(false),
    oneExtraCard: z.boolean().prefault(false),
    oneLessCard: z.boolean().prefault(false),
    /**
     * The clock of a timed game. Absent when the game is untimed.
     */
    timeControl: timeControlSchema.optional(),
  })
  .readonly();

/**
 * The `/password-reset` request: a new password for an administrator to set.
 */
export const passwordHashRequestSchema = z
  .strictObject({ password: z.string().min(1) })
  .readonly();

/**
 * The hash of a `/password-reset` request's password.
 */
export const passwordHashResponseSchema = z
  .strictObject({ hash: z.string() })
  .readonly();

/**
 * Whether the game is paused, as one player sees it.
 */
export const pauseSchema = z
  .strictObject({
    /**
     * The seat that paused the game. Absent when the game is not paused.
     */
    pausingPlayerIndex: playerIndexSchema.optional(),
    /**
     * Whether the recipient asked to pause the game at their next turn.
     */
    queued: z.boolean(),
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * Asks to pause a timed game when the sender's turn comes, or withdraws that request. If it is
 * already their turn, a request to pause pauses the game at once.
 */
export const pauseQueueRequestSchema = z
  .strictObject({ queued: z.boolean(), tableId: tableIdSchema })
  .readonly();

/**
 * Pauses or unpauses a timed game.
 */
export const pauseRequestSchema = z
  .strictObject({ paused: z.boolean(), tableId: tableIdSchema })
  .readonly();

/**
 * What a player does on their turn: the `playerAction` command, and the turns of the replay format.
 */
const playerActionSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ order: cardOrderSchema, type: z.literal("play") })
    .readonly(),
  z
    .strictObject({ order: cardOrderSchema, type: z.literal("discard") })
    .readonly(),
  z
    .strictObject({
      clue: clueSchema,
      /**
       * The player who receives the clue.
       */
      receiverIndex: playerIndexSchema,
      type: z.literal("clue"),
    })
    .readonly(),
]);

/**
 * A turn in an ongoing game.
 */
export const playerActionRequestSchema = z
  .strictObject({ action: playerActionSchema, tableId: tableIdSchema })
  .readonly();

/**
 * A player's progress toward an achievement.
 */
const achievementSchema = z
  .strictObject({
    /**
     * When the player unlocked the achievement. Absent until they unlock it.
     */
    dateUnlocked: z.iso.datetime({ precision: 3 }).optional(),
    description: z.string(),
    /**
     * The progress that unlocks the achievement.
     */
    goal: countSchema,
    id: achievementIdSchema,
    name: z.string(),
    /**
     * How far the player has come, up to `goal`.
     */
    progress: countSchema,
    /**
     * The percentage of the players with at least one achievement who have this one, from 0 to
     * 100.
     */
    unlockedPercentage: z.number(),
  })
  .readonly();

/**
 * A player's game counts and time on their profile.
 */
export const playerStatisticsSchema = z
  .strictObject({
    /**
     * Absent until the player has a max score in a game that counts.
     */
    bestStreak: bestStreakSchema.optional(),
    dateJoined: z.iso.datetime({ precision: 3 }),
    numGames: countSchema,
    /**
     * The games that ended normally (`EndCondition::Normal`), rather than with a strikeout, a
     * timeout, or a termination.
     */
    numGamesNormal: countSchema,
    /**
     * The time that the player spent in games, in seconds.
     */
    timePlayedSeconds: countSchema,
    /**
     * The time that the player spent reviewing replays, in seconds.
     */
    timeReviewedSeconds: countSchema,
    /**
     * The time from the other two fields, in seconds.
     */
    timeTotalSeconds: countSchema,
  })
  .readonly();

/**
 * A player's profile and their max scores, from `/api/v1/scores/{username}`.
 */
export const playerScoresSchema = z
  .strictObject({
    achievements: z.array(achievementSchema).readonly(),
    maxScores: maxScoreSummarySchema,
    name: z.string().min(1),
    statistics: playerStatisticsSchema,
  })
  .readonly();

/**
 * A player's best score on a variant at one player count.
 */
const pregameBestScoreSchema = z
  .strictObject({
    /**
     * Whether the game used an option that keeps its score from counting as a normal one, such as
     * "One Extra Card".
     */
    modified: z.boolean(),
    numPlayers: numPlayersSchema,
    score: scoreSchema,
  })
  .readonly();
const pregameVariantStatsSchema = z
  .strictObject({
    /**
     * The best score at each player count that has a game, by player count.
     */
    bestScores: z.array(pregameBestScoreSchema).max(4).readonly(),
    numGames: countSchema,
  })
  .readonly();

/**
 * A pregame player's statistics: all of their games, and their games on the table's variant.
 */
const pregameStatsSchema = z
  .strictObject({ numGames: countSchema, variant: pregameVariantStatsSchema })
  .readonly();

/**
 * A user, by ID and by name. A successful `/login` and `/api/v1/identity` answer with the account.
 */
const pregamePlayerSchema = z
  .strictObject({
    /**
     * Whether this player is connected and at the table.
     */
    present: z.boolean(),
    stats: pregameStatsSchema,
    userId: userIdSchema,
    username: z.string().min(1),
  })
  .readonly();

/**
 * A table's name, player limit, options, and seed, as its owner sets them and as tables report
 * them.
 */
const tableSettingsSchema = z
  .strictObject({
    maxPlayers: numPlayersSchema,
    name: z.string(),
    options: gameOptionsSchema,
    /**
     * The end of the seed that the table chooses: "123" in a 3-player game of No Variant deals
     * `p3v0s123`. Absent when the server deals the next seed that none of the players have played.
     */
    seedSuffix: z.string().min(1).optional(),
  })
  .readonly();

/**
 * A pregame's state, sent to the people at the table.
 */
export const pregameSchema = z
  .strictObject({
    owner: userRefSchema,
    passwordProtected: z.boolean(),
    players: z.array(pregamePlayerSchema).max(5).readonly(),
    settings: tableSettingsSchema,
    tableId: tableIdSchema,
    /**
     * The rules of the variant of `settings`, as `GameInit` sends them.
     */
    variant: variantRulesSchema,
  })
  .readonly();

/**
 * An option that keeps a best score from counting as a normal one. A score with several of
 * them shows only the first in this order.
 */
const scoreModifierOptionSchema = z.enum([
  "allOrNothing",
  "oneExtraCard",
  "oneLessCard",
  "emptyClues",
  "deckPlays",
]);

/**
 * A curated variant at a player count that has no normal max score yet. See
 * `CuratedVariantGroup`.
 */
const missingScoreSchema = z
  .strictObject({
    maxScore: scoreSchema,
    modifier: scoreModifierOptionSchema.optional(),
    numPlayers: numPlayersSchema,
    /**
     * The variant's recipe, which is its identity.
     */
    recipe: z.string(),
    /**
     * The best score of the players. Absent when none of them played.
     */
    score: scoreSchema.optional(),
    variantName: z.string(),
  })
  .readonly();

/**
 * A player of a shared missing scores page.
 */
const missingScoresPlayerSchema = z
  .strictObject({
    /**
     * Whether the filters leave the player's scores out.
     */
    excluded: z.boolean(),
    name: z.string().min(1),
  })
  .readonly();

/**
 * The filters of a missing scores page. They are query parameters, so the page reloads to apply
 * them.
 */
const missingScoresFiltersSchema = z
  .strictObject({
    /**
     * Whether the filters leave out a player.
     */
    active: z.boolean(),
    players: z.array(missingScoresPlayerSchema).readonly(),
  })
  .readonly();

/**
 * A list of games on a public page, which the page loads from the matching `/api/v1` route.
 */
const publicGameListSchema = z.enum(["history", "seed", "tags", "tag"]);

/**
 * How many games with a seed reached a score, as the seed page's chart shows them.
 */
export const scoreFrequencySchema = z
  .strictObject({ numGames: countSchema, score: scoreSchema })
  .readonly();

/**
 * How hard a seed is compared to the other seeds of its variant and player count.
 */
export const seedDifficultySchema = z
  .strictObject({
    numPlayers: numPlayersSchema,
    numSeeds: countSchema,
    /**
     * The percentage of the other seeds that this seed is harder than, from 0 to 100.
     */
    percentile: z.number(),
    variantName: z.string(),
  })
  .readonly();

/**
 * The statistics of the games on a seed, from `/api/v1/seed/{seed}/stats`.
 */
export const seedStatisticsSchema = z
  .strictObject({
    averageScore: z.number(),
    difficulty: seedDifficultySchema.optional(),
    maxScore: scoreSchema,
    /**
     * The percentage of the games that reached the maximum score, from 0 to 100.
     */
    maxScoreRate: z.number(),
    numGames: countSchema,
    numMaxScores: countSchema,
    numPlayers: numPlayersSchema,
    recipe: z.string().min(1),
    variantName: z.string().min(1),
  })
  .readonly();

/**
 * A player's best score in a variant with one number of players.
 */
const playerCountScoreSchema = z
  .strictObject({
    /**
     * The first game with this score and option.
     */
    gameId: gameIdSchema,
    /**
     * The option that keeps the score from counting as a normal one, if any.
     */
    modifier: scoreModifierOptionSchema.optional(),
    numPlayers: numPlayersSchema,
    score: scoreSchema,
  })
  .readonly();

/**
 * A player's best scores in a curated variant. See `CuratedVariantGroup`.
 */
const variantBestScoresSchema = z
  .strictObject({
    maxScore: scoreSchema,
    /**
     * The variant's recipe, which is its identity.
     */
    recipe: z.string(),
    /**
     * The best score with each number of players that the player played. It is empty for a
     * variant that they did not play.
     */
    scores: z.array(playerCountScoreSchema).max(4).readonly(),
    variantName: z.string(),
  })
  .readonly();

/**
 * What the script of a public page draws: its table, and the controls and chart that go with it.
 */
export const publicPageTableSchema = z.discriminatedUnion("type", [
  z
    .strictObject({
      achievements: z.array(achievementSchema).readonly(),
      statistics: playerStatisticsSchema,
      type: z.literal("profile"),
    })
    .readonly(),
  z
    .strictObject({
      rows: z.array(variantBestScoresSchema).readonly(),
      type: z.literal("bestScores"),
    })
    .readonly(),
  z
    .strictObject({
      filters: missingScoresFiltersSchema,
      rows: z.array(missingScoreSchema).readonly(),
      type: z.literal("missingScores"),
    })
    .readonly(),
  z
    .strictObject({
      apiPath: z.string(),
      /**
       * How many games reached each score. Only a seed's page has them.
       */
      frequencies: z.array(scoreFrequencySchema).readonly().optional(),
      list: publicGameListSchema,
      /**
       * The players whose games the page lists, whom each game leaves out of its teammates.
       * Only a player's history and tagged games have them.
       */
      players: z.array(z.string().min(1)).readonly().optional(),
      /**
       * The statistics of the games on the seed. Only a seed's page has them, when it has games.
       */
      statistics: seedStatisticsSchema.optional(),
      type: z.literal("games"),
    })
    .readonly(),
]);

/**
 * Adds a user to, or removes them from, the sender's friends, links, or blocked users.
 */
export const relationshipRequestSchema = z
  .strictObject({ username: z.string() })
  .readonly();

/**
 * How a shared-replay leader changes the hypothetical.
 */
const hypotheticalControlSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start") }).readonly(),
  z.strictObject({ type: z.literal("end") }).readonly(),
  z
    .strictObject({
      events: z.array(hypotheticalEventSchema).min(1).readonly(),
      type: z.literal("events"),
    })
    .readonly(),
  z.strictObject({ type: z.literal("back") }).readonly(),
  z
    .strictObject({ show: z.boolean(), type: z.literal("showDrawnCards") })
    .readonly(),
  z
    .strictObject({
      position: hypotheticalPositionSchema.optional(),
      type: z.literal("show"),
    })
    .readonly(),
]);

/**
 * The parts of the board that a shared-replay arrow can point at, besides cards.
 */
export const replayBoardElementSchema = z.enum([
  "deck",
  "turn",
  "score",
  "maxScore",
  "clues",
  "strike1",
  "strike2",
  "strike3",
  "pace",
  "efficiency",
  "minEfficiency",
  "discardPile",
]);

/**
 * What a shared-replay arrow points at: a card, a player's name, or a part of the board.
 */
const replayArrowTargetSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ order: cardOrderSchema, type: z.literal("card") })
    .readonly(),
  z
    .strictObject({ playerIndex: playerIndexSchema, type: z.literal("player") })
    .readonly(),
  z
    .strictObject({
      element: replayBoardElementSchema,
      type: z.literal("board"),
    })
    .readonly(),
]);

/**
 * A sound effect that a shared-replay leader plays for everyone watching.
 */
export const replaySoundEffectSchema = z.enum(["buzz", "clap", "holy", "nooo"]);

/**
 * What a shared-replay leader does.
 */
const replayLeaderActionSchema = z.discriminatedUnion("type", [
  z.strictObject({ turn: turnSchema, type: z.literal("turn") }).readonly(),
  z
    .strictObject({
      /**
       * Absent to clear the arrow.
       */
      target: replayArrowTargetSchema.optional(),
      type: z.literal("arrow"),
    })
    .readonly(),
  z
    .strictObject({ sound: replaySoundEffectSchema, type: z.literal("sound") })
    .readonly(),
  z
    .strictObject({
      modifier: efficiencyModifierSchema,
      type: z.literal("efficiency"),
    })
    .readonly(),
  z
    .strictObject({
      control: hypotheticalControlSchema,
      type: z.literal("hypothetical"),
    })
    .readonly(),
]);

/**
 * A shared-replay leader's action. The leader sends it, and the server applies it and relays it to
 * everyone watching.
 */
export const replayActionSchema = z
  .strictObject({ action: replayLeaderActionSchema, tableId: tableIdSchema })
  .readonly();

/**
 * A turn, or the end of the game, in the replay format.
 */
const replayGameActionSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ order: cardOrderSchema, type: z.literal("play") })
    .readonly(),
  z
    .strictObject({ order: cardOrderSchema, type: z.literal("discard") })
    .readonly(),
  z
    .strictObject({
      clue: clueSchema,
      /**
       * The player who receives the clue.
       */
      receiverIndex: playerIndexSchema,
      type: z.literal("clue"),
    })
    .readonly(),
  z
    .strictObject({
      endCondition: endConditionSchema,
      /**
       * The player who ended the game, such as the one who timed out. Absent when no player did.
       */
      playerIndex: playerIndexSchema.optional(),
      type: z.literal("gameOver"),
    })
    .readonly(),
]);

/**
 * A game in the replay format, which the server exports and imports, and which clients copy and
 * paste. Every field is optional when importing: a seed alone determines the deck, and missing
 * options take their defaults. The server checks the game itself, such as whether the deck matches
 * the seed.
 */
export const replayGameSchema = z
  .strictObject({
    actions: z.array(replayGameActionSchema).max(512).readonly().optional(),
    /**
     * The deck, by card order. Empty deals the seed's deck.
     */
    deck: z.array(cardIdentitySchema).max(60).readonly().optional(),
    /**
     * Each player's notes.
     */
    notes: z.array(notesSchema).max(5).readonly().optional(),
    options: optionsWithoutVariantSchema.optional(),
    /**
     * Empty takes the player count from the seed and names the players "Alice", "Bob", and so on.
     */
    playerNames: z.array(z.string()).max(5).readonly().optional(),
    /**
     * Absent for a game with its own deck instead of a seed.
     */
    seed: z.string().min(1).optional(),
    /**
     * The recipe of the game's variant. Absent for No Variant.
     */
    variant: z.string().min(1).optional(),
  })
  .readonly();

/**
 * The finished game that a replay shows: one from the database, or one imported in the replay
 * format.
 */
const replaySourceSchema = z.discriminatedUnion("type", [
  z.strictObject({ gameId: gameIdSchema, type: z.literal("saved") }).readonly(),
  z
    .strictObject({ game: replayGameSchema, type: z.literal("imported") })
    .readonly(),
]);

/**
 * Who watches a replay: its creator alone, or anyone who joins it.
 */
const replayVisibilitySchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("solo") }).readonly(),
  z
    .strictObject({
      /**
       * For a saved game, spectate an existing shared replay of the same game instead of
       * creating another one, if there is one.
       */
      joinExisting: z.boolean(),
      /**
       * Hide what happens later in the game: the turn slider, jumping to the end, and future
       * strikes.
       */
      spoilerFree: z.boolean(),
      type: z.literal("shared"),
    })
    .readonly(),
]);

/**
 * A request to watch a finished game.
 */
export const replayCreateRequestSchema = z
  .strictObject({
    source: replaySourceSchema,
    visibility: replayVisibilitySchema,
  })
  .readonly();

/**
 * A request's ID, which the client chooses and the server's reply repeats.
 */
export const requestIdSchema = z
  .number()
  .int()
  .min(1)
  .max(9_007_199_254_740_991)
  .brand<"RequestId">();

/**
 * Sent before a graceful restart or stop closes the connection. The client plays the shutdown
 * sound and reconnects.
 */
export const serverShutdownSchema = z
  .strictObject({
    /**
     * Plain text explaining the downtime, present only when an administrator gave a reason. A
     * newline starts a new line.
     */
    message: z.string().min(1).optional(),
  })
  .readonly();

/**
 * The table that the "Create Game" form starts from: the last one that the user created. Missing
 * fields take their defaults.
 */
const createTableSettingsSchema = z
  .strictObject({
    maxPlayers: numPlayersSchema.prefault(5),
    /**
     * The options of that table, exactly as it had them: without a clock when it was untimed.
     */
    options: gameOptionsSchema.prefault({
      allOrNothing: false,
      deckPlays: false,
      emptyClues: false,
      oneExtraCard: false,
      oneLessCard: false,
      variantId: 0,
    }),
  })
  .readonly();

/**
 * The highest H-Group level that a user wants to play at.
 */
const hGroupLevelSchema = z.number().int().min(1).max(25);

/**
 * Which moves play a sound: every move, only the moves that start the player's turn, or none.
 */
export const soundMoveSchema = z.enum(["all", "onlyOwn", "none"]);

/**
 * The volume of the sounds, as a percentage.
 */
const volumeSchema = z.number().int().min(0).max(100);

/**
 * A user's preferences. Missing fields take their default, so stored settings only need
 * the values a user changed.
 */
export const settingsSchema = z
  .strictObject({
    colorblindMode: z.boolean().prefault(false),
    createTable: createTableSettingsSchema.prefault({
      maxPlayers: 5,
      options: {
        allOrNothing: false,
        deckPlays: false,
        emptyClues: false,
        oneExtraCard: false,
        oneLessCard: false,
        variantId: 0,
      },
    }),
    /**
     * Shows the dark theme outside of a game instead of the light one.
     */
    darkMode: z.boolean().prefault(false),
    desktopNotification: z.boolean().prefault(false),
    hGroupConventions: z.boolean().prefault(false),
    /**
     * The highest H-Group level that this user wants to play at. Absent when they did not
     * choose one; `SettingsRequest::cleared` removes it.
     */
    hGroupLevel: hGroupLevelSchema.optional(),
    keldonMode: z.boolean().prefault(false),
    /**
     * Shows games in the redesigned game screen, which is in testing. Players opt in.
     */
    newUi: z.boolean().prefault(false),
    /**
     * Lets a player choose a play or a discard before their turn comes.
     */
    preplay: z.boolean().prefault(false),
    realLifeMode: z.boolean().prefault(false),
    /**
     * Leaves out the animations that only decorate the game.
     */
    reducedMotion: z.boolean().prefault(false),
    reverseHands: z.boolean().prefault(false),
    showTimerInUntimed: z.boolean().prefault(false),
    soundMove: soundMoveSchema.prefault("all"),
    soundTimer: z.boolean().prefault(true),
    /**
     * Uses the speedrun controls: a click on a card makes a move at once.
     */
    speedrunFeatures: z.boolean().prefault(false),
    styleNumbers: z.boolean().prefault(false),
    volume: volumeSchema.prefault(50),
  })
  .readonly();

/**
 * A setting that a user can leave unset, by its name in `Settings`.
 */
const optionalSettingSchema = z.literal("hGroupLevel");

/**
 * New values for some of a user's settings. An absent setting stays as it is.
 */
const settingsChangeSchema = z
  .strictObject({
    colorblindMode: z.boolean().optional(),
    createTable: createTableSettingsSchema.optional(),
    /**
     * Shows the dark theme outside of a game instead of the light one.
     */
    darkMode: z.boolean().optional(),
    desktopNotification: z.boolean().optional(),
    hGroupConventions: z.boolean().optional(),
    /**
     * The highest H-Group level that this user wants to play at. Absent when they did not
     * choose one; `SettingsRequest::cleared` removes it.
     */
    hGroupLevel: hGroupLevelSchema.optional(),
    keldonMode: z.boolean().optional(),
    /**
     * Shows games in the redesigned game screen, which is in testing. Players opt in.
     */
    newUi: z.boolean().optional(),
    /**
     * Lets a player choose a play or a discard before their turn comes.
     */
    preplay: z.boolean().optional(),
    realLifeMode: z.boolean().optional(),
    /**
     * Leaves out the animations that only decorate the game.
     */
    reducedMotion: z.boolean().optional(),
    reverseHands: z.boolean().optional(),
    showTimerInUntimed: z.boolean().optional(),
    soundMove: soundMoveSchema.optional(),
    soundTimer: z.boolean().optional(),
    /**
     * Uses the speedrun controls: a click on a card makes a move at once.
     */
    speedrunFeatures: z.boolean().optional(),
    styleNumbers: z.boolean().optional(),
    volume: volumeSchema.optional(),
  })
  .readonly();
export const settingsRequestSchema = z
  .strictObject({
    /**
     * The optional settings to leave unset.
     */
    cleared: z.array(optionalSettingSchema).readonly().optional(),
    settings: settingsChangeSchema,
  })
  .readonly();
export const spectatorsSchema = z
  .strictObject({
    spectators: z.array(spectatorSchema).readonly(),
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * A table's progress, as a percentage of the maximum score, or of a replay's turns.
 */
const progressSchema = z.number().int().min(0).max(100);

/**
 * What a listed table is doing: waiting for its game to start, playing it, or showing a finished
 * game in a shared replay. The lobby does not list solo replays.
 */
const tablePhaseSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("pregame") }).readonly(),
  z
    .strictObject({
      /**
       * The game's score, as a percentage of the maximum score.
       */
      progress: progressSchema,
      type: z.literal("playing"),
    })
    .readonly(),
  z
    .strictObject({
      /**
       * The game that the replay shows. Absent when the game is not saved, such as an imported
       * one.
       */
      gameId: gameIdSchema.optional(),
      /**
       * The replay's turn, as a percentage of the game's turns.
       */
      progress: progressSchema,
      type: z.literal("sharedReplay"),
    })
    .readonly(),
]);

/**
 * A table in the lobby's table list.
 */
export const tableSchema = z
  .strictObject({
    owner: userRefSchema,
    passwordProtected: z.boolean(),
    phase: tablePhaseSchema,
    playerNames: z.array(z.string().min(1)).max(5).readonly(),
    settings: tableSettingsSchema,
    spectators: z.array(spectatorSchema).readonly(),
    tableId: tableIdSchema,
    /**
     * The name of the variant of `settings`, which a client does not know for a variant that the
     * server created.
     */
    variantName: z.string().min(1),
  })
  .readonly();

/**
 * A table's settings in `tableCreate`, `tableUpdate`, and `tableSettingsSuggestion`:
 * `TableSettings` with the variant named by its recipe.
 */
export const tableSettingsRequestSchema = z
  .strictObject({
    maxPlayers: numPlayersSchema,
    name: z.string(),
    options: optionsWithoutVariantSchema.prefault({
      allOrNothing: false,
      deckPlays: false,
      emptyClues: false,
      oneExtraCard: false,
      oneLessCard: false,
    }),
    /**
     * See `TableSettings`.
     */
    seedSuffix: z.string().min(1).optional(),
    /**
     * The recipe of the table's variant. The server uses the variant of the recipe, or of the same
     * suits in another order, or creates it. Absent for No Variant.
     */
    variant: z.string().min(1).optional(),
  })
  .readonly();
export const tableCreateRequestSchema = z
  .strictObject({
    /**
     * Absent for a table without a password.
     */
    password: z.string().min(1).optional(),
    settings: tableSettingsRequestSchema,
  })
  .readonly();
export const tableJoinRequestSchema = z
  .strictObject({
    /**
     * Absent when the user gives no password.
     */
    password: z.string().min(1).optional(),
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * What the recipient enters at a table: its pregame, a game that started just now, a game in
 * progress, or the replay of a finished game.
 */
const tableStageSchema = z.enum([
  "pregame",
  "justStarted",
  "playing",
  "replay",
]);

/**
 * Sent when the recipient enters a table's screen: its pregame or its game.
 */
export const tableJoinedSchema = z
  .strictObject({ stage: tableStageSchema, tableId: tableIdSchema })
  .readonly();

/**
 * A table's new owner, who also leads its shared replay. The server sends it to everyone at the
 * table when the owner changes.
 */
export const tableOwnerSchema = z
  .strictObject({ owner: userRefSchema, tableId: tableIdSchema })
  .readonly();

/**
 * A payload that names only a table: a request about the table, or a message about it.
 */
export const tableRefSchema = z
  .strictObject({ tableId: tableIdSchema })
  .readonly();

/**
 * A player in a shared replay saying whether they will play again if the leader restarts.
 */
export const tableRestartDeclineRequestSchema = z
  .strictObject({ declined: z.boolean(), tableId: tableIdSchema })
  .readonly();

/**
 * The seats of the players in a shared replay who will not play again if the leader restarts.
 */
export const tableRestartDeclinersSchema = z
  .strictObject({
    restartDecliners: z.array(playerIndexSchema).max(5).readonly(),
    tableId: tableIdSchema,
  })
  .readonly();
export const tableRestartRequestSchema = z
  .strictObject({
    /**
     * Starts the new game at once with the same players. Otherwise, the new table waits in its
     * pregame, so that people can join or leave first.
     */
    startNow: z.boolean(),
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * The owner handing the table, and the lead of its shared replay, to another user at it.
 */
export const tableSetOwnerRequestSchema = z
  .strictObject({ tableId: tableIdSchema, userId: userIdSchema })
  .readonly();

/**
 * Settings for a table that the server suggests to its owner, such as a variant from
 * `/findvariant` or the options that another player proposes. The client shows them in the
 * table's chat with a button that applies them.
 */
export const tableSettingsSuggestionSchema = z
  .strictObject({
    settings: tableSettingsRequestSchema,
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * A table to spectate, and the seat to shadow there, if any.
 */
export const tableSpectateRequestSchema = z
  .strictObject({
    /**
     * The seat to shadow, if any.
     */
    shadowingPlayerIndex: playerIndexSchema.optional(),
    tableId: tableIdSchema,
  })
  .readonly();
export const tableStartRequestSchema = z
  .strictObject({
    /**
     * The players that the owner saw seated. The server ignores a start from an outdated view.
     */
    intendedPlayerIds: z.array(userIdSchema).max(5).readonly(),
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * Casts or takes back the sender's vote to end the game.
 */
export const tableTerminateVoteRequestSchema = z
  .strictObject({ tableId: tableIdSchema, voted: z.boolean() })
  .readonly();
export const tableUpdateRequestSchema = z
  .strictObject({
    settings: tableSettingsRequestSchema,
    tableId: tableIdSchema,
  })
  .readonly();

/**
 * Adds or removes one tag on the table's game.
 */
export const tagRequestSchema = z
  .strictObject({
    tableId: tableIdSchema,
    /**
     * At most `MAX_TAG_LENGTH` characters. The server answers a longer or blank tag with a
     * warning.
     */
    tag: z.string(),
  })
  .readonly();
export const tagSearchRequestSchema = z
  .strictObject({
    /**
     * At most `MAX_TAG_LENGTH` characters. The server answers a longer or blank tag with a
     * warning.
     */
    tag: z.string(),
  })
  .readonly();

/**
 * A user's presence in the lobby's user list.
 */
export const userSchema = z
  .strictObject({
    activity: activitySchema,
    bot: z.boolean(),
    hGroupConventions: z.boolean(),
    /**
     * The highest H-Group level that this user wants to play at. Absent when they did not choose
     * one.
     */
    hGroupLevel: hGroupLevelSchema.optional(),
    inactive: z.boolean(),
    userId: userIdSchema,
    username: z.string().min(1),
  })
  .readonly();
export const userInactiveRequestSchema = z
  .strictObject({ inactive: z.boolean() })
  .readonly();
export const userRemovedSchema = z
  .strictObject({ userId: userIdSchema })
  .readonly();

/**
 * A variant in `/api/v1/variants`.
 */
export const variantListEntrySchema = z
  .strictObject({ name: z.string().min(1), recipe: z.string().min(1) })
  .readonly();

/**
 * Every variant in `/api/v1/variants`, keyed by variant ID.
 */
export const variantListSchema = z
  .record(z.string(), variantListEntrySchema)
  .readonly();

/**
 * The variant that a `variantPreview` request names.
 */
export const variantPreviewSchema = z
  .strictObject({
    maxScore: scoreSchema,
    name: z.string().min(1),
    recipe: z.string().min(1),
    /**
     * Absent for a recipe that no variant has yet. The server creates its variant when a table
     * first uses it.
     */
    variantId: variantIdSchema.optional(),
  })
  .readonly();

/**
 * Asks which variant a recipe, an ID, or a name is. It creates no variant.
 */
export const variantPreviewRequestSchema = z.discriminatedUnion("type", [
  z
    .strictObject({ recipe: z.string().min(1), type: z.literal("recipe") })
    .readonly(),
  z
    .strictObject({ type: z.literal("id"), variantId: variantIdSchema })
    .readonly(),
  z
    .strictObject({ name: z.string().min(1), type: z.literal("name") })
    .readonly(),
]);

/**
 * The votes to end the game, as one player sees them.
 */
export const votesSchema = z
  .strictObject({
    /**
     * How many votes end the game.
     */
    numVotesNeeded: voteCountSchema,
    tableId: tableIdSchema,
    /**
     * Whether the recipient voted.
     */
    voted: z.boolean(),
  })
  .readonly();

/**
 * The first message after connecting.
 */
export const welcomeSchema = z
  .strictObject({
    /**
     * The users whom we have blocked, as in [`Blocked`].
     */
    blocked: z.array(z.string().min(1)).readonly(),
    firstTimeUser: z.boolean(),
    friends: z.array(z.string().min(1)).readonly(),
    muted: z.boolean(),
    /**
     * Ongoing games the user is a player in.
     */
    playingAtTables: z.array(tableIdSchema).readonly(),
    settings: settingsSchema,
    /**
     * The tables that the user spectated and did not leave, newest table first, each with the seat
     * they shadowed there, if any. A user who closes the page while spectating stays at that table,
     * so this can list more than one. The client sends one back as a `tableSpectate` request to
     * return to it.
     */
    spectatingAtTables: z.array(tableSpectateRequestSchema).readonly(),
    /**
     * The tables in the lobby. The `table` and `tableRemoved` events change the list.
     */
    tables: z.array(tableSchema).readonly(),
    userId: userIdSchema,
    username: z.string().min(1),
    /**
     * The users who are online. The `user` and `userRemoved` events change the list.
     */
    users: z.array(userSchema).readonly(),
  })
  .readonly();
export const CLIENT_REQUEST_SCHEMAS = {
  blockAdd: relationshipRequestSchema,
  blockRemove: relationshipRequestSchema,
  chat: chatRequestSchema,
  chatPm: chatPmRequestSchema,
  chatPmHistory: chatPmHistoryRequestSchema,
  chatRead: tableRefSchema,
  chatTyping: tableRefSchema,
  clientError: clientErrorRequestSchema,
  friendAdd: relationshipRequestSchema,
  friendRemove: relationshipRequestSchema,
  gameInitLoad: tableRefSchema,
  gameLoaded: tableRefSchema,
  gameStateLoad: tableRefSchema,
  idleReset: tableRefSchema,
  linkAdd: relationshipRequestSchema,
  linkList: emptySchema,
  linkRemove: relationshipRequestSchema,
  note: noteRequestSchema,
  pause: pauseRequestSchema,
  pauseQueue: pauseQueueRequestSchema,
  playerAction: playerActionRequestSchema,
  replayAction: replayActionSchema,
  replayCreate: replayCreateRequestSchema,
  settings: settingsRequestSchema,
  tableCreate: tableCreateRequestSchema,
  tableJoin: tableJoinRequestSchema,
  tableLeave: tableRefSchema,
  tableReattend: tableRefSchema,
  tableRestart: tableRestartRequestSchema,
  tableRestartDecline: tableRestartDeclineRequestSchema,
  tableSetOwner: tableSetOwnerRequestSchema,
  tableSpectate: tableSpectateRequestSchema,
  tableStart: tableStartRequestSchema,
  tableTerminate: tableRefSchema,
  tableTerminateVote: tableTerminateVoteRequestSchema,
  tableUnattend: tableRefSchema,
  tableUpdate: tableUpdateRequestSchema,
  tagAdd: tagRequestSchema,
  tagRemove: tagRequestSchema,
  tagSearch: tagSearchRequestSchema,
  userInactive: userInactiveRequestSchema,
  variantPreview: variantPreviewRequestSchema,
} as const;
export const REPLY_SCHEMAS = {
  chatPmHistory: chatPmHistorySchema,
  gameInitLoad: gameInitSchema,
  variantPreview: variantPreviewSchema,
} as const;
export const SERVER_EVENT_SCHEMAS = {
  achievementUnlocked: achievementUnlockedSchema,
  blocked: blockedSchema,
  chat: chatSchema,
  chatDeleted: chatDeletedSchema,
  chatList: chatListSchema,
  chatTyping: chatTypingSchema,
  clock: clockSchema,
  connections: connectionsSchema,
  error: noticeSchema,
  friends: friendsSchema,
  gameEvent: gameEventMessageSchema,
  gameFinished: gameFinishedSchema,
  gameState: gameStateSchema,
  idleReset: tableRefSchema,
  idleWarning: idleWarningSchema,
  lobbyStatus: lobbyStatusSchema,
  note: noteSchema,
  pause: pauseSchema,
  pregame: pregameSchema,
  replayAction: replayActionSchema,
  serverShutdown: serverShutdownSchema,
  spectators: spectatorsSchema,
  table: tableSchema,
  tableJoined: tableJoinedSchema,
  tableLeft: tableRefSchema,
  tableOwner: tableOwnerSchema,
  tableRemoved: tableRefSchema,
  tableRestartDecliners: tableRestartDeclinersSchema,
  tableSettingsSuggestion: tableSettingsSuggestionSchema,
  user: userSchema,
  userRemoved: userRemovedSchema,
  votes: votesSchema,
  warning: noticeSchema,
  welcome: welcomeSchema,
} as const;
export type ClientRequest = keyof typeof CLIENT_REQUEST_SCHEMAS;
export type ClientRequestData = {
  [Name in ClientRequest]: z.infer<(typeof CLIENT_REQUEST_SCHEMAS)[Name]>;
};
export type ServerEvent = keyof typeof SERVER_EVENT_SCHEMAS;
export type ServerEventData = {
  [Name in ServerEvent]: z.infer<(typeof SERVER_EVENT_SCHEMAS)[Name]>;
};
/** The data of the reply to each client request, or undefined for a reply without data. */
export type ReplyData = {
  [Name in ClientRequest]: Name extends keyof typeof REPLY_SCHEMAS
    ? z.infer<(typeof REPLY_SCHEMAS)[Name]>
    : undefined;
};
