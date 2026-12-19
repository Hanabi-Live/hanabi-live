import {
  DEFAULT_MAX_PLAYERS,
  noticeSchema,
  replayGameSchema,
  SERVER_EVENT_SCHEMAS,
  VERSION,
} from "@hanabi-live/data";
import { getVariantByRecipe, MAX_PLAYERS } from "@hanabi-live/game";
import { expect, test } from "bun:test";
import { assertDefined } from "complete-common";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { WebSocket } from "ws";
import { z } from "zod";
import { liveTables } from "./database.ts";
import type { CheckpointProgress } from "./mainProcessSupport.ts";
import {
  bounded,
  cookieUserId,
  databaseDescribe,
  entersGame,
  login,
  ourPlayerIndex,
  rustProgressTableSchema,
  socketClient,
  withServerRoot,
} from "./mainProcessSupport.ts";

/** `LOBBY_READ_CONNECTIONS` in "server/src/store.rs". */
const LOBBY_READ_CONNECTIONS = 4;

/** `DEV_IDLE_TIMEOUT_MS` in "server/src/model.rs". */
const DEV_IDLE_TIMEOUT_MS = 24 * 60 * 60 * 1000;

/** The variant of the full-table test. It has two house rules, Empty Clues and One Less Card. */
const FULL_TABLE_RECIPE = "r-y-g-b-p-ra_emptyclues_lesscard";

