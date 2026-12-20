// Takes screenshots of the site's screens at several widths. It starts this checkout's server with
// a disposable database and seeds it through the client protocol, so that every run sees the same
// pages. Run it through "runTests.ts", which provides the database and builds the server and a
// development client: `bun run ui-screenshots [options]`. An error or warning in a page, a New UI
// game screen whose hands, play stacks, and discard pile do not line up at the top, a New UI bar
// along the bottom of the screen with two rows, fails the run.

// Options:
// - `--reason <text>`: Required. What the user should look at in the screenshots. The top of
//   "index.html" shows it, so that a user who finds the page later knows why it was made.
// - `--state <name>`: Only this state. Repeat it for more than one.
// - `--width <pixels>`: Only this width. Repeat it for more than one.
// - `--dark`: Show the dark theme, which the "Dark mode" setting turns on. The screenshots end in
//   "-dark.png".
// - `--webkit`: Use WebKit, the engine of Safari, instead of Chromium, to reproduce a bug that a
//   player reports in Safari. The screenshots end in "-webkit.png".
// - `--compare <git ref>`: Also report every computed style that differs from the stylesheets of
//   that ref, and take a screenshot with them wherever a difference shows.

// Each run deletes the screenshots of the run before it. It writes "index.html", a page that shows
// every screenshot of the run, so that they can be opened together.

// Each state sets up what it shows, so that it can run alone. The states that show the lobby run
// first, one at a time, since they show every account that is online and every table. The isolated
// states then run in several browser pages at once. Each page uses its own accounts.

/* eslint-disable no-await-in-loop -- A browser page visits its states one at a time. */

import { assertDefined } from "complete-common";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import type { Socket } from "node:net";
import { createConnection, createServer } from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import type { Browser, BrowserContext, Page } from "playwright";
import { chromium, webkit } from "playwright";
import {
  buildBundle,
  BUNDLE_FILENAME,
  installBrowser,
} from "./browserSupport.ts";
import type { evaluationDatabase } from "./database.ts";
import { bounded, ROOT, withServerRoot } from "./mainProcessSupport.ts";
import type { Cast, Seed } from "./uiScreenshotsCast.ts";
import {
  BEST_SCORES_USERNAME,
  BOB,
  BOBS_GAME_VARIANT_IDS,
  createCast,
  H_GROUP_LEVEL,
  seed,
  USERNAME,
} from "./uiScreenshotsCast.ts";
import {
  compareStyles,
  getColumnTops,
  getLoadAnimations,
  getOverflows,
  getPressOverflows,
  hasTwoRowBar,
  recordLoadAnimations,
  showDarkTheme,
} from "./uiScreenshotsChecks.ts";
import type { Options } from "./uiScreenshotsOptions.ts";
import { parseOptions, SIZES } from "./uiScreenshotsOptions.ts";
import { settle, useStylesheet } from "./uiScreenshotsPage.ts";
import type { State } from "./uiScreenshotsStates.ts";
import { getStates } from "./uiScreenshotsStates.ts";
// eslint-disable-next-line import-x/no-relative-packages -- The game library has no catalog.
import { addTestVariants } from "../../game/test/testVariants.ts";

// The screenshots create tables and draw cards of the test variants, by their names.
addTestVariants();

// eslint-disable-next-line @typescript-eslint/strict-void-return -- promisify ignores the ChildProcess return value.
const run = promisify(execFile);

const OUTPUT_DIRECTORY = path.join(ROOT, "dist/ui-screenshots");

/**
 * A domain that is not local, so that the server renders the pages as it does in production. The
 * browser resolves it to the server's address.
 */
const DOMAIN = "ui-screenshots.example";

/** The path that serves the stylesheets of the ref given with `--compare`. */
const COMPARE_BUNDLE_PATH = "/public/css/compare.min.css";

/** States are set up at this size, so that every button is visible. */
const SETUP_SIZE = SIZES[0];

/** How many browser pages take the screenshots of the isolated states at once. */
const NUM_WORKERS = 4;

/**
 * How long a step waits for an element, such as a button to click. Playwright's own limit is 30
 * seconds, so a step that waits for the wrong thing would hold up the run for that long.
 */
const STEP_TIMEOUT_MILLISECONDS = 10_000;

/**
 * The most time that starting the server, seeding it, or signing in its accounts takes. A phase
 * that takes longer is stuck, and the run stops with its name.
 */
