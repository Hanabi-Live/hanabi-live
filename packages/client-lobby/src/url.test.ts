import type { ServerEventData } from "@hanabi-live/data";
import { afterEach, describe, expect, test, vi } from "vitest";

import { replayGameSchema, tableIdSchema } from "@hanabi-live/data";

vi.mock("./history.ts", () => ({
  show: vi.fn(),
  showOtherScores: vi.fn(),
}));
vi.mock("@hanabi-live/client-core/Globals.ts", () => ({
  globals: {
    connection: {
      send: vi.fn(),
    },
  },
}));
vi.mock("@hanabi-live/client-core/modals.ts", () => ({
  askForPassword: vi.fn(),
  showWarning: vi.fn(),
}));
vi.mock("@hanabi-live/client-core/utils.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  setBrowserAddressBarPath: vi.fn(),
}));
const { globals } = await import("@hanabi-live/client-core/Globals.ts");
const modals = await import("@hanabi-live/client-core/modals.ts");
const history = await import("./history.ts");
const { expand } = await import("@hanabi-live/client-core/hypoCompress.ts");
const { parseAndGoto, leaveTableLink } = await import("./url.ts");
const { takeReplayHypothetical } =
  await import("@hanabi-live/client-core/replayHypothetical.ts");
const { setBrowserAddressBarPath } =
  await import("@hanabi-live/client-core/utils.ts");

function welcome(
  data: Partial<ServerEventData["welcome"]> = {},
): ServerEventData["welcome"] {
  return {
    firstTimeUser: false,
    playingAtTables: [],
    spectatingAtTables: [],
    tables: [],
    ...data,
  } as ServerEventData["welcome"];
}

