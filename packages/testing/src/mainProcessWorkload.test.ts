/* eslint-disable no-await-in-loop -- Each lane follows the actual client protocol in order. */
import { DEFAULT_MAX_PLAYERS, SERVER_EVENT_SCHEMAS } from "@hanabi-live/data";
import { expect, test } from "bun:test";
import { assertDefined } from "complete-common";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { WebSocket } from "ws";
import {
  bounded,
  cookieUserId,
  databaseDescribe,
  entersGame,
  login,
  ourPlayerIndex,
  settleLanes,
  socketClient,
  stopChild,
  withServerRoot,
} from "./mainProcessSupport.ts";

/** The deal of this two-player seed lets the players alternate 25 plays. */
const SEED_SUFFIX = "77621";
/** The card order that each turn plays. */
const PLAYS = [
  0, 8, 3, 11, 12, 13, 14, 15, 4, 17, 16, 19, 20, 9, 2, 21, 24, 6, 10, 25, 28,
  27, 22, 31, 18,
] as const;

databaseDescribe("normal-server protocol workload", () => {
  test("executes matched gameplay, live reconnects, and cold historical replays", async () => {
    await withServerRoot(
      "normal-workload",
      "localhost",
      async ({ database, start: startServer }) => {
        const sql = database.connect();
        let processState: ReturnType<typeof startServer> | undefined;
        const sockets = new Set<WebSocket>();
        const completed: Array<{
          gameId: number;
          aliceCookie: string;
          bobCookie: string;
        }> = [];
        try {
          processState = startServer();
          let address = await bounded(processState.ready, "Server readiness");
          const page = await fetch(address, {
            signal: AbortSignal.timeout(5000),
          });
          expect(page.status).toBe(200);
          await page.text();

          async function connect(cookie: string) {
            const peer = socketClient(address, cookie);
            sockets.add(peer.socket);
            await peer.receive("welcome", SERVER_EVENT_SCHEMAS.welcome);
            return peer;
          }

          async function close(peer: ReturnType<typeof socketClient>) {
            const closed = once(peer.socket, "close");
            peer.socket.close();
            await bounded(closed, "evaluation client close");
            sockets.delete(peer.socket);
          }

          async function unattend(
            peer: ReturnType<typeof socketClient>,
            tableId: number,
          ) {
            await peer.request("tableUnattend", { tableId });
          }

          async function bootstrap(
            peer: ReturnType<typeof socketClient>,
            tableId: number,
          ) {
            const init = await peer.request("gameInitLoad", { tableId });
            peer.send("gameStateLoad", { tableId });
            const history = await peer.receive(
              "gameState",
              SERVER_EVENT_SCHEMAS.gameState,
            );
            if (
              init.mode.type !== "soloReplay"
              && init.mode.type !== "sharedReplay"
            ) {
              peer.send("gameLoaded", { tableId });
            }
            return {
              init,
              history,
            };
          }
          await settleLanes(
            Array.from({ length: 4 }, async (_, lane) => {
              for (let game = 0; game < 2; game++) {
                const aliceCookie = await login(
                  address,
                  `Bench${lane}${game}Alice`,
                );
                const bobCookie = await login(
                  address,
                  `Bench${lane}${game}Bob`,
                );
                let alice = await connect(aliceCookie);
                const bob = await connect(bobCookie);
                alice.send("tableCreate", {
                  settings: {
                    name: "Benchmark",
                    maxPlayers: DEFAULT_MAX_PLAYERS,
                    options: {},
                    seedSuffix: SEED_SUFFIX,
                  },
                });
                const { tableId } = await alice.receive(
                  "tableJoined",
                  SERVER_EVENT_SCHEMAS.tableJoined,
                );
                bob.send("tableJoin", { tableId });
                await bob.receive(
                  "tableJoined",
                  SERVER_EVENT_SCHEMAS.tableJoined,
                );
                alice.send("tableStart", {
                  tableId,
                  intendedPlayerIds: [
                    cookieUserId(aliceCookie),
                    cookieUserId(bobCookie),
                  ],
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
                const [a, b] = await Promise.all([
                  bootstrap(alice, tableId),
                  bootstrap(bob, tableId),
                ]);
                const aliceSeat = ourPlayerIndex(a.init);
                const bobSeat = ourPlayerIndex(b.init);
                assertDefined(aliceSeat, "Alice has no seat.");
                assertDefined(bobSeat, "Bob has no seat.");
                expect(
                  [aliceSeat, bobSeat].toSorted((left, right) => left - right),
                ).toEqual([0, 1]);
                for (const [turn, order] of PLAYS.entries()) {
                  const peer = turn % 2 === aliceSeat ? alice : bob;
                  peer.send("playerAction", {
                    tableId,
                    action: {
                      type: "play",
                      order,
                    },
                  });
                  await peer.receive(
                    "gameEvent",
                    SERVER_EVENT_SCHEMAS.gameEvent,
                    (data) =>
                      data.events.some(
                        (event) =>
                          event.type === "play" && event.order === order,
                      ),
                  );
                  if (turn !== 4) {
                    continue;
                  }

                  await close(alice);
                  alice = await connect(aliceCookie);
                  alice.send("tableReattend", { tableId });
                  await alice.receive(
                    "tableJoined",
                    SERVER_EVENT_SCHEMAS.tableJoined,
                    entersGame,
                  );
                  const restored = await bootstrap(alice, tableId);
                  expect(ourPlayerIndex(restored.init)).toBe(aliceSeat);
                  expect(
                    restored.history.events.filter(
                      (event) => event.type === "play",
                    ),
                  ).toHaveLength(5);
                  expect(
                    restored.history.events.some(
                      (event) =>
                        event.type === "draw"
                        && event.playerIndex === aliceSeat
                        && event.identity === undefined,
                    ),
                  ).toBe(true);
                }
                await alice.receive(
                  "gameFinished",
                  SERVER_EVENT_SCHEMAS.gameFinished,
                  (event) => event.tableId === tableId,
                );
                const finished = await bootstrap(alice, tableId);
                expect(finished.init.mode.type).toBe("sharedReplay");
                expect(
                  finished.history.events.filter(
                    (event) => event.type === "play",
                  ),
                ).toHaveLength(25);
                const gameId =
                  finished.init.mode.type === "sharedReplay"
                    ? finished.init.mode.gameId
                    : undefined;
                assertDefined(gameId, "The finished game was not saved.");
                completed.push({
                  gameId,
                  aliceCookie,
                  bobCookie,
                });
                for (const peer of [alice, bob]) {
                  await unattend(peer, tableId);
                  await close(peer);
                }
              }
            }),
          );
          expect(await sql`SELECT score FROM games`).toEqual<unknown>(
            Array.from({ length: 8 }, () => ({ score: 25 })),
          );
          expect(
            // Each action is 3 bytes.
            await sql`SELECT sum(octet_length(actions) / 3)::int AS count FROM game_actions`,
          ).toEqual<unknown>([{ count: 200 }]);
          expect(
            await sql`SELECT count(*)::int AS count FROM game_participants`,
          ).toEqual<unknown>([{ count: 16 }]);
          expect(
            await sql`
              SELECT g.seed, (SELECT jsonb_agg(get_byte(a.actions, i * 3 + 1) ORDER BY i)
                FROM game_actions a, generate_series(0, octet_length(a.actions) / 3 - 1) i
                WHERE a.game_id=g.id AND get_byte(a.actions, i * 3)=0) AS plays
              FROM games g
            `,
          ).toEqual<unknown>(
            Array.from({ length: 8 }, () => ({
              seed: `p2v0s${SEED_SUFFIX}`,
              plays: PLAYS,
            })),
          );
          const statsDeadline = performance.now() + 5000;
          for (;;) {
            const [stats] = await sql<Array<{ users: number }>>`
              SELECT COALESCE((SELECT SUM(num_games) FROM user_stats WHERE variant_id=0),0)::int AS users
            `;
            if (stats?.users === 16) {
              break;
            }
            if (performance.now() > statsDeadline) {
              throw new Error("Derived statistics did not settle.");
            }
            await delay(10);
          }
          await stopChild(processState.child);
          processState = startServer();
          address = await bounded(
            processState.ready,
            "Server cold replay readiness",
          );
          await delay(50);
          async function readReplay(
            peer: ReturnType<typeof socketClient>,
            gameId: number,
          ) {
            peer.send("replayCreate", {
              source: {
                type: "saved",
                gameId,
              },
              visibility: {
                type: "solo",
              },
            });
            const { tableId } = await peer.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
              entersGame,
            );
            const replay = await bootstrap(peer, tableId);
            expect(replay.init.mode).toMatchObject({
              type: "soloReplay",
              gameId,
            });
            expect(
              replay.history.events.filter((event) => event.type === "play"),
            ).toHaveLength(25);
            await unattend(peer, tableId);
          }
          await settleLanes(
            completed.map(async (game) => {
              const peer = await connect(game.bobCookie);
              await settleLanes([
                (async () => {
                  for (let index = 0; index < 20; index++) {
                    await readReplay(peer, game.gameId);
                  }
                })(),
                (async () => {
                  for (let index = 0; index < 10; index++) {
                    const returning = await connect(game.aliceCookie);
                    await readReplay(returning, game.gameId);
                    await close(returning);
                  }
                })(),
              ]);
              await close(peer);
            }),
          );
        } catch (error) {
          throw new Error(
            `Server evaluation failed.\n${processState?.output() ?? ""}`,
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