const SETUP_TIMEOUT_MILLISECONDS = 60_000;

/** The most time that one state takes, at every width. */
const STATE_TIMEOUT_MILLISECONDS = 2 * 60_000;

/** The attribute of an element whose animation may start while the page loads. */
const ANIMATES_ON_LOAD_ATTRIBUTE = "data-animates-on-load";

/** Bundles the stylesheets of a Git ref, with the bundler of that ref. */
async function buildRefBundle(ref: string, directory: string): Promise<string> {
  const source = path.join(directory, "compare-source");
  await mkdir(source);
  // Refs before the switch to ES modules name the bundler "buildCss.mts".
  const { stdout: bundler } = await run(
    "git",
    [
      "ls-tree",
      "--name-only",
      ref,
      "--",
      "packages/scripts/src/buildCss.ts",
      "packages/scripts/src/buildCss.mts",
    ],
    { cwd: ROOT },
  );
  const bundlerPath = bundler.trim();
  // The bundler reads the stylesheets, and searches these directories for icon names. The bundler
  // can import other scripts from its directory. It hashes the images and fonts that the
  // stylesheets name.
  const paths = [
    "public/css",
    "public/img",
    "public/webfonts",
    path.dirname(bundlerPath),
    "packages/client/src",
    "packages/client-core/src",
    "packages/client-game/src",
    "packages/client-lobby/src",
    "public/standalone",
    "server/src",
    "server/templates",
  ];
  // An older ref lacks some of the directories, such as the client's packages before the split.
  const { stdout: pathsAtRef } = await run(
    "git",
    ["ls-tree", "--name-only", ref, "--", ...paths],
    { cwd: ROOT },
  );
  const archive = path.join(directory, "compare.tar");
  await run(
    "git",
    [
      "archive",
      "--output",
      archive,
      ref,
      "--",
      ...pathsAtRef.split("\n").filter((line) => line !== ""),
    ],
    { cwd: ROOT },
  );
  await run("tar", ["-xf", archive, "-C", source]);
  await symlink(
    path.join(ROOT, "node_modules"),
    path.join(source, "node_modules"),
  );
  // "bun install" copies the stylesheets and the font of Font Awesome into "public", where Git
  // ignores them. A ref from before then has its own copies.
  for (const file of ["public/css/lib", "public/webfonts/fa-solid-900.woff2"]) {
    const copy = path.join(source, file);
    if (existsSync(copy)) {
      continue;
    }
    await mkdir(path.dirname(copy), { recursive: true });
    await symlink(path.join(ROOT, file), copy);
  }
  // The server serves the bundle's font, which the bundler writes next to it.
  const bundlePath = path.join(directory, COMPARE_BUNDLE_PATH.slice(1));
  await run(process.execPath, [path.join(source, bundlerPath), bundlePath]);
  return await Bun.file(bundlePath).text();
}

/** Serves the client and the static files of the current checkout, as a deployment does. */
async function linkPublicFiles(directory: string) {
  const links: Array<readonly [string, string]> = [
    ["public/css/critical.min.css", "public/css/critical.min.css"],
    ["public/sounds", "public/sounds"],
    ["public/standalone", "public/standalone"],
    ["public/webfonts", "public/webfonts"],
  ];
  for (const name of await readdir(path.join(ROOT, "public/img"))) {
    if (name !== "favicon.ico") {
      links.push([`public/img/${name}`, `public/img/${name}`]);
    }
  }
  for (const name of await readdir(path.join(ROOT, "public/js/bundles"))) {
    if (name !== "version.txt") {
      links.push([`public/js/bundles/${name}`, `public/js/bundles/${name}`]);
    }
  }
  await Promise.all(
    links.map(async ([from, to]) => {
      await symlink(path.join(ROOT, from), path.join(directory, to));
    }),
  );
}

interface Results {
  /** The lines of the comparison report. */
  readonly comparison: string[];
  /**
   * The errors and warnings of the pages, and the screens whose layout breaks a rule. They fail the
   * run.
   */
  readonly errors: string[];
}

/**
 * Takes the screenshots of states, one at a time, in a browser context. Each state has a new page,
 * so that what a state does to its page cannot change the next state. For example, a state can
 * route the page's connections away from the server, and Playwright cannot remove such a route.
 */
