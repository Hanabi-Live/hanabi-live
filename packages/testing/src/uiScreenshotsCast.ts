// The accounts of "uiScreenshots.ts" and the games that they play. They use the client protocol,
// not a browser, so that the setup of a state is fast.

/* eslint-disable no-await-in-loop -- The accounts send their requests in order. */

import type { playerActionRequestSchema, UserId } from "@hanabi-live/data";
import { DEFAULT_MAX_PLAYERS, SERVER_EVENT_SCHEMAS } from "@hanabi-live/data";
import type {
  CardOrder,
  ClueRank,
  ColorIndex,
  PlayerIndex,
  Rank,
} from "@hanabi-live/game";
import {
  getNumCopiesOfCard,
  getTotalCardsInDeck,
  getVariantByRecipe,
  isValidClueRank,
  MAX_CLUES,
  MAX_RANK,
  MAX_STRIKES,
  START_CARD_RANK,
} from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import type * as z from "zod";
import type { SocketClient } from "./mainProcessSupport.ts";
import {
  connectClient,
  entersGame,
  loadGame,
  login,
  ourPlayerIndex,
} from "./mainProcessSupport.ts";

/** The seed of the first seeded game: two players, the variant with ID 0, and the first seed. */
export const SEED = "p2v0s1";

/**
 * How many games the seed saves. Each has the next seed, from the first. The replay states show the
 * last one.
 */
const NUM_SEEDED_GAMES = 3;

/** The tag that the seeded games have, for the tagged games pages. */
const TAG = "layered finesse";

/** The accounts that watch the open table, and Bob's game. */
const SPECTATOR_NAMES = ["Carol", "Dave", "Erin", "Frank"] as const;

/** The accounts that play a game and review another in the lobby. */
const LOBBY_GAME_NAMES = ["Mallory", "Nora", "Oscar", "Peggy"] as const;

/** The player whose "Best scores" tab the screenshots show, with the scores that the seed gives. */
export const BEST_SCORES_USERNAME = LOBBY_GAME_NAMES[2];

/** The account that owns the open table and plays Bob's game with the browser's account. */
export const BOB = "Bob";

/**
 * The accounts that also play Bob's game when it has more than two players. One name is as long as
 * a username can be with the suffix of a cast, so that a crowded table shows how a long name fits.
 */
const OTHER_PLAYER_NAMES = ["Ivan_Wolfgang", "Heidi", "Grace"] as const;

/** The variant of the open table. */
export const LONG_VARIANT_RECIPE = "r-y-g-b-p-or_1ra";

/** A variant whose clues show as animals, since players hear them only as "moo" and "oink". */
export const ANIMAL_CLUE_VARIANT_RECIPE = "r-y-g-b-p-t_cowpig";

/** A variant with suits of two colors, whose play stacks have labels that name their suits. */
export const DUAL_COLOR_VARIANT_RECIPE = "peach-cardinal-lime-cyan-indigo";

/** A variant whose played cards go into a hole, so that the players cannot see their strikes. */
export const HOLE_VARIANT_RECIPE = "r-y-g-b-p_hole";

/**
 * A variant with an inverted suit, a reversed and inverted suit, and the orange suit, whose cards
 * show the sign of an inverted suit beside or instead of the arrow, or not at all.
 */
export const INVERTED_VARIANT_RECIPE = "r-y-g.inv-b-or-ra.rev.inv";

/**
 * The variants of Bob's games, with the IDs that their seeds deal from. `LONG_VARIANT_RECIPE` has
 * the ID that it has on hanab.live, for which `BOBS_GAME_SEED_SUFFIX` was chosen. The IDs are above
 * those of the curated variants, which the server creates when it starts.
 */
export const BOBS_GAME_VARIANT_IDS: ReadonlyMap<string, number> = new Map([
  [ANIMAL_CLUE_VARIANT_RECIPE, 87],
  [DUAL_COLOR_VARIANT_RECIPE, 82],
  [HOLE_VARIANT_RECIPE, 104],
  [LONG_VARIANT_RECIPE, 2217],
]);

/**
 * The seed of Bob's game, so that every state deals the same cards. Each player has a card that the
 * team can play, and the account has one that it cannot.
 */
const BOBS_GAME_SEED_SUFFIX = "1";

/** The clock of a timed game of Bob's. */
const TIME_CONTROL = {
  baseSeconds: 300,
  perTurnSeconds: 20,
} as const;

/** The H-Group level that the account at the open table chooses. */
export const H_GROUP_LEVEL = 3;

/** The account that the browser logs in with. Others play the seeded games. */
export const USERNAME = "Alice";

/** The name of the table of `openLockedTable`, which has a password. */
export const LOCKED_TABLE_NAME = "Locked table";

/** A game of five other accounts, which the browser's account watches. */
interface WatchedGame {
  /** A player writes a note on a card: Bob, or the player at an index of the seats. */
  readonly writeNote: (order: CardOrder, text: string, seat?: number) => void;
}

