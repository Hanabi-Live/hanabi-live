import { describe } from "bun:test";

/** Runs a group of tests only when a test database is available. */
export const databaseDescribe =
  process.env["HANABI_TEST_DATABASE_URL"] === undefined
    ? describe.skip
    : describe;