describe("replay URL loading", () => {
  const payload = "215abcde,00aab,0,";
  const locationDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "location",
  );
  const storageDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );

  afterEach(() => {
    if (locationDescriptor === undefined) {
      Reflect.deleteProperty(globalThis, "location");
    } else {
      Object.defineProperty(globalThis, "location", locationDescriptor);
    }
    if (storageDescriptor === undefined) {
      Reflect.deleteProperty(globalThis, "localStorage");
    } else {
      Object.defineProperty(globalThis, "localStorage", storageDescriptor);
    }
    vi.clearAllMocks();
  });

  test.each([
    [
      "shared-replay-json",
      "p4v0s3",
      "p4v0s3",
      {
        type: "shared",
        joinExisting: false,
        spoilerFree: false,
      },
    ],
    ["replay-json", "p4v0e3", "p4v0e3", { type: "solo" }],
    ["replay-json", "", undefined, { type: "solo" }],
  ])("%s preserves embedded seed %s", (route, suffix, seed, visibility) => {
    const setItem = vi.fn();
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperties(globalThis, {
      location: {
        configurable: true,
        value: new URL(`https://hanab.live/${route}/${payload}${suffix}#42`),
      },
      localStorage: {
        configurable: true,
        value: {
          setItem,
        },
      },
    });

    parseAndGoto(welcome(), vi.fn<() => void>());

    const gameJson = replayGameSchema.parse(
      JSON.parse(expand(`${payload}${suffix}`)!),
    );
    expect(send).toHaveBeenCalledWith(
      "replayCreate",
      {
        source: {
          type: "imported",
          game: {
            ...gameJson,
            seed,
          },
        },
        visibility,
      },
      expect.any(Function),
    );
    expect(setItem).toHaveBeenCalledWith(
      "watchReplayJson",
      expand(`${payload}${suffix}`),
    );
    expect(globalThis.location.hash).toBe("#42");
  });

  test.each([
    "/replay",
    "/replay/abc",
    "/replay/0",
    "/shared-replay/abc",
    "/replay-json/garbage",
    "/shared-replay-json/not%20valid",
  ])("warns about the invalid replay link %s", (path) => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(`https://hanab.live${path}`),
    });

    expect(parseAndGoto(welcome(), vi.fn<() => void>())).toBe(false);

    expect(send).not.toHaveBeenCalled();
    expect(modals.showWarning).toHaveBeenCalledWith(
      "That replay link is not valid.",
    );
    expect(setBrowserAddressBarPath).toHaveBeenCalledWith("/lobby");
  });

  test("keeps the moves of a link's hypothetical for the game screen", () => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperties(globalThis, {
      location: {
        configurable: true,
        value: new URL(`https://hanab.live/replay-json/${payload}p4v0s3,,0#1`),
      },
      localStorage: {
        configurable: true,
        value: {
          setItem: vi.fn<() => void>(),
        },
      },
    });

    parseAndGoto(welcome(), vi.fn<() => void>());

    const request = send.mock.lastCall?.[1] as
      | { readonly source: { readonly game: { hypotheticalStart?: number } } }
      | undefined;
    expect(send.mock.lastCall?.[0]).toBe("replayCreate");
    expect(request?.source.game.hypotheticalStart).toBe(0);
    expect(takeReplayHypothetical()).toStrictEqual([
      {
        type: "play",
        order: 0,
      },
    ]);
    expect(takeReplayHypothetical()).toBeUndefined();

    // A refused replay has no hypothetical to start.
    parseAndGoto(welcome(), vi.fn<() => void>());
    const onReply = send.mock.lastCall?.[2] as
      ((reply: { ok: false; refused: boolean }) => void) | undefined;
    onReply?.({
      ok: false,
      refused: true,
    });
    expect(takeReplayHypothetical()).toBeUndefined();
  });

  test("opens a link whose recipe has a rule and a reversed suit", () => {
    const recipe = "r-y-g-b-p.rev_2crit";
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperties(globalThis, {
      location: {
        configurable: true,
        value: new URL(
          `https://hanab.live/replay-json/215abcde,00aab,${recipe},`,
        ),
      },
      localStorage: {
        configurable: true,
        value: {
          setItem: vi.fn<() => void>(),
        },
      },
    });

    parseAndGoto(welcome(), vi.fn<() => void>());

    const request = send.mock.lastCall?.[1] as
      | {
          readonly source: {
            readonly game: {
              readonly options: { readonly variantRecipe: string };
            };
          };
        }
      | undefined;
    expect(send.mock.lastCall?.[0]).toBe("replayCreate");
    expect(request?.source.game.options.variantRecipe).toBe(recipe);
  });

  test("restores the personal history route", () => {
    const show = vi.spyOn(history, "show");
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL("https://hanab.live/lobby#history"),
    });

    parseAndGoto(welcome(), vi.fn<() => void>());

    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith();
  });

  test("restores the other scores history route", () => {
    const show = vi.spyOn(history, "show");
    const showOtherScores = vi.spyOn(history, "showOtherScores");
    const url = "https://hanab.live/lobby#history-other-scores-p4v0s1";
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(url),
    });

    parseAndGoto(welcome(), vi.fn<() => void>());

    expect(show).not.toHaveBeenCalled();
    expect(showOtherScores).toHaveBeenCalledWith("p4v0s1");
  });

  test.each([
    ["/game/123", undefined],
    ["/game/123/shadow/0", 0],
    ["/game/123/shadow/2", 2],
  ])("route %s => seat %i", (pathname, shadowingPlayerIndex) => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(`https://hanab.live${pathname}`),
    });

    parseAndGoto(welcome(), vi.fn<() => void>());

    expect(send).toHaveBeenCalledWith(
      "tableSpectate",
      {
        tableId: 123,
        shadowingPlayerIndex,
      },
      expect.any(Function),
    );
  });

  const tableId = tableIdSchema.parse(123);

  test.each([
    ["/replay/456", { playingAtTables: [tableId] }],
    ["/replay/456", { spectatingAtTables: [{ tableId }] }],
  ])("route %s takes precedence over reconnecting", (pathname, data) => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(`https://hanab.live${pathname}`),
    });

    parseAndGoto(welcome(data), vi.fn<() => void>());

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      "replayCreate",
      expect.objectContaining({
        source: {
          type: "saved",
          gameId: 456,
        },
        visibility: {
          type: "solo",
        },
      }),
      expect.any(Function),
    );
  });

  test.each([
    [{}, "tableJoin", { tableId: 123 }],
    // A player who refreshes the page is already at the table.
    [{ playingAtTables: [tableId] }, "tableReattend", { tableId }],
    [{ spectatingAtTables: [{ tableId }] }, "tableSpectate", { tableId }],
    // A spectator who closed another table's page is still listed there.
    [
      {
        spectatingAtTables: [
          { tableId: tableIdSchema.parse(456) },
          { tableId },
        ],
      },
      "tableSpectate",
      { tableId },
    ],
  ])("route /pre-game/123 with %o sends %s", (data, command, commandData) => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperties(globalThis, {
      location: {
        configurable: true,
        value: new URL("https://hanab.live/pre-game/123"),
      },
      localStorage: {
        configurable: true,
        value: {
          getItem: vi.fn(() => null),
        },
      },
    });

    parseAndGoto(welcome(data), vi.fn<() => void>());

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      command,
      commandData,
      expect.any(Function),
    );
  });

  test("route /pre-game/123 asks for the password of a table that has one", () => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperties(globalThis, {
      location: {
        configurable: true,
        value: new URL("https://hanab.live/pre-game/123"),
      },
      localStorage: {
        configurable: true,
        value: {
          getItem: vi.fn(() => null),
        },
      },
    });
    const table = {
      tableId,
      passwordProtected: true,
    } as ServerEventData["welcome"]["tables"][number];

    const asked = parseAndGoto(
      welcome({ tables: [table] }),
      vi.fn<() => void>(),
    );

    // The password box sends the request.
    expect(asked).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(modals.askForPassword).toHaveBeenCalledWith(tableId);
  });

  test.each(["/lobby", "/game/123", "/game/123/shadow/0"])(
    "route %s returns to an ongoing game",
    (pathname) => {
      const send = vi.spyOn(globals.connection, "send");
      Object.defineProperty(globalThis, "location", {
        configurable: true,
        value: new URL(`https://hanab.live${pathname}`),
      });

      parseAndGoto(
        welcome({ playingAtTables: [tableId] }),
        vi.fn<() => void>(),
      );

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(
        "tableReattend",
        { tableId },
        expect.any(Function),
      );
    },
  );

  test.each([
    ["/game/123", true],
    ["/game/123/shadow/1", true],
    ["/pre-game/123", true],
    ["/game/1234", false],
    ["/replay/123", false],
    ["/lobby", false],
  ])("a gone table at %s leaves its link: %s", (pathname, leaves) => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(`https://hanab.live${pathname}`),
    });

    leaveTableLink(123);

    expect(vi.mocked(setBrowserAddressBarPath).mock.calls).toStrictEqual(
      leaves ? [["/lobby"]] : [],
    );
  });
});