/** Bob's game with the browser's account. */
interface BobsGame {
  /**
   * The player whose turn it is plays a card that the team can play now, or one that it cannot. The
   * account can move only until the page loads.
   */
  readonly play: (
    player: "account" | "bob",
    playable: boolean,
  ) => Promise<void>;
  /** The account plays a card, Bob plays one, and the account misplays one. */
  readonly playAndMisplay: () => Promise<void>;
  /** The players misplay a card on each turn until the game ends. */
  readonly strikeOut: () => Promise<void>;
  /**
   * The account and Bob write a note on a card that the player whose turn it is can play, and then
   * that player plays it. The account can do this only until the page loads.
   */
  readonly playWithNotes: (notes: readonly [string, string]) => Promise<void>;
  /**
   * Each player in turn discards their oldest card that the team can lose, for the given number of
   * turns. When the team has every clue token, the player gives a clue instead: a rank clue, or,
   * with `mixClueTypes`, a color clue and a rank clue in turn. A color clue names the card's suit
   * index, so the variant's clue colors must match its suits.
   */
  readonly discardTurns: (
    turns: number,
    options?: { readonly mixClueTypes?: boolean },
  ) => Promise<void>;
  /**
   * The players before the account discard as in `discardTurns`, until it is the account's turn.
   */
  readonly discardUntilAccountsTurn: () => Promise<void>;
  /**
   * Each player in turn gives the next player a rank clue, until it is the account's turn and the
   * team has no clue tokens. A player with no clue to give discards as in `discardTurns`.
   */
  readonly spendClues: () => Promise<void>;
  /**
   * The players clue and discard in turn until it is the account's turn, the team has every clue
   * token, and the discard pile has cards.
   */
  readonly returnToMaxClues: () => Promise<void>;
  /**
   * The players take turns until the deck is empty:
   * each plays a card if they can, or else discards a card that the team can lose, or else gives a
   * clue.
   */
  readonly emptyDeck: () => Promise<void>;
  /**
   * Bob gives the account a rank clue that touches its newest card, the account discards its oldest
   * card, and Bob gives a clue that misses the newest card.
   */
  readonly clueTwice: () => Promise<void>;
  /**
   * Two players in turn clue the hand of a player who is not the account. The first gives a rank
   * clue. The second gives a color clue that touches a card of the first clue and a card that no
   * clue touched.
   */
  readonly clueAgain: () => Promise<void>;
  /** The card that the first clue of `clueTwice` touched. */
  readonly cluedCard: () => CardOrder | undefined;
  /** A note that names a card's identity, such as "r3". */
  readonly identityNote: (order: CardOrder) => Promise<string>;
  /**
   * The account writes a note on each card in its hand. It can do this only until the page loads.
   */
  readonly noteHand: (text: string) => Promise<void>;
  /**
   * In a timed game, the account pauses it on its turn. It can do this only until the page loads.
   */
  readonly pause: () => Promise<void>;
  /** Bob ends the game, which turns it into a shared replay that he leads. */
  readonly end: () => Promise<void>;
  /** Makes the browser's account the leader of the shared replay. */
  readonly passLeader: () => void;
  /** Bob, who leads the shared replay, loses his connection. */
  readonly disconnectBob: () => void;
  /** Bob, who leads the shared replay, starts a hypothetical that everyone watches. */
  readonly startHypothetical: () => void;
  /**
   * Bob, who leads the shared replay, gives a clue in his hypothetical that touches no cards. The
   * server does not check the moves of a hypothetical, so the clue does not need to be legal.
   */
  readonly giveHypotheticalClue: (
    giver: PlayerIndex,
    receiver: PlayerIndex,
    turn: number,
  ) => void;
  /** Bob, who leads the shared replay, takes everyone who follows him to a segment. */
  readonly showSegment: (segment: number) => void;
  /**
   * Bob, who leads the shared replay, points an arrow at a card, a player's name, or the discard
   * pile for everyone who follows him.
   */
  readonly showArrow: (
    target:
      | { type: "card"; order: CardOrder }
      | { type: "player"; playerIndex: PlayerIndex }
      | { type: "board"; element: "discardPile" },
  ) => void;
  /**
   * Tells the leader of the shared replay whether Bob will play again. It returns once the server
   * has told the others.
   */
  readonly setReady: (ready: boolean) => Promise<void>;
}

/**
 * The accounts of one browser page, which it uses for the isolated states, and the games that they
 * set up. Each cast has names of its own, so that casts can run at the same time.
 */
export interface Cast {
  /** The session cookie of the browser's account. */
  readonly cookie: string;
  /** The name of one of the cast's accounts, such as `BOB`. Each cast adds its own suffix. */
  readonly name: (base: string) => string;
  /**
   * A saved game of the browser's account, which deals the same cards as the last seeded game, and
   * has the same moves.
   */
  readonly replayId: number;
  /** Sets whether the browser's account sees the New UI. */
  readonly setNewUi: (newUi: boolean) => Promise<void>;
  /**
   * Starts Bob's game, where the browser's account plays. It has two to five players, and the
   * variant of Bob's table unless the state asks for another.
   */
  readonly startBobsGame: (
    numPlayers: number,
    options?: {
      readonly variantRecipe?: string;
      readonly showClocks?: boolean;
      readonly colorblindMode?: boolean;
      readonly timed?: boolean;
      /** Whether every player chooses an H-Group level, and Bob's is the lowest. */
      readonly hGroupLevels?: boolean;
    },
  ) => Promise<BobsGame>;
  readonly bobsGame: () => BobsGame;
  /** Bob opens a table with a password, which the browser's account does not join. */
  readonly openLockedTable: () => Promise<void>;
  /** Starts a five-player game that Bob leads, which the browser's account watches. */
  readonly startWatchedGame: () => Promise<WatchedGame>;
  readonly watchedGame: () => WatchedGame;
  /** Disconnects the browser's account after the setup of a state, so that the page can connect. */
  readonly disconnectAccount: () => void;
  /** Saves a game of each variant, in this order, which the browser's account plays with Bob. */
  readonly saveGames: (variantRecipes: readonly string[]) => Promise<void>;
  /** Closes the table of the last state and disconnects its accounts. */
  readonly closeState: () => Promise<void>;
}

type Peer = SocketClient & { readonly userId: UserId };

async function connect(
  address: string,
  username: string,
  bot = false,
): Promise<Peer> {
  const { welcome, ...peer } = await connectClient(
    address,
    await login(address, username, bot),
    bot,
  );
  return {
    ...peer,
    userId: welcome.userId,
  };
}

