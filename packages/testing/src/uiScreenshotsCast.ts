// The accounts of "uiScreenshots.ts" and the games that they play. They use the client protocol,
// not a browser, so that the setup of a state is fast.

/* eslint-disable no-await-in-loop -- The accounts send their requests in order. */

import { DEFAULT_MAX_PLAYERS } from "@hanabi-live/data";
import type { CardOrder } from "@hanabi-live/game";
import { assertDefined } from "complete-common";
import type { Player } from "./mainProcessSupport.ts";
import {
  closeTable,
  connectClient,
  createTable,
  flush,
  joinTable,
  loadGameState,
  login,
  ourPlayerIndex,
  startTable,
} from "./mainProcessSupport.ts";
import type { BobsGame } from "./uiScreenshotsBobsGame.ts";
import { createBobsGame } from "./uiScreenshotsBobsGame.ts";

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

async function connect(
  address: string,
  username: string,
  bot = false,
): Promise<Player> {
  return await connectClient(address, await login(address, username, bot), bot);
}

/** Connects two accounts, gives them to `run`, and then disconnects them. */
async function withTwoAccounts<T>(
  address: string,
  [aliceName, bobName]: readonly [string, string],
  run: (alice: Player, bob: Player) => Promise<T>,
): Promise<T> {
  const alice = await connect(address, aliceName);
  const bob = await connect(address, bobName);
  const result = await run(alice, bob);
  alice.socket.close();
  bob.socket.close();
  return result;
}

/** Starts a table's game and loads it for each of its players. Returns each player's seat. */
async function startSeats(
  owner: Player,
  players: readonly Player[],
  tableId: number,
): Promise<ReadonlyMap<Player, number>> {
  const games = await startTable(owner, players, tableId);
  return new Map(
    players.map((peer, index) => {
      const game = games[index];
      assertDefined(game, "The game did not load for the account.");
      const seat = ourPlayerIndex(game.init);
      assertDefined(seat, "The game has no seat for the account.");
      return [peer, seat] as const;
    }),
  );
}

/** Starts a game between two players. Returns the table and each player's seat. */
async function startGame(
  alice: Player,
  bob: Player,
  name: string,
  suffix: string,
  variantRecipe?: string,
) {
  const tableId = await createTable(
    alice,
    {
      name,
      maxPlayers: DEFAULT_MAX_PLAYERS,
      options: variantRecipe === undefined ? {} : { variantRecipe },
      seedSuffix: suffix,
    },
    [bob],
  );
  const seats = await startSeats(alice, [alice, bob], tableId);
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
  alice: Player,
  bob: Player,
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
  const { events } = await loadGameState(first, tableId);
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
  await first.receive("gameEvent");
  alice.send("tableTerminate", { tableId });
  const finished = await alice.receive("gameFinished");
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
  readonly peers: readonly Player[];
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
    replayId = await withTwoAccounts(
      address,
      [USERNAME, BOB],
      async (alice, bob) => await playGame(alice, bob, i.toString(), true),
    );
  }

  const bob = await connect(address, BOB);
  const tableId = await createBobsTable(bob, `${BOB}'s table`);
  bob.send("chat", { text: "Hello from the seeded lobby." });
  const spectators = await spectate(address, SPECTATOR_NAMES, tableId);
  const lobbyPeers = await seedLobbyGames(address);
  const bot = await connect(address, "Robot", true);
  await joinTable(bot, tableId);
  const cookie = await login(address, USERNAME);

  return {
    replayId,
    cookie,
    closeOpenTable: async () => {
      // The table ends only when no player is left at it.
      bot.send("tableLeave", { tableId });
      await bot.receive("tableLeft");
      bob.send("tableLeave", { tableId });
      await bob.receive("tableRemoved", (data) => data.tableId === tableId);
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
async function seedLobbyGames(address: string): Promise<readonly Player[]> {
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
  bob: Player,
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
  return await createTable(bob, {
    name,
    maxPlayers: DEFAULT_MAX_PLAYERS,
    options: {
      variantRecipe,
      ...(timed && { timeControl: TIME_CONTROL }),
    },
    ...(seedSuffix !== undefined && { seedSuffix }),
  });
}

/**
 * Has accounts watch a table. There are more than the game screen's chat header names, so that it
 * offers to show the rest.
 */
async function spectate(
  address: string,
  names: readonly string[],
  tableId: number,
): Promise<readonly Player[]> {
  const spectators: Player[] = [];
  for (const name of names) {
    const spectator = await connect(address, name);
    spectator.send("tableSpectate", { tableId });
    await spectator.receive("tableJoined");
    spectators.push(spectator);
  }
  return spectators;
}

/** The name of an account in a cast. The first cast has the plain names. */
function castName(name: string, castIndex: number): string {
  return castIndex === 0 ? name : `${name}${castIndex + 1}`;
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
    replayId = await withTwoAccounts(
      address,
      [accountName, name(BOB)],
      async (alice, bob) =>
        await playGame(alice, bob, NUM_SEEDED_GAMES.toString(), false),
    );
  }

  /** The accounts that the last state connected, besides the browser's. */
  let peers: Player[] = [];
  /** The connection of the browser's account, before the page loads. */
  let account: Player | undefined;
  /**
   * The table of the last state, which the browser's account is at, and the first account there.
   */
  let table: { readonly id: number; readonly owner: Player } | undefined;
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
    // The server does not answer a change of settings.
    await flush(account);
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
    const tableId = await createTable(
      bob,
      {
        name: LOCKED_TABLE_NAME,
        maxPlayers: DEFAULT_MAX_PLAYERS,
        options: {},
      },
      [],
      "hanabi",
    );
    closeLockedTable = async () => {
      bob.send("tableLeave", { tableId });
      await bob.receive("tableRemoved", (data) => data.tableId === tableId);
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
    const players: Player[] = [bob];
    for (const other of [...OTHER_PLAYER_NAMES, SPECTATOR_NAMES[0]]) {
      const peer = await connectPeer(name(other));
      await joinTable(peer, tableId);
      players.push(peer);
    }
    await startTable(bob, players, tableId);
    you.send("tableSpectate", { tableId });
    await you.receive("tableJoined");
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
      await bob.receive("gameFinished");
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
    function chooseHGroupLevel(peer: Player, levelAboveBob: number) {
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
      await flush(you);
      hasFriend = true;
    }
    const [firstSpectator] = spectators;
    assertDefined(firstSpectator, "There is no spectator to see every card.");
    const viewer: Player = firstSpectator;
    await joinTable(you, tableId);
    const others: Player[] = [];
    for (const other of OTHER_PLAYER_NAMES.slice(0, numPlayers - 2)) {
      const peer = await connectPeer(name(other));
      chooseHGroupLevel(peer, others.length + 2);
      await joinTable(peer, tableId);
      others.push(peer);
    }
    const seats = await startSeats(bob, [bob, you, ...others], tableId);
    table = {
      id: tableId,
      owner: bob,
    };
    const { game, begin } = createBobsGame({
      tableId,
      variantRecipe,
      seats,
      you,
      bob,
      viewer,
      account: () => account,
    });
    endGame = game.end;
    await begin();
    currentBobsGame = game;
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
      await withTwoAccounts(
        address,
        [accountName, name(BOB)],
        async (alice, bob) => {
          for (const variantRecipe of variantRecipes) {
            await playGame(alice, bob, "recent", false, false, variantRecipe);
          }
        },
      );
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