async function capture(
  context: BrowserContext,
  address: string,
  states: readonly State[],
  cast: Cast,
  options: Options,
  compareBundle: string | undefined,
  results: Results,
) {
  if (compareBundle !== undefined) {
    await context.route(`**${COMPARE_BUNDLE_PATH}`, async (route) => {
      await route.fulfill({
        contentType: "text/css",
        body: compareBundle,
      });
    });
  }

  for (const state of states) {
    const page = await context.newPage();
    page.setDefaultTimeout(STEP_TIMEOUT_MILLISECONDS);
    await page.addInitScript(recordLoadAnimations);
    page.on("pageerror", (error) => {
      results.errors.push(`${state.name}: ${error.message}`);
    });
    // Such as a script or image that the content security policy blocked, or a React warning.
    page.on("console", (message) => {
      const type = message.type();
      if (
        (type === "error" || type === "warning")
        && message.text() !== state.expectedConsoleError
        && !message.text().includes(GPU_STALL_WARNING)
      ) {
        results.errors.push(`${state.name}: ${type}: ${message.text()}`);
      }
    });
    try {
      await bounded(
        captureState(
          page,
          address,
          state,
          cast,
          options,
          compareBundle,
          results,
        ),
        `State ${state.name}`,
        STATE_TIMEOUT_MILLISECONDS,
      );
    } catch (error) {
      // The page as the state left it, to see why it failed.
      await page.screenshot({
        path: path.join(OUTPUT_DIRECTORY, `${state.name}-failed.png`),
      });
      throw error;
    }
    console.info(`Captured: ${state.name}`);
    await page.close();
  }
}

/** How far apart, in CSS pixels, the tops of the New UI's columns can be and still line up. */
const COLUMN_TOP_TOLERANCE = 1;

/**
 * The warning of Chrome's software GPU when a page reads the pixels of a WebGL canvas, such as when
 * a 3D card is copied into a moving clone. It is about speed, not an error of the page.
 */
const GPU_STALL_WARNING = "GPU stall due to ReadPixels";

/** How far, in CSS pixels, an element can stick out of its box, for rounding. */
const OVERFLOW_TOLERANCE = 1;