/** The events of a game, as a peer sees them. A spectator sees every card. */
async function loadEvents(peer: Peer, tableId: number) {
  peer.send("gameStateLoad", { tableId });
  const { events } = await peer.receive(
    "gameState",
    SERVER_EVENT_SCHEMAS.gameState,
  );
  return events;
}

type GameEvents = Awaited<ReturnType<typeof loadEvents>>;

/** Starts a table's game and loads it for each of its players. Returns each player's seat. */
async function startTable(
  owner: Peer,
  players: readonly Peer[],
  tableId: number,
): Promise<ReadonlyMap<Peer, number>> {
  owner.send("tableStart", {
    tableId,
    intendedPlayerIds: players.map((peer) => peer.userId),
  });
  const seats = await Promise.all(
    players.map(async (peer) => {
      await peer.receive(
        "tableJoined",
        SERVER_EVENT_SCHEMAS.tableJoined,
        entersGame,
      );
      const { init } = await loadGame(peer, tableId);
      const index = ourPlayerIndex(init);
      assertDefined(index, "The game has no seat for the account.");
      return [peer, index] as const;
    }),
  );
  return new Map(seats);
}

/**
 * Makes every account leave a table, which closes it. The first account must still attend it, and
 * gets the lobby's message that the table is gone.
 */
async function closeTable(peers: readonly Peer[], tableId: number) {
  for (const peer of peers) {
    peer.send("tableUnattend", { tableId });
  }
  const [first] = peers;
  assertDefined(first, "No account attends the table.");
  await first.receive(
    "tableRemoved",
    SERVER_EVENT_SCHEMAS.tableRemoved,
    (data) => data.tableId === tableId,
  );
}

/** Starts a game between two players. Returns the table and each player's seat. */
async function startGame(
  alice: Peer,
  bob: Peer,
  name: string,
  suffix: string,
  variantRecipe?: string,
) {
  alice.send("tableCreate", {
    settings: {
      name,
      maxPlayers: DEFAULT_MAX_PLAYERS,
      options: variantRecipe === undefined ? {} : { variantRecipe },
      seedSuffix: suffix,
    },
  });
  const { tableId } = await alice.receive(
    "tableJoined",
    SERVER_EVENT_SCHEMAS.tableJoined,
  );
  bob.send("tableJoin", { tableId });
  await bob.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
  const seats = await startTable(alice, [alice, bob], tableId);
  return {
    tableId,
    seats,
  };
}

/**
 * Plays one turn of a game between two players and ends it, so that it is saved. The pages of tags
 * show it if it has the tag. The players leave its shared replay unless `stay` is set.
 */
async function playGame(
  alice: Peer,
  bob: Peer,
  suffix: string,
  tag: boolean,
  stay = false,
  variantRecipe?: string,
): Promise<number> {
  const { tableId, seats } = await startGame(
    alice,
    bob,
    "Seeded game",
    suffix,
    variantRecipe,
  );
  const first = [...seats].find(([, index]) => index === 0)?.[0];
  assertDefined(first, "Neither player goes first.");
  const events = await loadEvents(first, tableId);
  const card = events.find(
    (action) => action.type === "draw" && action.playerIndex === 0,
  );
  if (card?.type !== "draw") {
    throw new Error("The first player has no cards.");
  }
  first.send("playerAction", {
    tableId,
    action: {
      type: "play",
      order: card.order,
    },
  });
  await first.receive("gameEvent", SERVER_EVENT_SCHEMAS.gameEvent);
  alice.send("tableTerminate", { tableId });
  const finished = await alice.receive(
    "gameFinished",
    SERVER_EVENT_SCHEMAS.gameFinished,
  );
  assertDefined(finished.view.gameId, "The seeded game was not saved.");
  if (tag) {
    alice.send("tagAdd", {
      tableId,
      tag: TAG,
    });
  }
  // The players are now in a shared replay of the game. Leave it, or the browser would join it.
  if (!stay) {
    await closeTable([bob, alice], tableId);
  }
  return finished.view.gameId;
}

export interface Seed {
  /** The last game that the seed saved. */
  readonly replayId: number;
  /** The session cookie of the browser's account in the states that are not isolated. */
  readonly cookie: string;
  /**
   * Closes the open table and disconnects the accounts there, so that casts can use their names.
   */
  readonly closeOpenTable: () => Promise<void>;
  readonly peers: readonly Peer[];
}

/**
 * Saves a few games. Leaves another account and a bot at an open table that has options and
 * spectators, so that the lobby shows a lobby chat message and the tabs of the online users list,
 * and the pregame screen shows a bot.
 */
export async function seed(address: string): Promise<Seed> {
  let replayId = 0;
  // Each game gets new connections, so that the server's messages about one game cannot affect the
  // next.
  for (let i = 1; i <= NUM_SEEDED_GAMES; i++) {
    const alice = await connect(address, USERNAME);
    const bob = await connect(address, BOB);
    replayId = await playGame(alice, bob, i.toString(), true);
    alice.socket.close();
    bob.socket.close();
  }

  const bob = await connect(address, BOB);
  const tableId = await createBobsTable(bob, `${BOB}'s table`);
  bob.send("chat", { text: "Hello from the seeded lobby." });
  const spectators = await spectate(address, SPECTATOR_NAMES, tableId);
  const lobbyPeers = await seedLobbyGames(address);
  const bot = await connect(address, "Robot", true);
  bot.send("tableJoin", { tableId });
  await bot.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
  const cookie = await login(address, USERNAME);

  return {
    replayId,
    cookie,
    closeOpenTable: async () => {
      // The table ends only when no player is left at it.
      bot.send("tableLeave", { tableId });
      await bot.receive("tableLeft", SERVER_EVENT_SCHEMAS.tableLeft);
      bob.send("tableLeave", { tableId });
      await bob.receive(
        "tableRemoved",
        SERVER_EVENT_SCHEMAS.tableRemoved,
        (data) => data.tableId === tableId,
      );
      for (const peer of [bob, ...spectators]) {
        peer.socket.close();
      }
    },
    peers: [bob, ...spectators, ...lobbyPeers, bot],
  };
}

