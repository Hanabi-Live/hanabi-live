import { defaultSettings } from "@hanabi-live/data";
import { getVariant, MAX_PLAYERS, MIN_PLAYERS } from "@hanabi-live/game";
import { describe, expect, test } from "vitest";
import type { CreateGameForm } from "./createGameForm.ts";
import {
  DEFAULT_TIME_CONTROL,
  formFromTable,
  getErrors,
  readTable,
} from "./createGameForm.ts";

const defaultForm: CreateGameForm = {
  name: "",
  password: "",
  seed: "",
  ...formFromTable(defaultSettings.createTable, "No Variant"),
};

describe("getErrors", () => {
  test("accepts the defaults", () => {
    expect(getErrors(defaultForm)).toStrictEqual({});
  });

  test("checks the clock only for a timed table that is not a speedrun", () => {
    const badClock = {
      ...defaultForm,
      timeBaseMinutes: "0",
      timePerTurnSeconds: "x",
    };
    expect(getErrors(badClock)).toStrictEqual({});
    expect(
      Object.keys(
        getErrors({
          ...badClock,
          timed: true,
        }),
      ),
    ).toStrictEqual(["timeBaseMinutes", "timePerTurnSeconds"]);
    expect(
      getErrors({
        ...badClock,
        timed: true,
        extraOptions: {
          ...defaultForm.extraOptions,
          speedrun: true,
        },
      }),
    ).toStrictEqual({});
  });

  test("accepts a variant name in any case, and refuses an unknown one", () => {
    expect(
      getErrors({
        ...defaultForm,
        variantName: " rainbow (5 suits) ",
      }),
    ).toStrictEqual({});
    expect(
      Object.keys(
        getErrors({
          ...defaultForm,
          variantName: "Not a variant",
        }),
      ),
    ).toStrictEqual(["variantName"]);
  });

  test("names each character that a seed cannot have once", () => {
    expect(
      getErrors({
        ...defaultForm,
        seed: "a b c!",
      }).seed,
    ).toBe("You cannot have these characters in a seed: (space) !");
  });
});

describe("readTable", () => {
  test("converts the base time from minutes", () => {
    const table = readTable(
      {
        ...defaultForm,
        timed: true,
        timeBaseMinutes: "1.5",
        timePerTurnSeconds: "7",
      },
      DEFAULT_TIME_CONTROL,
    );
    expect(table.options.timeControl).toStrictEqual({
      baseSeconds: 90,
      perTurnSeconds: 7,
    });
  });

  test("keeps the remembered clock in place of an invalid one", () => {
    const remembered = {
      baseSeconds: 300,
      perTurnSeconds: 15,
    };
    const table = readTable(
      {
        ...defaultForm,
        timed: true,
        timeBaseMinutes: "0",
        timePerTurnSeconds: "",
      },
      remembered,
    );
    expect(table.options.timeControl).toStrictEqual(remembered);
  });

  test("keeps no clock for an untimed table", () => {
    const table = readTable(
      {
        ...defaultForm,
        timeBaseMinutes: "10",
      },
      DEFAULT_TIME_CONTROL,
    );
    expect(table.options.timeControl).toBeUndefined();
  });

  test("uses the defaults for an unknown variant and a player count that is not a number", () => {
    const table = readTable(
      {
        ...defaultForm,
        variantName: "Not a variant",
        maxPlayers: "many",
      },
      DEFAULT_TIME_CONTROL,
    );
    expect(table.options.variantId).toBe(getVariant("No Variant").id);
    expect(table.maxPlayers).toBe(defaultSettings.createTable.maxPlayers);
  });

  test("limits the player count to the allowed range", () => {
    expect(
      readTable(
        {
          ...defaultForm,
          maxPlayers: "99",
        },
        DEFAULT_TIME_CONTROL,
      ).maxPlayers,
    ).toBe(MAX_PLAYERS);
    expect(
      readTable(
        {
          ...defaultForm,
          maxPlayers: "1",
        },
        DEFAULT_TIME_CONTROL,
      ).maxPlayers,
    ).toBe(MIN_PLAYERS);
  });
});
