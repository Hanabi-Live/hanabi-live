// The client has four layers. The core (the files at the top of "src", "types", and "enums") is
// what every screen shares. The lobby ("lobby", "gameList", and "publicPages") and the game
// ("game") each build on the core, and not on each other. The app ("app" and "standalone") puts
// them together. Each file imports only from its own layer and the layers below it, so that the
// lobby and the game can become their own packages.

import { expect, test } from "vitest";

type Layer = "app" | "core" | "game" | "lobby";

/** The layers that the files of each layer may import from. */
const ALLOWED_IMPORTS = {
  app: ["app", "core", "game", "lobby"],
  core: ["core"],
  game: ["core", "game"],
  lobby: ["core", "lobby"],
} as const satisfies Record<Layer, readonly Layer[]>;

/**
 * The imports that break the layers today. Remove an entry when its import goes, and do not add
 * one: move the shared code to the core instead, or have the app connect the two layers.
 */
const KNOWN_VIOLATIONS: ReadonlySet<string> = new Set([
  "AchievementToasts.tsx -> publicPages/Achievements.tsx",
  "chat.ts -> game/gameChatSlice.ts",
  "chat.ts -> lobby/chat/ChatBox.tsx",
  "chat.ts -> lobby/chat/lobbyChatSlice.ts",
  "chat.ts -> lobby/pregame/pregameSlice.ts",
  "chatCommands.ts -> lobby/createGame.ts",
  "chatCommands.ts -> lobby/createReplayJson.ts",
  "game/backToLobby.ts -> lobby/pregame/pregameSlice.ts",
  "game/GameChatBox.tsx -> lobby/chat/ChatBox.tsx",
  "game/gameChatSlice.ts -> lobby/chat/ChatBox.tsx",
  "game/gameCommands.ts -> lobby/tables/tablesSlice.ts",
  "game/gameInfoTooltip.ts -> lobby/tables/tablesSlice.ts",
  "game/gameInfoTooltip.ts -> lobby/users/usersSlice.ts",
  "game/main.ts -> lobby/chat/LobbyChat.tsx",
  "game/main.ts -> lobby/lobbyPage.ts",
  "lobby/createReplayJson.ts -> game/gameSession.ts",
  "lobby/createReplayJson.ts -> game/types/ClientAction.ts",
  "lobby/createReplayJson.ts -> game/types/ReplayState.ts",
  "lobby/lobbyCommands.ts -> game/main.ts",
  "lobby/lobbyCommands.ts -> game/ui/reactive/views/spectatorsView.ts",
  "lobby/login.ts -> app/websocketInit.ts",
  "lobby/pregame/pregame.ts -> game/GameChatBox.tsx",
  "lobby/pregame/Pregame.tsx -> game/efficiency.ts",
  "lobby/pregame/Pregame.tsx -> game/newUi/tableView.ts",
  "onlineUsers.ts -> lobby/users/usersSlice.ts",
  "publicPages/Achievements.tsx -> game/newUi/Card.tsx",
  "publicPages/Achievements.tsx -> game/newUi/Pip.tsx",
  "startupScreen.ts -> game/main.ts",
  "startupScreen.ts -> lobby/login.ts",
  "store.ts -> game/gameChatSlice.ts",
  "store.ts -> game/gameSlice.ts",
  "store.ts -> game/newUi/newUiSlice.ts",
  "store.ts -> lobby/chat/lobbyChatSlice.ts",
  "store.ts -> lobby/gameHistory/historySlice.ts",
  "store.ts -> lobby/login/loginSlice.ts",
  "store.ts -> lobby/pregame/pregameSlice.ts",
  "store.ts -> lobby/tables/tablesSlice.ts",
  "store.ts -> lobby/users/usersSlice.ts",
  "wire.ts -> game/hypotheticalState.ts",
  "wire.ts -> game/types/ClientAction.ts",
]);

/** The path of this file from "src", which the paths of `import.meta.glob` start from. */
const THIS_FILE = "layers.test.ts";

const IMPORT_SPECIFIER =
  /(?:\bfrom|\bimport\(?)\s*["'](?<specifier>\.[^"']+)["']/gu;

/** Resolves a relative import to its path from "src". */
function resolve(from: string, specifier: string): string {
  const parts = from.split("/").slice(0, -1);
  for (const part of specifier.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== ".") {
      parts.push(part);
    }
  }
  return parts.join("/");
}

function getLayer(path: string): Layer {
  const [top] = path.split("/", 1);
  if (!path.includes("/")) {
    return "core";
  }
  switch (top) {
    case "enums":
    case "types": {
      return "core";
    }

    case "app":
    case "standalone": {
      return "app";
    }

    case "game": {
      return "game";
    }

    case "gameList":
    case "lobby":
    case "publicPages": {
      return "lobby";
    }

    default: {
      throw new Error(
        `The folder "${top}" has no layer. Add it to "getLayer".`,
      );
    }
  }
}

/** The source of each module of the client that is not a test, by its path from "src". */
const SOURCES: ReadonlyArray<readonly [string, string]> = Object.entries(
  import.meta.glob<string>(
    ["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx"],
    {
      query: "?raw",
      import: "default",
      eager: true,
    },
  ),
).map(([path, source]) => [resolve(THIS_FILE, path), source]);

test("each file imports only from its own layer and the layers below it", () => {
  const violations = new Set<string>();
  for (const [path, source] of SOURCES) {
    const allowed: readonly Layer[] = ALLOWED_IMPORTS[getLayer(path)];
    for (const match of source.matchAll(IMPORT_SPECIFIER)) {
      const imported = resolve(path, match.groups!["specifier"]!);
      if (!allowed.includes(getLayer(imported))) {
        violations.add(`${path} -> ${imported}`);
      }
    }
  }

  const added = [...violations].filter(
    (violation) => !KNOWN_VIOLATIONS.has(violation),
  );
  const fixed = [...KNOWN_VIOLATIONS].filter(
    (violation) => !violations.has(violation),
  );
  expect({
    added,
    fixed,
  }).toStrictEqual({
    added: [],
    fixed: [],
  });
});