/**
 * Other accounts play a game and review another, so that the lobby shows a row of each kind. They
 * stay until the end, and the lobby is the only screen that shows them.
 */
async function seedLobbyGames(address: string): Promise<readonly Peer[]> {
  const [malloryName, noraName, oscarName, peggyName] = LOBBY_GAME_NAMES;
  const mallory = await connect(address, malloryName);
  const nora = await connect(address, noraName);
  const oscar = await connect(address, oscarName);
  const peggy = await connect(address, peggyName);
  await startGame(mallory, nora, `${malloryName}'s table`, "lobby-game");
  await playGame(oscar, peggy, "lobby-replay", false, true);
  return [mallory, nora, oscar, peggy];
}

/**
 * Bob creates his table: a game of a variant with a long name and six suits, so that the screens
 * show how they fit both, unless a state asks for another variant. Returns the table.
 */
async function createBobsTable(
  bob: Peer,
  name: string,
  seedSuffix?: string,
  variantRecipe = LONG_VARIANT_RECIPE,
  timed = false,
): Promise<number> {
  bob.send("settings", {
    settings: {
      hGroupConventions: true,
      hGroupLevel: H_GROUP_LEVEL,
    },
  });
  bob.send("tableCreate", {
    settings: {
      name,
      maxPlayers: DEFAULT_MAX_PLAYERS,
      options: {
        variantRecipe,
        ...(timed && { timeControl: TIME_CONTROL }),
      },
      ...(seedSuffix !== undefined && { seedSuffix }),
    },
  });
  const { tableId } = await bob.receive(
    "tableJoined",
    SERVER_EVENT_SCHEMAS.tableJoined,
  );
  return tableId;
}

/**
 * Has accounts watch a table. There are more than the game screen's chat header names, so that it
 * offers to show the rest.
 */
async function spectate(
  address: string,
  names: readonly string[],
  tableId: number,
): Promise<readonly Peer[]> {
  const spectators: Peer[] = [];
  for (const name of names) {
    const spectator = await connect(address, name);
    spectator.send("tableSpectate", { tableId });
    await spectator.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
    spectators.push(spectator);
  }
  return spectators;
}

/** The name of an account in a cast. The first cast has the plain names. */
function castName(name: string, castIndex: number): string {
  return castIndex === 0 ? name : `${name}${castIndex + 1}`;
}

/** The turn of a game, and the seat of the player whose turn it is. */
function readTurn(events: GameEvents) {
  const turn = events.findLast((event) => event.type === "turn");
  return turn?.type === "turn"
    ? {
        turn: turn.turn,
        player: turn.currentPlayerIndex ?? 0,
      }
    : {
        turn: 0,
        player: 0,
      };
}

/**
 * How many clue tokens the team has, as the server counts them in a variant with no rule of its own
 * about them. A clue costs a token. A discard and the play of the last card of a suit each give one
 * back, unless the team has them all.
 */
function countClues(events: GameEvents): number {
  let clues = MAX_CLUES;
  for (const event of events) {
    if (event.type === "clue") {
      clues--;
    } else if (
      event.type === "discard"
      || (event.type === "play" && event.identity?.rank === MAX_RANK)
    ) {
      clues = Math.min(clues + 1, MAX_CLUES);
    }
  }
  return clues;
}