/** Takes the screenshots of a state. */
async function captureState(
  page: Page,
  address: string,
  state: State,
  cast: Cast,
  options: Options,
  compareBundle: string | undefined,
  results: Results,
) {
  const bundleHref = `/public/css/${BUNDLE_FILENAME}`;
  const sizes = SIZES.filter(
    (size) =>
      options.widths.length === 0 || options.widths.includes(size.width),
  );
  {
    await page.setViewportSize(SETUP_SIZE);
    if (state.setup !== undefined) {
      await page.goto("about:blank");
      await state.setup(cast);
      cast.disconnectAccount();
    }
    const response = await page.goto(`${address}${state.path}`);
    if (response === null || !response.ok()) {
      throw new Error(
        `Failed to load "${state.path}" (HTTP ${String(response?.status())}).`,
      );
    }
    // The critical CSS is a copy of some of the bundle's rules, so leave it out. Otherwise, it
    // would hide the rules that only it applies.
    await page.evaluate(useStylesheet, bundleHref);
    await settle(page);
    for (const element of await page.evaluate(
      getLoadAnimations,
      ANIMATES_ON_LOAD_ATTRIBUTE,
    )) {
      results.errors.push(
        `${state.name}: An animation started while the page loaded, though nothing happened. Play it only when its change happens while the screen shows (see "useAppeared"), or give its element the "${ANIMATES_ON_LOAD_ATTRIBUTE}" attribute: ${element}`,
      );
    }
    await state.prepare?.(page, cast);
    const openedWindow = await state.openWindow?.(page);
    // Keep the pointer off of the page, so that no element shows its hover style.
    await page.mouse.move(0, SETUP_SIZE.height - 1);
    await settle(page);

    for (const size of sizes) {
      // The pointer leaves the element that it rests on first. Otherwise, at the new size, another
      // element can move under it and open its own tooltip.
      const viewport = page.viewportSize();
      if (viewport !== null) {
        await page.mouse.move(0, viewport.height - 1);
      }
      await page.setViewportSize(size);
      if (state.hover !== undefined) {
        // Move the pointer onto the element again, so that a tooltip opens at its new position.
        await page.mouse.move(0, size.height - 1);
        await (typeof state.hover === "string"
          ? page.hover(state.hover)
          : state.hover(page, cast));
      }
      if (options.dark) {
        await page.evaluate(showDarkTheme);
      }
      await settle(page);
      const file = path.join(
        OUTPUT_DIRECTORY,
        `${state.name}-${size.width}${options.dark ? "-dark" : ""}${options.webkit ? "-webkit" : ""}`,
      );
      // Animations that never end, such as a pulse, show their first frame.
      await page.screenshot({
        path: `${file}.png`,
        animations: "disabled",
      });
      const tops = await page.evaluate(getColumnTops);
      if (
        tops !== undefined
        && Math.max(tops.hands, tops.stacks, tops.discardPile)
          - Math.min(tops.hands, tops.stacks, tops.discardPile)
          > COLUMN_TOP_TOLERANCE
      ) {
        results.errors.push(
          `${state.name} ${size.width}: The tops of the hands (${tops.hands.toFixed(1)}px), the play stacks (${tops.stacks.toFixed(1)}px), and the discard pile (${tops.discardPile.toFixed(1)}px) do not line up.`,
        );
      }
      if (await page.evaluate(hasTwoRowBar)) {
        results.errors.push(
          `${state.name} ${size.width}: The bar along the bottom of the screen has two rows.`,
        );
      }
      for (const overflow of await page.evaluate(
        getOverflows,
        OVERFLOW_TOLERANCE,
      )) {
        results.errors.push(`${state.name} ${size.width}: ${overflow}`);
      }
      for (const overflow of await page.evaluate(getPressOverflows)) {
        results.errors.push(`${state.name} ${size.width}: ${overflow}`);
      }
      if (openedWindow !== undefined) {
        await settle(openedWindow);
        await openedWindow.screenshot({
          path: `${file}.window.png`,
          animations: "disabled",
        });
      }

      if (compareBundle === undefined) {
        continue;
      }

      // A difference counts only if it shows twice, because a page can still change on its own (for
      // example, when the server sends an update).
      let differences: readonly string[] | undefined;
      for (let i = 0; i < 2 && differences?.length !== 0; i++) {
        await page.evaluate(compareStyles, false);
        await page.evaluate(useStylesheet, COMPARE_BUNDLE_PATH);
        await settle(page);
        const found = await page.evaluate(compareStyles, true);
        if (found.length > 0) {
          await page.screenshot({
            path: `${file}.compare.png`,
            animations: "disabled",
          });
        }
        differences =
          differences === undefined
            ? found
            : differences.filter((line) => found.includes(line));
        await page.evaluate(useStylesheet, bundleHref);
        await settle(page);
      }
      if (differences === undefined || differences.length === 0) {
        await rm(`${file}.compare.png`, { force: true });
      } else {
        results.comparison.push(
          `## ${state.name} ${size.width}`,
          ...differences,
          "",
        );
      }
    }
    await openedWindow?.close();
    await state.cleanup?.(page);
    if (state.isolated === true) {
      await page.goto("about:blank");
      await cast.closeState();
    }
  }
}

async function writeReports(options: Options, results: Results) {
  if (options.compare !== undefined) {
    const report = path.join(OUTPUT_DIRECTORY, "compare.txt");
    await writeFile(report, results.comparison.join("\n"));
    const count = results.comparison.filter((line) =>
      line.startsWith("## "),
    ).length;
    console.info(
      count === 0
        ? `No computed style differs from "${options.compare}".`
        : `Computed styles differ in ${count} ${count === 1 ? "screenshot" : "screenshots"}: ${report}`,
    );
  }

  if (results.errors.length === 0) {
    return;
  }
  console.error(`Errors in the pages:\n${results.errors.join("\n")}`);
  process.exitCode = 1;
}

/**
 * Writes a page that shows the checkout and the reason for the run at the top, then every
 * screenshot of the run, with its file name above it.
 */