type Answer =
  { readonly ok: true } | { readonly ok: false; readonly refused: boolean };

/** Answers each request with the reply. Returns the mock of `send`. */
function answer(reply: Answer) {
  return vi
    .spyOn(globals.connection, "send")
    .mockImplementation((_command, _data, onReply) => {
      (onReply as ((reply: unknown) => void) | undefined)?.(reply);
    });
}

describe("table creation URL", () => {
  const locationDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "location",
  );

  afterEach(() => {
    if (locationDescriptor === undefined) {
      Reflect.deleteProperty(globalThis, "location");
    } else {
      Object.defineProperty(globalThis, "location", locationDescriptor);
    }
    vi.clearAllMocks();
  });

  function visit(variantRecipe: string) {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(
        `https://hanab.live/create-table?variantRecipe=${encodeURIComponent(variantRecipe)}`,
      ),
    });
    parseAndGoto(welcome({ username: "Alice" }), vi.fn<() => void>());
  }

  test("sends the variant's recipe", () => {
    const send = answer({ ok: true });
    visit("r-y-g-b-p-ra");
    expect(send.mock.calls[0]?.[1]).toHaveProperty(
      "settings.options.variantRecipe",
      "r-y-g-b-p-ra",
    );
  });

  test.each([
    [true, ["/lobby"]],
    [false, []],
  ] as const)(
    "leaves the URL only when the server refuses it (refused: %s)",
    (refused, paths) => {
      const send = answer({
        ok: false,
        refused,
      });
      visit("r-y-g-b-p");
      expect(send).toHaveBeenCalledTimes(1);
      expect(
        vi.mocked(setBrowserAddressBarPath).mock.calls.map(([path]) => path),
      ).toStrictEqual(paths);
    },
  );
});

describe("going back to a table", () => {
  const tableId = tableIdSchema.parse(123);

  test("reports that we go to a table, and when the server refuses", () => {
    vi.spyOn(globals.connection, "send").mockImplementation(
      (_command, _data, onReply) => {
        onReply?.({
          ok: false,
          refused: true,
        });
      },
    );
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL("https://hanab.live/lobby"),
    });
    const onRefused = vi.fn<() => void>();

    expect(
      parseAndGoto(welcome({ playingAtTables: [tableId] }), onRefused),
    ).toBe(true);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  test("goes back to the game in the URL that we did not get to before a reconnect", () => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL(`https://hanab.live/game/${tableId}`),
    });

    parseAndGoto(
      welcome({ playingAtTables: [tableId] }),
      vi.fn<() => void>(),
      welcome(),
    );

    expect(send.mock.lastCall?.[0]).toBe("tableReattend");
  });

  test("reports that we stay in the lobby", () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL("https://hanab.live/lobby"),
    });

    expect(parseAndGoto(welcome(), vi.fn<() => void>())).toBe(false);
  });

  test("a first-time user leaves the link that they came from", () => {
    const send = vi.spyOn(globals.connection, "send");
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: new URL("https://hanab.live/pre-game/5"),
    });

    expect(
      parseAndGoto(welcome({ firstTimeUser: true }), vi.fn<() => void>()),
    ).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(setBrowserAddressBarPath).toHaveBeenCalledWith("/lobby");
  });
});