databaseDescribe("compiled application entry point (rust)", () => {
  test.each([
    ["completes real WebSocket gameplay on localhost", "localhost", undefined],
    ["completes real WebSocket gameplay on 127.0.0.1", "127.0.0.1", undefined],
    [
      "restores acknowledged gameplay and reserved ID after abrupt process death",
      "127.0.0.1",
      "SIGKILL",
    ],
    ["drains and preserves timed gameplay on SIGTERM", "127.0.0.1", "SIGTERM"],
    ["drains and preserves timed gameplay on SIGINT", "127.0.0.1", "SIGINT"],
    [
      "replaces the process through gracefulRestart without losing gameplay",
      "127.0.0.1",
      "HTTP",
    ],
    [
      "stops through gracefulStop and resumes timed gameplay after maintenance",
      "127.0.0.1",
      "HTTP_STOP",
    ],
  ] as const)(
    "%s",
    async (_title, domain, signal) => {
      const restart = signal !== undefined;
      const crash = signal === "SIGKILL";
      await withServerRoot(
        "server-process",
        domain,
        async ({ database, start }) => {
          const client = database.connect();
          let processState: ReturnType<typeof start> | undefined;
          let outputBeforeCrash = "";
          const sockets: WebSocket[] = [];
          async function checkpointProgress(): Promise<
            readonly CheckpointProgress[]
          > {
            const stored = await liveTables(client);
            return stored.flatMap((record) => {
              if (record.revision === 0) {
                return [];
              }
              const table = rustProgressTableSchema.parse(record.payload);
              if (table.phase.phase !== "live") {
                return [];
              }
              const { snapshot } = table.phase;
              return {
                game_id: snapshot.game_id,
                revision: record.revision,
                // Each step in these games is one turn.
                turn: snapshot.game.steps.length,
                active_player_index:
                  snapshot.game.steps.length % snapshot.players.length,
                clocks: snapshot.clocks,
              };
            });
          }
          try {
            processState = start();
            let address = await bounded(
              processState.ready,
              "compiled server readiness",
            );
            const port = Number(new URL(address).port);
            expect(port).toBeGreaterThan(0);
            expect(port).not.toBe(80);
            expect(port).not.toBe(443);
            const page = await fetch(address, {
              signal: AbortSignal.timeout(5000),
            });
            expect(page.status).toBe(200);
            expect(await page.text()).toContain("page-wrapper");
            const operationsAddress =
              /Localhost operations listening at (?<address>http:\/\/127\.0\.0\.1:\d+)/u.exec(
                processState.output(),
              )?.groups?.["address"];
            assertDefined(
              operationsAddress,
              "Missing loopback operations listener.",
            );
            const publicMetrics = await fetch(`${address}/metrics`);
            expect(publicMetrics.status).toBe(404);
            await publicMetrics.text();
            const metrics = await fetch(`${operationsAddress}/metrics`);
            expect(metrics.status).toBe(200);
            const poolSchema = z.object({
              maxConnections: z.number().int().positive(),
              totalConnections: z.number().int().positive(),
            });
            const reports = z
              .object({
                database: poolSchema,
                lobbyDatabase: poolSchema,
              })
              .parse(await metrics.json());
            expect(reports.database.maxConnections).toBe(14);
            expect(reports.database.totalConnections).toBeLessThanOrEqual(14);
            expect(reports.lobbyDatabase.maxConnections).toBe(
              LOBBY_READ_CONNECTIONS,
            );
            expect(reports.lobbyDatabase.totalConnections).toBeLessThanOrEqual(
              LOBBY_READ_CONNECTIONS,
            );
            const aliceCookie = await login(address, "SmokeAlice");
            const alice = socketClient(address, aliceCookie);
            sockets.push(alice.socket);
            const aliceWelcome = await alice.receive(
              "welcome",
              SERVER_EVENT_SCHEMAS.welcome,
            );
            expect(aliceWelcome.username).toBe("SmokeAlice");
            const bobCookie = await login(address, "SmokeBob");
            let bob = socketClient(address, bobCookie);
            sockets.push(bob.socket);
            const bobWelcome = await bob.receive(
              "welcome",
              SERVER_EVENT_SCHEMAS.welcome,
            );
            expect(bobWelcome.username).toBe("SmokeBob");
            alice.send("tableCreate", {
              password: "synthetic-table-password",
              settings: {
                name: "Compiled smoke table",
                maxPlayers: DEFAULT_MAX_PLAYERS,
                options: {
                  timeControl: restart
                    ? {
                        baseSeconds: 600,
                        perTurnSeconds: 2,
                      }
                    : undefined,
                },
              },
            });
            const { tableId } = await alice.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
            );
            bob.send("tableJoin", {
              tableId,
              password: "synthetic-table-password",
            });
            const bobJoined = await bob.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
            );
            expect(bobJoined.tableId).toBe(tableId);
            const game = await bob.receive(
              "pregame",
              SERVER_EVENT_SCHEMAS.pregame,
            );
            expect(game.players.map((player) => player.username)).toEqual([
              "SmokeAlice",
              "SmokeBob",
            ]);
            bob.send("tableLeave", { tableId });
            const bobLeft = await bob.receive(
              "tableLeft",
              SERVER_EVENT_SCHEMAS.tableLeft,
            );
            expect(bobLeft.tableId).toBe(tableId);
            bob.send("tableJoin", {
              tableId,
              password: "synthetic-table-password",
            });
            await bob.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
            alice.send("tableStart", {
              tableId,
              intendedPlayerIds: [aliceWelcome.userId, bobWelcome.userId],
            });
            await alice.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
              entersGame,
            );
            await bob.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
              entersGame,
            );

            async function bootstrap(peer: ReturnType<typeof socketClient>) {
              const init = await peer.request("gameInitLoad", { tableId });
              peer.send("gameStateLoad", { tableId });
              const history = await peer.receive(
                "gameState",
                SERVER_EVENT_SCHEMAS.gameState,
              );
              peer.send("gameLoaded", { tableId });
              await peer.receive(
                "connections",
                SERVER_EVENT_SCHEMAS.connections,
                (data) => data.connections.every(Boolean),
              );
              return {
                init,
                history,
              };
            }
            const [aliceGame, bobGame] = await Promise.all([
              bootstrap(alice),
              bootstrap(bob),
            ]);
            const active = ourPlayerIndex(aliceGame.init) === 0 ? alice : bob;
            const activeGame =
              ourPlayerIndex(aliceGame.init) === 0 ? aliceGame : bobGame;
            const card = activeGame.history.events.find(
              (event) => event.type === "draw" && event.playerIndex === 0,
            );
            assertDefined(card, "Missing first player's initial draw.");
            if (card.type !== "draw") {
              throw new Error("Expected an initial draw.");
            }
            expect(card.identity).toBeUndefined();
            active.send("playerAction", {
              tableId,
              action: {
                type: "play",
                order: card.order,
              },
            });
            await active.receive("gameEvent", SERVER_EVENT_SCHEMAS.gameEvent);
            active.send("gameStateLoad", { tableId });
            const acknowledged = await active.receive(
              "gameState",
              SERVER_EVENT_SCHEMAS.gameState,
            );
            const checkpoints = await checkpointProgress();
            expect(checkpoints).toHaveLength(1);
            const checkpoint = checkpoints[0];
            assertDefined(
              checkpoint,
              "Missing acknowledged durable checkpoint.",
            );
            expect(checkpoint.game_id).toBeGreaterThan(0);
            expect(checkpoint.turn).toBe(1);
            // A development server gives a game a day without a move before it ends.
            const [stored] = await liveTables(client);
            const { phase } = rustProgressTableSchema.parse(stored?.payload);
            expect(
              phase.phase === "live" && phase.snapshot.idle_remaining,
            ).toBe(DEV_IDLE_TIMEOUT_MS);

            if (signal !== undefined) {
              outputBeforeCrash = processState.output();
              if (signal === "HTTP") {
                const ready = processState.nextReady();
                const response = await fetch(
                  `${operationsAddress}/gracefulRestart`,
                  { method: "POST" },
                );
                expect(response.status).toBe(200);
                await response.text();
                address = await bounded(ready, "replacement process readiness");
              } else {
                const crashed = processState.child;
                const crashedClosed = once(crashed, "close");
                if (signal === "HTTP_STOP") {
                  const response = await fetch(
                    `${operationsAddress}/gracefulStop?message=Testing`,
                    { method: "POST" },
                  );
                  expect(response.status).toBe(200);
                  await response.text();
                  await Promise.all(
                    [alice, bob].map(
                      async (peer) =>
                        await peer.receive(
                          "serverShutdown",
                          SERVER_EVENT_SCHEMAS.serverShutdown,
                        ),
                    ),
                  );
                } else {
                  expect(crashed.kill(signal)).toBe(true);
                }
                await bounded(crashedClosed, "child process shutdown", 5000);
                if (crash) {
                  expect(crashed.signalCode).toBe("SIGKILL");
                } else {
                  expect(crashed.exitCode).toBe(0);
                  expect(crashed.signalCode).toBeNull();
                  expect(processState.output()).toContain(
                    "successfully shut down",
                  );
                }
                if (signal === "HTTP_STOP") {
                  expect(await client`SELECT id FROM games`).toHaveLength(0);
                  const stoppedCheckpoints = await checkpointProgress();
                  await delay(3000);
                  expect(await checkpointProgress()).toEqual(
                    stoppedCheckpoints,
                  );
                }
                processState = start();
                address = await bounded(
                  processState.ready,
                  "restarted compiled server readiness",
                );
              }
              const retained = await checkpointProgress();
              if (crash) {
                expect(retained).toEqual(checkpoints);
              } else {
                expect(retained).toHaveLength(1);
                const saved = retained[0];
                assertDefined(saved, "Missing planned shutdown checkpoint.");
                expect(saved).toMatchObject({
                  game_id: checkpoint.game_id,
                  turn: checkpoint.turn,
                  active_player_index: checkpoint.active_player_index,
                });
                expect(saved.revision).toBeGreaterThan(checkpoint.revision);
              }
              bob = socketClient(address, bobCookie);
              sockets.push(bob.socket);
            }
            if (alice.socket.readyState !== alice.socket.CLOSED) {
              const oldClosed = once(alice.socket, "close");
              alice.socket.terminate();
              await bounded(oldClosed, "old player socket closes");
            }
            const replacement = socketClient(address, aliceCookie);
            sockets.push(replacement.socket);
            const returningPeers = restart ? [replacement, bob] : [replacement];
            const [resumed, recoveredBob] = await Promise.all(
              returningPeers.map(async (peer) => {
                const returning = await peer.receive(
                  "welcome",
                  SERVER_EVENT_SCHEMAS.welcome,
                );
                expect(returning.playingAtTables).toEqual([tableId]);
                peer.send("tableReattend", { tableId });
                await peer.receive(
                  "tableJoined",
                  SERVER_EVENT_SCHEMAS.tableJoined,
                  entersGame,
                );
                return await bootstrap(peer);
              }),
            );
            assertDefined(resumed, "Missing reconnected player bootstrap.");
            expect(resumed.init.mode.type).toBe("playing");
            expect(
              resumed.history.events.some(
                (event) =>
                  event.type === "play"
                  || event.type === "discard"
                  || event.type === "misplay",
              ),
            ).toBe(true);
            if (restart) {
              assertDefined(recoveredBob, "Missing recovered second player.");
              expect(ourPlayerIndex(resumed.init)).toBe(
                ourPlayerIndex(aliceGame.init),
              );
              expect(ourPlayerIndex(recoveredBob.init)).toBe(
                ourPlayerIndex(bobGame.init),
              );
              const restoredActive =
                ourPlayerIndex(aliceGame.init) === 0 ? resumed : recoveredBob;
              expect(restoredActive.history.events).toEqual(
                acknowledged.events,
              );
              expect(resumed.init.startedAt).toBe(aliceGame.init.startedAt);
              const [recovered] = await checkpointProgress();
              assertDefined(recovered, "Missing recovered checkpoint.");
              expect(recovered.game_id).toBe(checkpoint.game_id);
              expect(recovered.turn).toBe(checkpoint.turn);
              expect(recovered.revision).toBeGreaterThan(checkpoint.revision);
              for (const [index, time] of recovered.clocks.entries()) {
                const previous: number | undefined = checkpoint.clocks[index];
                assertDefined(previous, "Missing pre-crash clock.");
                const allowance = crash ? 0 : 20_000;
                expect(time).toBeLessThanOrEqual(previous + allowance);
                expect(time).toBeGreaterThan(0);
                if (!crash) {
                  expect(time).toBeGreaterThan(previous);
                }
                if (index !== checkpoint.active_player_index) {
                  expect(time).toBe(previous + allowance);
                }
              }
            }
            replacement.send("note", {
              tableId,
              order: 0,
              text: "retained note",
            });
            replacement.send("tagAdd", {
              tableId,
              tag: "compiled smoke",
            });
            replacement.send("chat", {
              tableId,
              text: "retained authored chat",
            });
            if (signal === undefined && domain === "localhost") {
              replacement.send("tableTerminateVote", {
                tableId,
                voted: true,
              });
              await replacement.receive(
                "votes",
                SERVER_EVENT_SCHEMAS.votes,
                (data) => data.voted,
              );
              bob.send("tableTerminateVote", {
                tableId,
                voted: true,
              });
            } else {
              replacement.send("tableTerminate", {
                tableId,
              });
            }
            const finished = await replacement.receive(
              "gameFinished",
              SERVER_EVENT_SCHEMAS.gameFinished,
            );
            assertDefined(
              finished.view.gameId,
              "The finished game was not saved.",
            );
            expect<number>(finished.view.gameId).toBe(checkpoint.game_id);
            replacement.send("replayAction", {
              tableId,
              action: {
                type: "turn",
                turn: 1,
              },
            });
            const replayPosition = await replacement.receive(
              "replayAction",
              SERVER_EVENT_SCHEMAS.replayAction,
            );
            expect(replayPosition).toMatchObject({
              action: {
                type: "turn",
                turn: 1,
              },
            });
            replacement.send("gameStateLoad", { tableId });
            const replayHistory = await replacement.receive(
              "gameState",
              SERVER_EVENT_SCHEMAS.gameState,
            );
            expect(
              replayHistory.events
                .filter((event) => event.type === "draw")
                .every((event) => event.identity !== undefined),
            ).toBe(true);
            expect(
              await client`SELECT id FROM games WHERE id = ${finished.view.gameId}`,
            ).toHaveLength(1);
            expect(await client`SELECT id FROM games`).toEqual<unknown>([
              { id: checkpoint.game_id },
            ]);
            expect(await checkpointProgress()).toHaveLength(0);
            expect(
              await client`SELECT user_id FROM table_chat WHERE message = 'retained authored chat'`,
            ).toHaveLength(1);
            bob.send("tableUnattend", { tableId });
            replacement.send("tableUnattend", { tableId });
            const gone = await replacement.receive(
              "tableRemoved",
              SERVER_EVENT_SCHEMAS.tableRemoved,
            );
            expect(gone.tableId).toBe(tableId);
            if (signal === undefined && domain === "localhost") {
              const banned = await fetch(`${operationsAddress}/ban`, {
                method: "POST",
                body: new URLSearchParams({ username: "SmokeAlice" }),
              });
              expect(banned.status).toBe(200);
              await banned.text();
              const denied = await fetch(`${address}/login`, {
                method: "POST",
                body: new URLSearchParams({
                  username: "SmokeAlice",
                  password: "synthetic-smoke-password",
                  version: VERSION,
                }),
              });
              expect(denied.status).toBe(403);
              expect(noticeSchema.parse(await denied.json()).message).toContain(
                "banned",
              );
              const stopped = once(processState.child, "close");
              const stop = await fetch(
                `${operationsAddress}/gracefulStop?message=Testing`,
                { method: "POST" },
              );
              expect(stop.status).toBe(200);
              await stop.text();
              await bounded(stopped, "empty server graceful stop", 5000);
              expect(processState.child.exitCode).toBe(0);
            }
            const listeners = [
              ...processState
                .output()
                .matchAll(/Server listening at http:\/\/(?<host>[^\s:]+):/gu),
            ];
            expect(listeners.map((match) => match.groups?.["host"])).toEqual(
              signal === "HTTP" ? ["127.0.0.1", "127.0.0.1"] : ["127.0.0.1"],
            );
          } catch (error) {
            throw new Error(
              `Compiled process smoke failed.\n${outputBeforeCrash}\n${processState?.output() ?? "Process not started."}`,
              { cause: error },
            );
          } finally {
            for (const socket of sockets) {
              socket.terminate();
            }
            await client.end({ timeout: 3 });
          }
        },
      );
    },
    600_000,
  );

  test("preserves full-table variants and shadow privacy through replay imports", async () => {
    await withServerRoot(
      "native-parity",
      "localhost",
      async ({ database, start }) => {
        const sql = database.connect();
        let state: ReturnType<typeof start> | undefined;
        const sockets: WebSocket[] = [];
        try {
          state = start();
          let address = await bounded(
            state.ready,
            "full-table parity readiness",
          );
          const peers = await Promise.all(
            Array.from({ length: MAX_PLAYERS + 1 }, async (_, index) => {
              const cookie = await login(address, `Parity${index}`);
              const peer = socketClient(address, cookie);
              sockets.push(peer.socket);
              await peer.receive("welcome", SERVER_EVENT_SCHEMAS.welcome);
              return {
                ...peer,
                cookie,
              };
            }),
          );
          const owner = peers[0];
          const observer = peers[MAX_PLAYERS];
          assertDefined(owner, "Missing owner.");
          assertDefined(observer, "Missing observer.");
          owner.send("tableCreate", {
            settings: {
              name: "Full-table variant parity",
              maxPlayers: MAX_PLAYERS,
              options: {
                variantRecipe: FULL_TABLE_RECIPE,
              },
            },
          });
          const { tableId } = await owner.receive(
            "tableJoined",
            SERVER_EVENT_SCHEMAS.tableJoined,
          );
          const players = peers.slice(0, MAX_PLAYERS);
          await Promise.all(
            players.slice(1).map(async (peer) => {
              peer.send("tableJoin", { tableId });
              await peer.receive(
                "tableJoined",
                SERVER_EVENT_SCHEMAS.tableJoined,
              );
            }),
          );
          owner.send("tableStart", {
            tableId,
            intendedPlayerIds: players.map((peer) => cookieUserId(peer.cookie)),
          });
          async function bootstrap(
            peer: ReturnType<typeof socketClient>,
            id: number,
          ) {
            const init = await peer.request("gameInitLoad", { tableId: id });
            peer.send("gameStateLoad", { tableId: id });
            const history = await peer.receive(
              "gameState",
              SERVER_EVENT_SCHEMAS.gameState,
            );
            peer.send("gameLoaded", { tableId: id });
            return {
              init,
              history,
            };
          }
          const games = await Promise.all(
            players.map(async (peer) => {
              await peer.receive(
                "tableJoined",
                SERVER_EVENT_SCHEMAS.tableJoined,
                entersGame,
              );
              return await bootstrap(peer, tableId);
            }),
          );
          for (const game of games) {
            expect(game.init.playerNames).toHaveLength(MAX_PLAYERS);
            expect(game.init.options).toMatchObject({
              variantRecipe: FULL_TABLE_RECIPE,
            });
            const hand = game.history.events.filter(
              (event) =>
                event.type === "draw"
                && event.playerIndex === ourPlayerIndex(game.init),
            );
            // With 5 players and one less card, each hand has 3 cards.
            expect(hand).toHaveLength(3);
            expect(
              hand.every(
                (event) =>
                  event.type === "draw" && event.identity === undefined,
              ),
            ).toBe(true);
          }
          observer.send("tableSpectate", {
            tableId,
            shadowingPlayerIndex: 0,
          });
          await observer.receive(
            "tableJoined",
            SERVER_EVENT_SCHEMAS.tableJoined,
            entersGame,
          );
          const shadow = await bootstrap(observer, tableId);
          expect(shadow.init).toMatchObject({
            mode: {
              type: "shadowing",
              ourPlayerIndex: 0,
            },
          });
          expect(
            shadow.history.events
              .filter(
                (event) => event.type === "draw" && event.playerIndex === 0,
              )
              .map((event) => "suitIndex" in event || "rank" in event),
          ).toEqual([false, false, false]);
          // The client rebuilds the game when it finishes, so it needs the identities of the
          // scrubbed cards with it.
          owner.send("tableTerminate", { tableId });
          const finished = await owner.receive(
            "gameFinished",
            SERVER_EVENT_SCHEMAS.gameFinished,
          );
          // A deck of 6 suits has 60 cards.
          expect(finished.deck).toHaveLength(60);
          assertDefined(
            finished.view.gameId,
            "The finished game was not saved.",
          );
          expect(
            await sql`SELECT seat FROM game_participants WHERE game_id=${finished.view.gameId}`,
          ).toHaveLength(MAX_PLAYERS);
          const exported = await fetch(
            `${address}/export/${finished.view.gameId}`,
          );
          expect(exported.status).toBe(200);
          const replayJson = replayGameSchema.parse(await exported.json());
          expect(replayJson.playerNames).toHaveLength(MAX_PLAYERS);
          expect(replayJson.options?.variantRecipe).toBe(FULL_TABLE_RECIPE);
          for (const peer of peers) {
            peer.send("tableUnattend", { tableId });
          }
          await owner.receive(
            "tableRemoved",
            SERVER_EVENT_SCHEMAS.tableRemoved,
            (message) => message.tableId === tableId,
          );
          /* eslint-disable no-await-in-loop -- One client's replay imports must complete in wire order. */
          for (const source of ["id", "json"] as const) {
            owner.send(
              "replayCreate",
              source === "id"
                ? {
                    source: {
                      type: "saved",
                      gameId: finished.view.gameId,
                    },
                    visibility: {
                      type: "solo",
                    },
                  }
                : {
                    source: {
                      type: "imported",
                      game: replayJson,
                    },
                    visibility: {
                      type: "shared",
                      joinExisting: false,
                      spoilerFree: false,
                    },
                  },
            );
            const created = await owner.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
              entersGame,
            );
            const imported = await bootstrap(owner, created.tableId);
            expect(imported.init.mode.type).toBe(
              source === "id" ? "soloReplay" : "sharedReplay",
            );
            expect(imported.init.playerNames).toHaveLength(MAX_PLAYERS);
            expect(imported.history.events).toEqual<unknown>(
              expect.arrayContaining([
                expect.objectContaining({ type: "gameOver" }),
              ]),
            );
            const original = games[0];
            assertDefined(original, "Missing original player bootstrap.");
            expect(imported.init.options).toMatchObject(original.init.options);
            // The deck has the cards of its variant.
            expect(imported.init.deckCards).toBeUndefined();
            expect(
              imported.history.events
                .filter((event) => event.type === "draw")
                .every((event) => event.identity !== undefined),
            ).toBe(true);
            let replayPeer: ReturnType<typeof socketClient> = owner;
            if (source === "json") {
              owner.send("tableCreate", {
                password: "preserved-password",
                settings: {
                  name: "Recover this pregame",
                  maxPlayers: 3,
                  options: {
                    variantRecipe: getVariantByRecipe("r-y-g-b-p-ra").recipe,
                  },
                },
              });
              const pending = await owner.receive(
                "tableJoined",
                SERVER_EVENT_SCHEMAS.tableJoined,
              );
              const crashed = once(state.child, "close");
              state.child.kill("SIGKILL");
              await bounded(crashed, "pregame and replay process crash");
              state = start();
              address = await bounded(
                state.ready,
                "pregame and replay recovery",
              );
              const returning = socketClient(address, owner.cookie);
              sockets.push(returning.socket);
              await returning.receive("welcome", SERVER_EVENT_SCHEMAS.welcome);
              returning.send("tableReattend", { tableId: pending.tableId });
              const pregame = await returning.receive(
                "pregame",
                SERVER_EVENT_SCHEMAS.pregame,
                (message) => message.tableId === pending.tableId,
              );
              expect(pregame).toMatchObject({
                passwordProtected: true,
                settings: {
                  name: "Recover this pregame",
                  maxPlayers: 3,
                  options: {
                    variantRecipe: getVariantByRecipe("r-y-g-b-p-ra").recipe,
                  },
                },
              });
              const returningObserver = socketClient(address, observer.cookie);
              sockets.push(returningObserver.socket);
              await returningObserver.receive(
                "welcome",
                SERVER_EVENT_SCHEMAS.welcome,
              );
              returningObserver.send("tableJoin", {
                tableId: pending.tableId,
                password: "preserved-password",
              });
              await returningObserver.receive(
                "tableJoined",
                SERVER_EVENT_SCHEMAS.tableJoined,
                (message) => message.tableId === pending.tableId,
              );
              returning.send("tableReattend", { tableId: created.tableId });
              await returning.receive(
                "tableJoined",
                SERVER_EVENT_SCHEMAS.tableJoined,
                (message) =>
                  entersGame(message) && message.tableId === created.tableId,
              );
              const recovered = await bootstrap(returning, created.tableId);
              const importedPhase = imported.history.phase;
              if (
                importedPhase.type !== "replay"
                || importedPhase.sharedReplay === undefined
              ) {
                throw new Error("The imported game is not a shared replay.");
              }
              expect(recovered.init).toMatchObject({
                mode: {
                  type: "sharedReplay",
                },
                startedAt: imported.init.startedAt,
              });
              expect(recovered.history.phase).toMatchObject({
                type: "replay",
                sharedReplay: {
                  turn: importedPhase.sharedReplay.turn,
                },
              });
              expect(recovered.history.events).toEqual(imported.history.events);
              returningObserver.send("tableLeave", {
                tableId: pending.tableId,
              });
              returning.send("tableLeave", { tableId: pending.tableId });
              await returning.receive(
                "tableRemoved",
                SERVER_EVENT_SCHEMAS.tableRemoved,
                (message) => message.tableId === pending.tableId,
              );
              replayPeer = returning;
            }
            await replayPeer.request("tableUnattend", {
              tableId: created.tableId,
            });
          }
          /* eslint-enable no-await-in-loop */
        } catch (error) {
          throw new Error(
            `Full-table rust parity failed.\n${state?.output() ?? ""}`,
            { cause: error },
          );
        } finally {
          for (const socket of sockets) {
            socket.terminate();
          }
          await sql.end({ timeout: 3 });
        }
      },
    );
  }, 600_000);
});
