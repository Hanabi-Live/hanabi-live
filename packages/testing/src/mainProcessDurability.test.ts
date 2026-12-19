/* eslint-disable no-await-in-loop -- Each lane follows the actual client protocol in order. */
import { DEFAULT_MAX_PLAYERS, SERVER_EVENT_SCHEMAS } from "@hanabi-live/data";
import { expect, test } from "bun:test";
import { assertDefined } from "complete-common";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { WebSocket } from "ws";
import { z } from "zod";
import { liveTables } from "./database.ts";
import {
  bounded,
  cookieUserId,
  databaseDescribe,
  entersGame,
  login,
  ourPlayerIndex,
  socketClient,
  withServerRoot,
} from "./mainProcessSupport.ts";

databaseDescribe("Rust actor durability and ownership", () => {
  test.each(["crash", "lost ownership"] as const)(
    "fences replaced sessions during persistence and recovers after %s",
    async (failure) => {
      await withServerRoot(
        "rust-recovery",
        "localhost",
        async ({ database, start }) => {
          const sql = database.connect();
          let state: ReturnType<typeof start> | undefined;
          const sockets: WebSocket[] = [];
          try {
            state = start();
            let address = await bounded(state.ready, "Rust recovery readiness");
            const aliceCookie = await login(address, "RecoveryAlice");
            const bobCookie = await login(address, "RecoveryBob");
            async function connect(cookie: string) {
              const peer = socketClient(address, cookie);
              sockets.push(peer.socket);
              const frames: string[] = [];
              peer.socket.on("message", (raw: Buffer) => {
                frames.push(raw.toString());
              });
              await peer.receive("welcome", SERVER_EVENT_SCHEMAS.welcome);
              return {
                ...peer,
                frames,
              };
            }
            let alice = await connect(aliceCookie);
            let bob = await connect(bobCookie);
            alice.send("tableCreate", {
              settings: {
                name: "Recovery",
                maxPlayers: DEFAULT_MAX_PLAYERS,
                options: {},
              },
            });
            const { tableId } = await alice.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
            );
            bob.send("tableJoin", { tableId });
            await bob.receive("tableJoined", SERVER_EVENT_SCHEMAS.tableJoined);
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
            async function bootstrap(peer: ReturnType<typeof socketClient>) {
              const init = await peer.request("gameInitLoad", { tableId });
              peer.send("gameStateLoad", { tableId });
              const history = await peer.receive(
                "gameState",
                SERVER_EVENT_SCHEMAS.gameState,
              );
              peer.send("gameLoaded", { tableId });
              return {
                init,
                history,
              };
            }
            const [a, b] = await Promise.all([
              bootstrap(alice),
              bootstrap(bob),
            ]);
            await alice.receive(
              "connections",
              SERVER_EVENT_SCHEMAS.connections,
              (data) => data.connections.every(Boolean),
            );
            await bob.receive(
              "connections",
              SERVER_EVENT_SCHEMAS.connections,
              (data) => data.connections.every(Boolean),
            );
            const activeIsAlice = ourPlayerIndex(a.init) === 0;
            const active = activeIsAlice ? alice : bob;
            const other = activeIsAlice ? bob : alice;
            const initial = activeIsAlice ? a : b;
            const card = initial.history.events.find(
              (event) => event.type === "draw" && event.playerIndex === 0,
            );
            assertDefined(card, "Missing active player's initial hand.");
            if (card.type !== "draw") {
              throw new Error("Expected a draw.");
            }
            const startedState = await liveTables(sql);
            expect(startedState.length).toBeGreaterThan(0);
            const action = {
              tableId,
              action: {
                type: "play",
                order: card.order,
              },
            } as const;
            let replacement: Awaited<ReturnType<typeof connect>> | undefined;
            // Holds the table's checkpoint row so that the action's save waits.
            const blocker = await sql.reserve();
            try {
              await active.refused("playerAction", {
                tableId,
                action: {
                  type: "play",
                  order: 9999,
                },
              });
              await blocker`SET idle_in_transaction_session_timeout = 0`;
              await blocker`BEGIN`;
              await blocker`SELECT id FROM live_tables WHERE id = ${tableId} FOR UPDATE`;
              active.send("playerAction", action);
              const deadline = performance.now() + 1500;
              for (;;) {
                const rows = await sql`
                  SELECT EXISTS(
                    SELECT 1 FROM pg_stat_activity
                    WHERE wait_event_type = 'Lock' AND query LIKE 'UPDATE live_tables%'
                  ) AS blocked
                `;
                if (
                  z.array(z.object({ blocked: z.boolean() })).parse(rows)[0]
                    ?.blocked === true
                ) {
                  break;
                }
                if (performance.now() > deadline) {
                  throw new Error(
                    "Rust action did not wait for its checkpoint write.",
                  );
                }
                await delay(10);
              }
              expect(
                active.frames.some((message) =>
                  message.startsWith("gameEvent "),
                ),
              ).toBe(false);
              replacement = await connect(
                activeIsAlice ? aliceCookie : bobCookie,
              );
              await blocker`ROLLBACK`;
              await other.receive(
                "gameEvent",
                SERVER_EVENT_SCHEMAS.gameEvent,
                (data) =>
                  data.events.some(
                    (event) =>
                      event.type === "play"
                      || event.type === "discard"
                      || event.type === "misplay",
                  ),
              );
              expect(
                active.frames.some((message) =>
                  message.startsWith("gameEvent "),
                ),
              ).toBe(false);
              expect(
                replacement.frames.some((message) =>
                  message.startsWith("gameEvent "),
                ),
              ).toBe(false);
            } finally {
              await blocker`ROLLBACK`;
              blocker.release();
            }
            if (activeIsAlice) {
              alice = replacement;
            } else {
              bob = replacement;
            }
            replacement.send("tableReattend", { tableId });
            await replacement.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
              entersGame,
            );
            await bootstrap(replacement);
            // Resending the applied move is rejected: it is no longer this player's turn.
            await replacement.refused("playerAction", action);
            replacement.send("gameStateLoad", { tableId });
            const onceOnly = await replacement.receive(
              "gameState",
              SERVER_EVENT_SCHEMAS.gameState,
            );
            expect(
              onceOnly.events.filter(
                (event) =>
                  event.type === "play"
                  || event.type === "discard"
                  || event.type === "misplay",
              ),
            ).toHaveLength(1);
            const acknowledged = await liveTables(sql);
            if (failure === "lost ownership") {
              const stopped = once(state.child, "close");
              // End the server's connection that holds live-table ownership.
              await sql`
                SELECT pg_terminate_backend(pid) FROM pg_stat_activity
                WHERE datname = current_database() AND application_name LIKE 'hanabi-live-%-ownership'
              `;
              await bounded(stopped, "Rust fail-closed shutdown", 15_000);
              expect(state.child.exitCode).not.toBe(0);
            } else {
              const closed = once(state.child, "close");
              state.child.kill("SIGKILL");
              await bounded(closed, "Rust crash");
            }
            expect(await liveTables(sql)).toEqual(acknowledged);
            state = start();
            address = await bounded(
              state.ready,
              "Rust cold recovery readiness",
            );
            const returning = await connect(
              activeIsAlice ? aliceCookie : bobCookie,
            );
            returning.send("tableReattend", { tableId });
            await returning.receive(
              "tableJoined",
              SERVER_EVENT_SCHEMAS.tableJoined,
              entersGame,
            );
            const restored = await bootstrap(returning);
            expect(ourPlayerIndex(restored.init)).toBe(0);
            expect(
              restored.history.events.filter(
                (event) =>
                  event.type === "play"
                  || event.type === "discard"
                  || event.type === "misplay",
              ),
            ).toHaveLength(1);
            expect(
              restored.history.events.some(
                (event) =>
                  event.type === "draw"
                  && event.playerIndex === 0
                  && event.identity === undefined,
              ),
            ).toBe(true);
            await returning.refused("playerAction", action);
            returning.send("gameStateLoad", { tableId });
            const duplicate = await returning.receive(
              "gameState",
              SERVER_EVENT_SCHEMAS.gameState,
            );
            expect(
              duplicate.events.filter(
                (event) =>
                  event.type === "play"
                  || event.type === "discard"
                  || event.type === "misplay",
              ),
            ).toHaveLength(1);
          } catch (error) {
            throw new Error(
              `Rust actor acceptance failed.\n${state?.output() ?? ""}`,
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
    },
    600_000,
  );
});