/** Creates the accounts of a cast. */
export async function createCast(
  address: string,
  castIndex: number,
  seeded: Pick<Seed, "replayId">,
): Promise<Cast> {
  function name(base: string) {
    return castName(base, castIndex);
  }
  const accountName = name(USERNAME);
  const cookie = await login(address, accountName);
  let { replayId } = seeded;
  // The first cast has the names of the seeded games, so it watches the last one.
  if (castIndex > 0) {
    const alice = await connect(address, accountName);
    const bob = await connect(address, name(BOB));
    replayId = await playGame(alice, bob, NUM_SEEDED_GAMES.toString(), false);
    alice.socket.close();
    bob.socket.close();
  }

  /** The accounts that the last state connected, besides the browser's. */
  let peers: Peer[] = [];
  /** The connection of the browser's account, before the page loads. */
  let account: Peer | undefined;
  /**
   * The table of the last state, which the browser's account is at, and the first account there.
   */
  let table: { readonly id: number; readonly owner: Peer } | undefined;
  /** Ends the game of the last state, if it is not over. */
  let endGame: (() => Promise<void>) | undefined;
  let currentBobsGame: BobsGame | undefined;
  let currentWatchedGame: WatchedGame | undefined;
  /** Closes the table of `openLockedTable`. */
  let closeLockedTable: (() => Promise<void>) | undefined;
  /** Whether the browser's account has made a friend of a spectator of Bob's game. */
  let hasFriend = false;

  async function connectPeer(username: string) {
    const peer = await connect(address, username);
    peers.push(peer);
    return peer;
  }

  async function connectAccount(
    newUi: boolean,
    showClocks = false,
    colorblindMode = false,
  ) {
    account ??= await connect(address, accountName);
    account.send("settings", {
      settings: {
        newUi,
        showTimerInUntimed: showClocks,
        colorblindMode,
      },
    });
    // The server does not answer a change of settings. It runs the requests of the lobby in order,
    // so a reply to the next one shows that the change is saved.
    await account.request("chatPmHistory", { limit: 1 });
    return account;
  }

  function disconnectAccount() {
    account?.socket.close();
    account = undefined;
  }

  async function setNewUi(newUi: boolean) {
    await connectAccount(newUi);
    disconnectAccount();
  }

  async function openLockedTable() {
    const bob = await connectPeer(name(BOB));
    bob.send("tableCreate", {
      settings: {
        name: LOCKED_TABLE_NAME,
        maxPlayers: DEFAULT_MAX_PLAYERS,
        options: {},
      },
      password: "hanabi",
    });
    const { tableId } = await bob.receive(
      "tableJoined",
      SERVER_EVENT_SCHEMAS.tableJoined,
    );
    closeLockedTable = async () => {
      bob.send("tableLeave", { tableId });
      await bob.receive(
        "tableRemoved",
        SERVER_EVENT_SCHEMAS.tableRemoved,
        (data) => data.tableId === tableId,
      );
    };
  }

  async function startWatchedGame(): Promise<WatchedGame> {
    const you = await connectAccount(true);
    const bob = await connectPeer(name(BOB));
    const tableId = await createBobsTable(
      bob,
      `${name(BOB)}'s table`,
      BOBS_GAME_SEED_SUFFIX,
    );
    const players: Peer[] = [bob];
    for (const other of [...OTHER_PLAYER_NAMES, SPECTATOR_NAMES[0]]) {
      const peer = await connectPeer(name(other));
      peer.send("tableJoin", { tableId });
      await peer.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
      players.push(peer);
    }
    await startTable(bob, players, tableId);
    you.send("tableSpectate", { tableId });
    await you.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
    table = {
      id: tableId,
      owner: bob,
    };
    let over = false;
    endGame = async () => {
      if (over) {
        return;
      }

      bob.send("tableTerminate", { tableId });
      await bob.receive("gameFinished", SERVER_EVENT_SCHEMAS.gameFinished);
      over = true;
    };
    currentWatchedGame = {
      writeNote: (order, text, seat = 0) => {
        const player = players[seat];
        if (player === undefined) {
          throw new Error(`There is no player at seat: ${seat}`);
        }
        player.send("note", {
          tableId,
          order,
          text,
        });
      },
    };
    return currentWatchedGame;
  }

  async function startBobsGame(
    numPlayers: number,
    {
      variantRecipe = LONG_VARIANT_RECIPE,
      showClocks = false,
      colorblindMode = false,
      timed = false,
      hGroupLevels = false,
    }: {
      readonly variantRecipe?: string;
      readonly showClocks?: boolean;
      readonly colorblindMode?: boolean;
      readonly timed?: boolean;
      readonly hGroupLevels?: boolean;
    } = {},
  ): Promise<BobsGame> {
    const you = await connectAccount(true, showClocks, colorblindMode);
    // Bob always chooses H_GROUP_LEVEL, so the other players choose higher levels.
    function chooseHGroupLevel(peer: Peer, levelAboveBob: number) {
      if (hGroupLevels) {
        peer.send("settings", {
          settings: {
            hGroupConventions: true,
            hGroupLevel: H_GROUP_LEVEL + levelAboveBob,
          },
        });
      }
    }
    chooseHGroupLevel(you, 1);
    const bob = await connectPeer(name(BOB));
    const tableId = await createBobsTable(
      bob,
      `${name(BOB)}'s table`,
      BOBS_GAME_SEED_SUFFIX,
      variantRecipe,
      timed,
    );
    const spectators = await spectate(
      address,
      SPECTATOR_NAMES.map(name),
      tableId,
    );
    peers.push(...spectators);
    // One spectator is a friend, so that the game screen shows a friend among the people watching.
    if (!hasFriend) {
      you.send("friendAdd", { username: name(SPECTATOR_NAMES[1]) });
      // The server runs the requests of the lobby in order, so a reply to the next one shows that
      // the friend is saved.
      await you.request("chatPmHistory", { limit: 1 });
      hasFriend = true;
    }
    const [firstSpectator] = spectators;
    assertDefined(firstSpectator, "There is no spectator to see every card.");
    const viewer: Peer = firstSpectator;
    you.send("tableJoin", { tableId });
    await you.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
    const others: Peer[] = [];
    for (const other of OTHER_PLAYER_NAMES.slice(0, numPlayers - 2)) {
      const peer = await connectPeer(name(other));
      chooseHGroupLevel(peer, others.length + 2);
      peer.send("tableJoin", { tableId });
      await peer.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
      others.push(peer);
    }
    const seats = await startTable(bob, [bob, you, ...others], tableId);
    table = {
      id: tableId,
      owner: bob,
    };
    let over = false;
    endGame = async () => {
      if (!over) {
        await end();
      }
    };

    /**
     * The variant of the game. It must be a test variant (see
     * "packages/game/test/testRecipes.txt"). A state whose variant is not one can start the game,
     * but it cannot use the moves that read the variant.
     */
    function getVariant() {
      return getVariantByRecipe(variantRecipe);
    }

    function seat(player: "account" | "bob") {
      const index = seats.get(player === "bob" ? bob : you);
      assertDefined(
        index,
        `${player === "bob" ? "Bob" : "The account"} has no seat.`,
      );
      return index;
    }

    /** Whose turn it is. */
    async function turnOf(): Promise<"account" | "bob"> {
      const { player } = readTurn(await loadEvents(viewer, tableId));
      return player === seat("bob") ? "bob" : "account";
    }

    /** Makes a move for a player, and waits until the server has made it. */
    async function move(
      player: "account" | "bob",
      action: z.input<typeof playerActionRequestSchema>["action"],
    ) {
      await moveAt(seat(player), action);
    }

    /** Makes a move for the player in a seat, and waits until the server has made it. */
    async function moveAt(
      index: number,
      action: z.input<typeof playerActionRequestSchema>["action"],
    ) {
      const { turn } = readTurn(await loadEvents(viewer, tableId));
      if (index === seat("account")) {
        assertDefined(
          account,
          "The account can only move before the page loads.",
        );
      }
      const peer = [...seats].find(([, other]) => other === index)?.[0];
      assertDefined(peer, `No player sits in seat ${index}.`);
      peer.send("playerAction", {
        tableId,
        action,
      });
      await viewer.receive(
        "gameEvent",
        SERVER_EVENT_SCHEMAS.gameEvent,
        (data) =>
          data.events.some(
            (event) => event.type === "turn" && event.turn === turn + 1,
          ),
      );
    }

    /** The cards in a player's hand, oldest first, with what they are. */
    async function hand(player: "account" | "bob") {
      return await handAt(seat(player));
    }

    /** The cards in the hand of the player in a seat, oldest first, with what they are. */
    async function handAt(index: number): Promise<
      ReadonlyArray<{
        readonly order: CardOrder;
        readonly suitIndex: number;
        readonly rank: number;
        readonly playable: boolean;
      }>
    > {
      const events = await loadEvents(viewer, tableId);
      const gone = new Set<CardOrder>();
      for (const event of events) {
        if (
          event.type === "play"
          || event.type === "discard"
          || event.type === "misplay"
        ) {
          gone.add(event.order);
        }
      }
      const stacks = new Map<number, number>();
      for (const event of events) {
        if (event.type === "play" && event.identity !== undefined) {
          stacks.set(event.identity.suitIndex, event.identity.rank);
        }
      }
      const cards: Array<{
        readonly order: CardOrder;
        readonly suitIndex: number;
        readonly rank: number;
        readonly playable: boolean;
      }> = [];
      for (const event of events) {
        if (
          event.type !== "draw"
          || event.playerIndex !== index
          || gone.has(event.order)
          || event.identity === undefined
        ) {
          continue;
        }

        const { rank, suitIndex } = event.identity;
        cards.push({
          order: event.order,
          suitIndex,
          rank,
          playable: rank === (stacks.get(suitIndex) ?? 0) + 1,
        });
      }
      return cards;
    }

    async function play(player: "account" | "bob", playable: boolean) {
      if ((await turnOf()) !== player) {
        throw new Error(
          `It is not the turn of ${player === "bob" ? "Bob" : "the account"}.`,
        );
      }
      const variant = getVariant();
      // A play of a card of an inverted suit, such as orange, discards it instead.
      const cards = await hand(player);
      const card = cards.find(
        (other) =>
          other.playable === playable
          && variant.suits[other.suitIndex]?.inverted !== true,
      );
      assertDefined(
        card,
        `${player === "bob" ? "Bob" : "The account"} has no card to ${playable ? "play" : "misplay"}. Choose another seed for Bob's game.`,
      );
      await move(player, {
        type: "play",
        order: card.order,
      });
    }

    let clueTarget: { order: CardOrder; rank: number } | undefined;

    /** Bob gives the account a rank clue. */
    async function clueAccount() {
      const handCards = await hand("account");
      const cards = handCards.filter((card) => isValidClueRank(card.rank));
      let card: (typeof cards)[number] | undefined;
      if (clueTarget === undefined) {
        card = cards.at(-1);
        clueTarget = card;
      } else {
        const { rank } = clueTarget;
        card = cards.find((other) => other.rank !== rank);
      }
      assertDefined(card, "The account has no card for Bob to clue.");
      await move("bob", {
        type: "clue",
        receiverIndex: seat("account") as PlayerIndex,
        clue: {
          type: "rank",
          rank: card.rank as ClueRank,
        },
      });
    }

    async function clueAgain() {
      const variant = getVariant();
      const { player } = readTurn(await loadEvents(viewer, tableId));
      // The receiver is neither of the two players who give the clues. It is not the account
      // either, whose cards do not show.
      for (let offset = 2; offset < seats.size; offset++) {
        const receiver = (player + offset) % seats.size;
        if (receiver === seat("account")) {
          continue;
        }
        const cards = await handAt(receiver);
        for (const first of cards) {
          // The color clue names the suit index, so the suit must have a clue color of its own.
          const suit = variant.suits[first.suitIndex];
          const color = variant.clueColors[first.suitIndex];
          const second = cards.find(
            (other) =>
              other.suitIndex === first.suitIndex && other.rank !== first.rank,
          );
          if (
            second === undefined
            || suit === undefined
            || color === undefined
            || suit.name !== color.name
            || !isValidClueRank(first.rank)
          ) {
            continue;
          }

          await moveAt(player, {
            type: "clue",
            receiverIndex: receiver as PlayerIndex,
            clue: {
              type: "rank",
              rank: first.rank,
            },
          });
          await moveAt((player + 1) % seats.size, {
            type: "clue",
            receiverIndex: receiver as PlayerIndex,
            clue: {
              type: "color",
              color: first.suitIndex as ColorIndex,
            },
          });
          return;
        }
      }
      throw new Error(
        "No hand has two cards of a suit to clue. Choose another seed for Bob's game.",
      );
    }

    /** The player gives the next player a clue that touches a card of their hand. */
    async function clueNextPlayer(player: number, type: "color" | "rank") {
      const receiver = (player + 1) % seats.size;
      const receiverCards = await handAt(receiver);
      const touched = receiverCards.find((other) =>
        isValidClueRank(other.rank),
      );
      assertDefined(touched, `Seat ${receiver} has no card to clue.`);
      await moveAt(player, {
        type: "clue",
        receiverIndex: receiver as PlayerIndex,
        clue:
          type === "color"
            ? {
                type: "color",
                color: touched.suitIndex as ColorIndex,
              }
            : {
                type: "rank",
                rank: touched.rank as ClueRank,
              },
      });
    }

    async function discardUntilAccountsTurn() {
      while (
        readTurn(await loadEvents(viewer, tableId)).player !== seat("account")
      ) {
        await discardTurns(1);
      }
    }

    async function returnToMaxClues() {
      for (;;) {
        const events = await loadEvents(viewer, tableId);
        const { player } = readTurn(events);
        const clues = countClues(events);
        const discards = events.filter(
          (event) => event.type === "discard",
        ).length;
        if (clues === MAX_CLUES && discards > 0 && player === seat("account")) {
          return;
        }
        await discardTurns(1);
      }
    }

    async function spendClues() {
      for (;;) {
        const events = await loadEvents(viewer, tableId);
        const { player } = readTurn(events);
        const clues = countClues(events);
        if (clues === 0) {
          if (player === seat("account")) {
            return;
          }
          await discardTurns(1);
          continue;
        }

        await clueNextPlayer(player, "rank");
      }
    }

    async function discardTurns(
      turns: number,
      { mixClueTypes = false }: { readonly mixClueTypes?: boolean } = {},
    ) {
      const variant = getVariant();
      for (let i = 0; i < turns; i++) {
        const events = await loadEvents(viewer, tableId);
        const { player } = readTurn(events);
        const clues = countClues(events);

        // The team keeps a perfect score possible, so that the game goes on as a good team would
        // play it. So the player keeps 5s and cards that have a copy in the discard pile. They also
        // keep cards of an inverted suit, such as orange, whose 1s are critical.
        const discarded = new Set<string>();
        for (const event of events) {
          if (event.type === "discard" && event.identity !== undefined) {
            discarded.add(`${event.identity.suitIndex}-${event.identity.rank}`);
          }
        }
        const cards = await handAt(player);
        const card = cards.find(
          (other) =>
            other.rank !== MAX_RANK
            && !discarded.has(`${other.suitIndex}-${other.rank}`)
            && variant.suits[other.suitIndex]?.inverted !== true,
        );
        if (card !== undefined && clues < MAX_CLUES) {
          await moveAt(player, {
            type: "discard",
            order: card.order,
          });
          continue;
        }

        const numClues = events.filter((event) => event.type === "clue").length;
        await clueNextPlayer(
          player,
          mixClueTypes && numClues % 2 === 0 ? "color" : "rank",
        );
      }
    }

    async function emptyDeck() {
      const variant = getVariant();
      const deckSize = getTotalCardsInDeck(variant);
      for (;;) {
        const events = await loadEvents(viewer, tableId);
        if (
          events.filter((event) => event.type === "draw").length >= deckSize
        ) {
          return;
        }
        const { player } = readTurn(events);

        const clues = countClues(events);
        const stacks = new Map<number, number>();
        const discarded = new Map<string, number>();
        for (const event of events) {
          if (event.type === "discard" && event.identity !== undefined) {
            const key = `${event.identity.suitIndex}-${event.identity.rank}`;
            discarded.set(key, (discarded.get(key) ?? 0) + 1);
          } else if (event.type === "play" && event.identity !== undefined) {
            stacks.set(event.identity.suitIndex, event.identity.rank);
          }
        }
        // A play of a card of an inverted suit, such as orange, discards it, and a discard plays
        // it. So the players keep those cards.
        const fullHand = await handAt(player);
        const cards = fullHand.filter(
          (card) => variant.suits[card.suitIndex]?.inverted !== true,
        );
        const playable = cards.find((card) => card.playable);
        if (playable !== undefined) {
          await moveAt(player, {
            type: "play",
            order: playable.order,
          });
          continue;
        }

        // The team keeps a perfect score possible, so that the game goes on as a good team would
        // play it. So the player keeps the last copy of each card that is still to be played.
        const expendable = cards.find((card) => {
          const suit = variant.suits[card.suitIndex];
          assertDefined(suit, `There is no suit ${card.suitIndex}.`);
          const stack = stacks.get(card.suitIndex);
          const played = stack !== undefined && card.rank <= stack;
          const copies = getNumCopiesOfCard(suit, card.rank as Rank, variant);
          const left =
            copies - (discarded.get(`${card.suitIndex}-${card.rank}`) ?? 0);
          return played || left > 1;
        });
        if (expendable !== undefined && clues < MAX_CLUES) {
          await moveAt(player, {
            type: "discard",
            order: expendable.order,
          });
          continue;
        }

        if (clues === 0) {
          throw new Error(
            "The team cannot play, discard, or clue. Choose another seed for Bob's game.",
          );
        }
        await clueNextPlayer(player, "rank");
      }
    }

    async function end() {
      bob.send("tableTerminate", { tableId });
      await bob.receive("gameFinished", SERVER_EVENT_SCHEMAS.gameFinished);
      over = true;
    }

    // When Bob goes first, he clues the newest card of the browser's account, so that its hand
    // shows a clued card, and it is the account's turn.
    if ((await turnOf()) === "bob") {
      const cards = await hand("account");
      const newest = cards.at(-1);
      if (newest !== undefined && newest.rank !== START_CARD_RANK) {
        await move("bob", {
          type: "clue",
          receiverIndex: seat("account") as PlayerIndex,
          clue: {
            type: "rank",
            rank: newest.rank as ClueRank,
          },
        });
      }
    }

    currentBobsGame = {
      play,
      playAndMisplay: async () => {
        await play("account", true);
        await play("bob", true);
        await play("account", false);
      },
      strikeOut: async () => {
        const variant = getVariant();
        for (let i = 0; i < MAX_STRIKES; i++) {
          const { player } = readTurn(await loadEvents(viewer, tableId));
          // A play of a card of an inverted suit discards it instead.
          const cards = await handAt(player);
          const card = cards.find(
            (other) =>
              !other.playable
              && variant.suits[other.suitIndex]?.inverted !== true,
          );
          assertDefined(
            card,
            `Seat ${player} has no card to misplay. Choose another seed for Bob's game.`,
          );
          await moveAt(player, {
            type: "play",
            order: card.order,
          });
        }
        over = true;
      },
      playWithNotes: async ([accountNote, bobNote]) => {
        const MAX_TURNS = 10;
        let player = 0;
        let card: Awaited<ReturnType<typeof handAt>>[number] | undefined;
        for (let i = 0; card === undefined && i < MAX_TURNS; i++) {
          if (i > 0) {
            await discardTurns(1);
          }
          ({ player } = readTurn(await loadEvents(viewer, tableId)));
          const cards = await handAt(player);
          card = cards.find((other) => other.playable);
        }
        assertDefined(card, "No player has a playable card on their turn.");
        const { order } = card;
        for (const [peer, text] of [
          [you, accountNote],
          [bob, bobNote],
        ] as const) {
          peer.send("note", {
            tableId,
            order,
            text,
          });
        }
        await moveAt(player, {
          type: "play",
          order,
        });
      },
      discardTurns,
      spendClues,
      returnToMaxClues,
      discardUntilAccountsTurn,
      emptyDeck,
      clueAgain,
      clueTwice: async () => {
        if ((await turnOf()) === "account") {
          await play("account", true);
        }
        await clueAccount();
        // The oldest card, which the first clue did not touch.
        const [oldest] = await hand("account");
        assertDefined(oldest, "The account has no cards.");
        await move("account", {
          type: "discard",
          order: oldest.order,
        });
        await clueAccount();
      },
      cluedCard: () => clueTarget?.order,
      noteHand: async (text) => {
        for (const card of await hand("account")) {
          you.send("note", {
            tableId,
            order: card.order,
            text,
          });
        }
        // The server runs the requests of a connection in order, so a reply to the next one shows
        // that it saved the notes.
        await you.request("chatPmHistory", { limit: 1 });
      },
      identityNote: async (order) => {
        const cards = await hand("account");
        const card = cards.find((other) => other.order === order);
        assertDefined(card, `The card ${order} is not in the account's hand.`);
        // No two suits of this variant share an abbreviation, so each keeps its own.
        const abbreviation = getVariant().suits[card.suitIndex]?.abbreviation;
        assertDefined(
          abbreviation,
          `The suit ${card.suitIndex} has no abbreviation.`,
        );
        return `${abbreviation.toLowerCase()}${card.rank}`;
      },
      pause: async () => {
        assertDefined(
          account,
          "The account can only pause before the page loads.",
        );
        account.send("pause", {
          tableId,
          paused: true,
        });
        await account.receive("pause", SERVER_EVENT_SCHEMAS.pause);
      },
      end,
      passLeader: () => {
        bob.send("tableSetOwner", {
          tableId,
          userId: you.userId,
        });
      },
      disconnectBob: () => {
        bob.socket.close();
      },
      startHypothetical: () => {
        bob.send("replayAction", {
          tableId,
          action: {
            type: "hypothetical",
            control: {
              type: "start",
            },
          },
        });
      },
      giveHypotheticalClue: (giver, receiver, turn) => {
        bob.send("replayAction", {
          tableId,
          action: {
            type: "hypothetical",
            control: {
              type: "events",
              events: [
                {
                  type: "clue",
                  clue: {
                    type: "rank",
                    rank: 1,
                  },
                  playerIndex: giver,
                  receiverIndex: receiver,
                  orders: [],
                },
                {
                  type: "turn",
                  turn,
                  currentPlayerIndex: receiver,
                },
              ],
            },
          },
        });
      },
      showSegment: (segment) => {
        bob.send("replayAction", {
          tableId,
          action: {
            type: "turn",
            turn: segment,
          },
        });
      },
      showArrow: (target) => {
        bob.send("replayAction", {
          tableId,
          action: {
            type: "arrow",
            target,
          },
        });
      },
      setReady: async (ready) => {
        await bob.request("tableRestartDecline", {
          tableId,
          declined: !ready,
        });
      },
    };
    return currentBobsGame;
  }

  return {
    cookie,
    name,
    replayId,
    setNewUi,
    startBobsGame,
    bobsGame: () => {
      assertDefined(currentBobsGame, "The state did not start Bob's game.");
      return currentBobsGame;
    },
    openLockedTable,
    startWatchedGame,
    watchedGame: () => {
      assertDefined(
        currentWatchedGame,
        "The state did not start a watched game.",
      );
      return currentWatchedGame;
    },
    disconnectAccount,
    saveGames: async (variantRecipes) => {
      const alice = await connect(address, accountName);
      const bob = await connect(address, name(BOB));
      for (const variantRecipe of variantRecipes) {
        await playGame(alice, bob, "recent", false, false, variantRecipe);
      }
      alice.socket.close();
      bob.socket.close();
    },
    closeState: async () => {
      await closeLockedTable?.();
      closeLockedTable = undefined;
      if (table !== undefined) {
        await endGame?.();
        // The browser's account is still at the table, and would return to it.
        const you = await connect(address, accountName);
        // A state can disconnect an account, such as the leader of a shared replay.
        await closeTable(
          [
            table.owner,
            ...peers.filter((peer) => peer !== table?.owner),
            you,
          ].filter((peer) => peer.socket.readyState === WebSocket.OPEN),
          table.id,
        );
        you.socket.close();
      }
      disconnectAccount();
      for (const peer of peers) {
        peer.socket.close();
      }
      peers = [];
      table = undefined;
      endGame = undefined;
      currentBobsGame = undefined;
      currentWatchedGame = undefined;
    },
  };
}
