import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { z } from "zod";

const evaluationConnectionSchema = z.strictObject({
  host: z
    .string()
    .refine(
      (host) =>
        host.startsWith("/") || host === "localhost" || host === "127.0.0.1",
      "The tests need a local PostgreSQL server.",
    ),
  username: z.string(),
  password: z.string(),
  port: z.number().int().positive(),
  database: z.string().regex(/^hanabi_test_[\da-f]{32}$/u),
});

type EvaluationConnection = z.infer<typeof evaluationConnectionSchema>;

interface EvaluationDatabase {
  connection: EvaluationConnection;
  connect: () => postgres.Sql;
  close: () => Promise<void>;
}

function evaluationPool(connection: EvaluationConnection): postgres.Sql {
  return postgres({
    ...evaluationConnectionSchema.parse(connection),
    ssl: false,
    max: 3,
    connect_timeout: 3,
    idle_timeout: 0,
    max_lifetime: 0,
    connection: {
      statement_timeout: 2000,
      lock_timeout: 2000,
      idle_in_transaction_session_timeout: 3000,
    },
    onnotice: () => undefined,
  });
}

const liveTableSchema = z.object({
  id: z.number().int().positive(),
  revision: z.number().int().nonnegative(),
  payload: z.string().nullable(),
});

const livePartSchema = z.object({
  table_id: z.number().int().positive(),
  part: z.string(),
  value: z.string(),
});

export interface LiveTable {
  readonly id: number;
  readonly revision: number;
  readonly payload: unknown;
}

/**
 * The lists that a checkpoint stores as parts, as `server/src/checkpoint.rs` defines them: the
 * prefix of each part's key, the path to the object that holds the list, the list's field, and
 * whether the list is an array. The head holds each list empty.
 */
const PART_LISTS = [
  ["chat", [], "chat", true],
  ["step", ["phase", "snapshot", "game"], "steps", true],
  ["notes", ["phase", "snapshot"], "notes", true],
  ["spectatorNotes", ["phase", "snapshot"], "spectator_notes", false],
] as const;

/**
 * The part that holds a game's start, and where the head would hold each of its fields, as
 * `server/src/checkpoint.rs` defines them.
 */
const GAME_START = "game/start";
const GAME_START_PATHS = [
  [["phase", "snapshot"], "players"],
  [["phase", "snapshot", "game"], "setup"],
] as const;

/** The object at a path in a checkpoint's JSON, if there is one. */
function objectAt(
  head: unknown,
  path: readonly string[],
): Record<string, unknown> | undefined {
  let parent: unknown = head;
  for (const key of path) {
    parent =
      typeof parent === "object" && parent !== null
        ? (parent as Record<string, unknown>)[key]
        : undefined;
  }
  return typeof parent === "object" && parent !== null
    ? (parent as Record<string, unknown>)
    : undefined;
}

/** Rebuilds a checkpoint's JSON from its head and parts, as the server does. */
function withParts(head: unknown, parts: ReadonlyMap<string, string>): unknown {
  const start = parts.get(GAME_START);
  if (start !== undefined) {
    const fields = JSON.parse(start) as Record<string, unknown>;
    for (const [path, field] of GAME_START_PATHS) {
      const parent = objectAt(head, path);
      if (parent !== undefined) {
        parent[field] = fields[field];
      }
    }
  }
  for (const [prefix, path, field, isArray] of PART_LISTS) {
    const parent = objectAt(head, path);
    if (parent === undefined) {
      continue;
    }
    const entries = [...parts]
      .filter(([key]) => key.startsWith(`${prefix}/`))
      .map(
        ([key, value]) =>
          [key.slice(prefix.length + 1), JSON.parse(value) as unknown] as const,
      );
    parent[field] = isArray
      ? entries
          .toSorted(([a], [b]) => Number(a) - Number(b))
          .map(([, value]) => value)
      : Object.fromEntries(entries);
  }
  return head;
}

/** Reads the live tables that the server saved, in table order. */
export async function liveTables(
  sql: postgres.Sql,
): Promise<readonly LiveTable[]> {
  const [rows, partRows] = await sql.begin(async (transaction) => [
    await transaction`SELECT id, revision, payload FROM live_tables ORDER BY id`,
    await transaction`SELECT table_id, part, value FROM live_table_parts`,
  ]);
  const parts = new Map<number, Map<string, string>>();
  for (const row of partRows) {
    const { table_id: tableId, part, value } = livePartSchema.parse(row);
    const tableParts = parts.get(tableId) ?? new Map<string, string>();
    tableParts.set(part, value);
    parts.set(tableId, tableParts);
  }
  return rows.map((row) => {
    const { id, revision, payload } = liveTableSchema.parse(row);
    return {
      id,
      revision,
      payload:
        payload === null
          ? undefined
          : withParts(JSON.parse(payload), parts.get(id) ?? new Map()),
    };
  });
}

/** Provision a disposable database, never source .env or touch the ordinary app schema. */
export async function evaluationDatabase(): Promise<EvaluationDatabase> {
  const selector = process.env["HANABI_TEST_DATABASE_URL"];
  if (selector === undefined) {
    throw new Error(
      "Set HANABI_TEST_DATABASE_URL to an explicit disposable PostgreSQL test service.",
    );
  }
  if (
    !selector.startsWith("postgres://")
    && !selector.startsWith("postgresql://")
  ) {
    throw new Error(
      "Set HANABI_TEST_DATABASE_URL to a PostgreSQL URL, such as: postgres://postgres@127.0.0.1:5432/postgres",
    );
  }
  const url = new URL(selector);
  const server = evaluationConnectionSchema.omit({ database: true }).parse({
    host: url.searchParams.get("host") ?? url.hostname,
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    port: url.port === "" ? 5432 : Number(url.port),
  });
  const database = url.pathname.slice(1);
  const options = {
    ...server,
    ssl: false as const,
    max: 3,
    connect_timeout: 3,
    idle_timeout: 3,
    connection: {
      // Database DDL can wait for a forced checkpoint during parallel tests.
      statement_timeout: 30_000,
      lock_timeout: 2000,
      idle_in_transaction_session_timeout: 3000,
    },
    onnotice: () => undefined,
  };
  const admin = postgres({
    ...options,
    database,
    max: 1,
  });
  const name = `hanabi_test_${randomUUID().replaceAll("-", "")}`;
  try {
    await admin`CREATE DATABASE ${admin(name)}`;
  } catch (error) {
    await admin.end({ timeout: 3 });
    throw error;
  }
  const connection = {
    ...server,
    database: name,
  };
  return {
    connection,
    connect: () => evaluationPool(connection),
    async close() {
      try {
        // A connection that a failed run left open would otherwise stop the drop.
        await admin`DROP DATABASE ${admin(name)} WITH (FORCE)`;
      } finally {
        await admin.end({ timeout: 3 });
      }
    },
  };
}