async function writeIndex(reason: string) {
  const entries = await readdir(OUTPUT_DIRECTORY);
  const files = entries.filter((file) => file.endsWith(".png")).toSorted();
  const figures = files.map(
    (file) =>
      `<figure><figcaption>${file}</figcaption><img src="${file}"></figure>`,
  );
  await writeFile(
    path.join(OUTPUT_DIRECTORY, "index.html"),
    `<!doctype html>
<meta charset="utf-8">
<title>UI screenshots</title>
<style>
  body { margin: 16px; background: #222; color: #eee; font-family: sans-serif; }
  .checkout { margin: 0 0 8px; color: #aaa; font-size: 14px; }
  .reason { margin: 0 0 32px; padding: 16px; border: 2px solid #fc0; font-size: 20px; white-space: pre-wrap; }
  figure { margin: 0 0 32px; }
  figcaption { margin-bottom: 8px; font-weight: bold; }
  img { display: block; max-width: 100%; }
</style>
<p class="checkout">${escapeHtml(ROOT)}</p>
<p class="reason">${escapeHtml(reason)}</p>
${figures.join("\n")}
`,
  );
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Gives each variant of Bob's games its ID in `BOBS_GAME_VARIANT_IDS`. A seed names the ID of its
 * variant, so the ID decides the cards of Bob's games. Otherwise, the server gives a new variant
 * the lowest free ID, which changes with the number of curated variants and with the state that
 * first makes a table of the variant. The server reads these rows when it starts.
 */
async function addBobsGameVariants(
  sql: ReturnType<Awaited<ReturnType<typeof evaluationDatabase>>["connect"]>,
) {
  for (const [recipe, id] of BOBS_GAME_VARIANT_IDS) {
    await sql`INSERT INTO variants (id, recipe) VALUES (${id}, ${recipe})`;
  }
}

/**
 * Changes the seeded database for the states. The server shows the tutorial to an account that is a
 * few seconds old, and the browser's accounts are not new. A player whom no other score state shows
 * gets best scores, so that the "Best scores" tab has max scores and a lower score. Each score gets
 * a game, which the tab links to and the player's history shows. The account gets wins toward an
 * achievement.
 */
async function prepareDatabase(
  sql: ReturnType<Awaited<ReturnType<typeof evaluationDatabase>>["connect"]>,
) {
  await sql`UPDATE users SET datetime_created = datetime_created - interval '1 day'`;
  await sql`
    WITH best (name, three, four, five) AS (VALUES
      ('No Variant', 25, 25, 23),
      ('Rainbow', 25, 21, NULL),
      ('Black (6 Suits)', 30, 30, NULL)
    ), cells AS (
      SELECT users.id AS user_id, variants.id AS variant_id, n.num_players,
        CASE n.num_players WHEN 3 THEN best.three WHEN 4 THEN best.four ELSE best.five END AS score
      FROM users, variants, best, (VALUES (3), (4), (5)) AS n(num_players)
      WHERE users.username = ${BEST_SCORES_USERNAME} AND variants.name = best.name
    ), added AS (
      INSERT INTO games (name, num_players, variant_id, seed, score, num_turns, end_condition,
        datetime_started, datetime_finished)
      SELECT 'Best scores', num_players, variant_id,
        'p' || num_players || 'v' || variant_id || 'best-scores', score, 40, 1,
        now() - interval '2 days', now() - interval '2 days'
      FROM cells
      WHERE score IS NOT NULL
      RETURNING id, variant_id, num_players
    ), participants AS (
      INSERT INTO game_participants (game_id, user_id, seat)
      SELECT added.id, players.id, players.seat
      FROM added, (
        SELECT id, (row_number() OVER (ORDER BY username <> ${BEST_SCORES_USERNAME}, id) - 1)::smallint AS seat
        FROM users
        WHERE username NOT IN (${USERNAME}, ${BOB})
      ) AS players
      WHERE players.seat < added.num_players
    )
    INSERT INTO user_stats (user_id, variant_id, num_players, num_games, best_score, best_game_id)
    SELECT cells.user_id, cells.variant_id, cells.num_players, 1, cells.score, added.id
    FROM cells
    JOIN added USING (variant_id, num_players)
    ON CONFLICT (user_id, variant_id, num_players) DO UPDATE SET
      num_games = EXCLUDED.num_games,
      best_score = EXCLUDED.best_score,
      best_game_id = EXCLUDED.best_game_id
  `;
  // The account has a max score with some of the dark suits of "Lights Out", so that its profile
  // strikes them through.
  await sql`
    WITH added AS (
      INSERT INTO games (name, num_players, variant_id, seed, score, num_turns, end_condition,
        datetime_started, datetime_finished)
      SELECT 'Lights Out', 3, variants.id, 'p3v' || variants.id || 'lights-out', 30, 40, 1,
        now() - interval '2 days', now() - interval '2 days'
      FROM variants
      WHERE variants.recipe IN ('r-y-g-b-p-pi.dark', 'r-y-g-b-p-wh.dark', 'r-y-g-b-p-or.dark')
      RETURNING id
    )
    INSERT INTO game_participants (game_id, user_id, seat)
    SELECT added.id, players.id, players.seat
    FROM added, (
      SELECT id, (row_number() OVER (ORDER BY username <> ${USERNAME}, id) - 1)::smallint AS seat
      FROM users
    ) AS players
    WHERE players.seat < 3
  `;
  // The profile shows the account's H-Group level.
  await sql`
    UPDATE users SET settings = settings
      || jsonb_build_object('hGroupConventions', true, 'hGroupLevel', ${H_GROUP_LEVEL}::integer)
    WHERE username = ${USERNAME}
  `;
  // The server counts only the games that it saves, so the counts of the players take in the games
  // above here.
  await sql`
    UPDATE users SET
      num_normal_games = (
        SELECT count(*) FROM game_participants p JOIN games g ON g.id = p.game_id
        WHERE p.user_id = users.id AND g.end_condition = 1 AND NOT g.has_bot
      )
  `;
}

/**
 * Starts an HTTP proxy that sends every connection to the server, whatever host it names. WebKit
 * cannot map a domain to an address, as Chromium does with "--host-resolver-rules", so it reaches
 * `DOMAIN` through this proxy. The browser opens a WebSocket with a CONNECT request, and sends a
 * plain request in full, which the server reads as it is.
 */
async function startProxy(
  port: number,
): Promise<AsyncDisposable & { port: number }> {
  /** The open connections, which the proxy closes when it stops. Otherwise, it waits for them. */
  const sockets = new Set<Socket>();
  function track(socket: Socket) {
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
    });
  }
  const proxy = createServer((client) => {
    track(client);
    client.once("data", (head) => {
      const server = createConnection(port, "127.0.0.1");
      track(server);
      server.on("error", () => {
        client.destroy();
      });
      client.on("error", () => {
        server.destroy();
      });
      if (head.toString("latin1").startsWith("CONNECT ")) {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      } else {
        server.write(head);
      }
      client.pipe(server).pipe(client);
    });
  });
  await new Promise<void>((resolve) => {
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const address = proxy.address();
  if (address === null || typeof address === "string") {
    throw new TypeError("The proxy does not listen on a TCP port.");
  }
  return {
    port: address.port,
    [Symbol.asyncDispose]: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((resolve) => {
        proxy.close(resolve);
      });
    },
  };
}

