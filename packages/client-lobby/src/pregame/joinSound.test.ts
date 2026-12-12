import type { Table } from "@hanabi-live/client-core/tablesSlice.ts";
import { tableIdSchema, userIdSchema } from "@hanabi-live/data";
import { DEFAULT_VARIANT_NAME, defaultOptions } from "@hanabi-live/game";
import { expect, test } from "vitest";
import { getVariantRules } from "../test/variantRules.ts";
import { shouldPlayAwayJoinSound, shouldPlayJoinSound } from "./joinSound.ts";
import type { Game } from "./pregameSlice.ts";

const ALICE = userIdSchema.parse(1);

function pregame(tableId: number, userIds: readonly number[]): Game {
  return {
    tableId: tableIdSchema.parse(tableId),
    settings: {
      name: "table",
      maxPlayers: 5,
      options: defaultOptions,
    },
    variant: getVariantRules(DEFAULT_VARIANT_NAME),
    owner: {
      userId: ALICE,
      username: "alice",
    },
    passwordProtected: false,
    players: userIds.map((userId) => ({
      userId: userIdSchema.parse(userId),
      username: `user${userId}`,
      present: true,
      stats: {
        numGames: 0,
        variant: {
          numGames: 0,
          bestScores: [],
        },
      },
    })),
  };
}

test("a join plays the sound to the other players once per burst", () => {
  const created = pregame(1, [1]);
  const bob = pregame(1, [1, 2]);
  const carol = pregame(1, [1, 2, 3]);
  const dave = pregame(1, [1, 2, 3, 4]);

  // A join right after the table is created plays no sound.
  expect(shouldPlayJoinSound(undefined, created, ALICE, 0)).toBe(false);
  expect(shouldPlayJoinSound(created, bob, ALICE, 1000)).toBe(false);

  // A join after a quiet time plays it, but the next join soon after does not.
  expect(shouldPlayJoinSound(bob, carol, ALICE, 60_000)).toBe(true);
  expect(shouldPlayJoinSound(carol, dave, ALICE, 61_000)).toBe(false);
});

test("our own join and a spectator's view play no sound", () => {
  const before = pregame(2, [1]);
  const after = pregame(2, [1, 2]);
  expect(shouldPlayJoinSound(undefined, before, ALICE, 0)).toBe(false);

  // A spectator of the pregame is not a player there.
  const spectator = userIdSchema.parse(9);
  expect(shouldPlayJoinSound(before, after, spectator, 60_000)).toBe(false);

  // The player who joins hears nothing.
  const bob = userIdSchema.parse(2);
  expect(shouldPlayJoinSound(undefined, after, bob, 120_000)).toBe(false);
  expect(shouldPlayJoinSound(after, after, bob, 240_000)).toBe(false);
});

function listing(tableId: number, playerNames: readonly string[]): Table {
  return {
    tableId: tableIdSchema.parse(tableId),
    owner: {
      userId: ALICE,
      username: "alice",
    },
    passwordProtected: false,
    phase: {
      type: "pregame",
    },
    playerNames,
    settings: {
      name: "table",
      maxPlayers: 5,
      options: defaultOptions,
    },
    spectators: [],
    variantName: DEFAULT_VARIANT_NAME,
  };
}

test("a join plays the sound to a player who looks at something else", () => {
  const before = listing(3, ["alice"]);
  const bob = listing(3, ["alice", "bob"]);
  const carol = listing(3, ["alice", "bob", "carol"]);
  const dave = listing(3, ["alice", "bob", "carol", "dave"]);

  // Alice sits at the table, but watches a replay or the lobby.
  expect(shouldPlayAwayJoinSound(before, bob, "alice", 0)).toBe(true);
  expect(shouldPlayAwayJoinSound(bob, carol, "alice", 1000)).toBe(false);
  expect(shouldPlayAwayJoinSound(carol, dave, "alice", 60_000)).toBe(true);

  // The player who joins, and a user who does not sit at the table, hear nothing.
  expect(
    shouldPlayAwayJoinSound(
      listing(4, ["alice"]),
      listing(4, ["alice", "bob"]),
      "bob",
      0,
    ),
  ).toBe(false);
  expect(
    shouldPlayAwayJoinSound(
      listing(5, ["alice"]),
      listing(5, ["alice", "bob"]),
      "zed",
      0,
    ),
  ).toBe(false);

  // A new table plays no sound.
  expect(
    shouldPlayAwayJoinSound(undefined, listing(6, ["alice"]), "alice", 0),
  ).toBe(false);
});