/**
 * Launches the browser that takes the screenshots. WebKit reaches the server through the proxy at
 * `proxyPort` (see `startProxy`).
 */
async function launchBrowser(proxyPort: number | undefined): Promise<Browser> {
  await installBrowser(
    ...(proxyPort === undefined ? ["--only-shell", "chromium"] : ["webkit"]),
  );
  return proxyPort === undefined
    ? await chromium.launch({
        args: ["--mute-audio", `--host-resolver-rules=MAP ${DOMAIN} 127.0.0.1`],
      })
    : await webkit.launch({
        proxy: {
          server: `http://127.0.0.1:${proxyPort}`,
        },
      });
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  await rm(OUTPUT_DIRECTORY, {
    recursive: true,
    force: true,
  });
  await mkdir(OUTPUT_DIRECTORY, { recursive: true });
  await withServerRoot(
    "ui-screenshots",
    DOMAIN,
    async ({ directory, database, start }) => {
      let seeded: Seed | undefined;
      try {
        await buildBundle(directory);
        const compareBundle =
          options.compare === undefined
            ? undefined
            : await buildRefBundle(options.compare, directory);
        await linkPublicFiles(directory);
        {
          await using sql = database.connect();
          await addBobsGameVariants(sql);
        }
        const localAddress = await bounded(
          start().ready,
          "Starting the server",
          SETUP_TIMEOUT_MILLISECONDS,
        );
        const { port } = new URL(localAddress);
        const address = `http://${DOMAIN}:${port}`;

        const seedResult = await bounded(
          seed(localAddress),
          "Seeding",
          SETUP_TIMEOUT_MILLISECONDS,
        );
        seeded = seedResult;
        const allStates = getStates();
        const states = allStates.filter(
          (state) =>
            options.states.length === 0 || options.states.includes(state.name),
        );
        const unknown = options.states.filter((name) =>
          states.every((state) => state.name !== name),
        );
        if (unknown.length > 0) {
          throw new Error(
            `Unknown states: ${unknown.join(", ")}. The states are: ${allStates
              .map((state) => state.name)
              .join(", ")}`,
          );
        }
        // One cast for each page that takes the screenshots of the isolated states that are signed
        // in, and one for the page of those that are signed out.
        const allCasts = await bounded(
          Promise.all(
            Array.from(
              { length: NUM_WORKERS + 1 },
              async (_cast, index) =>
                await createCast(localAddress, index, seedResult),
            ),
          ),
          "Signing in the accounts",
          SETUP_TIMEOUT_MILLISECONDS,
        );
        const casts = allCasts.slice(0, NUM_WORKERS);
        const signedOutCast = allCasts.at(-1);
        assertDefined(signedOutCast, "There is no cast.");
        {
          // The connection closes even when a change fails, so that it does not keep the run alive.
          await using sql = database.connect();
          await bounded(
            prepareDatabase(sql),
            "Preparing the database",
            SETUP_TIMEOUT_MILLISECONDS,
          );
        }

        await using proxy = options.webkit
          ? await startProxy(Number(port))
          : undefined;
        await using browser = await launchBrowser(proxy?.port);
        /** A browser context that is signed in with a session cookie, or signed out. */
        async function newContext(cookie: string | undefined) {
          // Without the permission, the lobby shows a modal that asks for it.
          const context = await browser.newContext({
            colorScheme: "light",
            permissions: cookie === undefined ? [] : ["notifications"],
          });
          // WebKit has no flag like Chromium's `--mute-audio`. The client makes each sound with
          // `new Audio`, so make that start muted.
          await context.addInitScript(() => {
            Object.defineProperty(globalThis, "Audio", {
              value: class MutedAudio extends Audio {
                constructor(source?: string) {
                  super(source);
                  this.muted = true;
                }
              },
            });
          });
          if (cookie !== undefined) {
            const [name = "", value] = cookie.split("=", 2);
            assertDefined(value, "The session cookie has no value.");
            await context.addCookies([
              {
                name,
                value,
                domain: DOMAIN,
                path: "/",
              },
            ]);
          }
          return context;
        }
        const results: Results = {
          comparison: [],
          errors: [],
        };
        const [firstCast] = casts;
        assertDefined(firstCast, "There is no cast.");
        const shared = states.filter((state) => state.isolated !== true);
        const isolated = states.filter((state) => state.isolated === true);
        const signedIn = isolated.filter((state) => state.loggedIn);
        // The pages that are signed out do not show who is online, so they can run with the
        // lobby's.
        const signedOutContext = await newContext(undefined);
        const lobbyContext = await newContext(seedResult.cookie);
        await Promise.all([
          capture(
            signedOutContext,
            address,
            shared.filter((state) => !state.loggedIn),
            firstCast,
            options,
            compareBundle,
            results,
          ),
          capture(
            lobbyContext,
            address,
            shared.filter((state) => state.loggedIn),
            firstCast,
            options,
            compareBundle,
            results,
          ),
        ]);

        // The first cast uses the names of the accounts at the open table.
        await seedResult.closeOpenTable();
        await Promise.all([
          ...casts.map(async (cast, index) => {
            await capture(
              await newContext(cast.cookie),
              address,
              signedIn.filter((_state, i) => i % casts.length === index),
              cast,
              options,
              compareBundle,
              results,
            );
          }),
          capture(
            signedOutContext,
            address,
            isolated.filter((state) => !state.loggedIn),
            signedOutCast,
            options,
            compareBundle,
            results,
          ),
        ]);
        await writeReports(options, results);
        await writeIndex(options.reason);
        console.info(`Screenshots: ${OUTPUT_DIRECTORY}`);
      } finally {
        if (seeded !== undefined) {
          for (const peer of seeded.peers) {
            peer.socket.close();
          }
        }
      }
    },
  );
}

try {
  await main();
} catch (error) {
  console.error("Failed to take the screenshots:", error);
  // A phase that timed out can leave a connection or a timer open, which would keep the process
  // alive.
  process.exit(1);
}
