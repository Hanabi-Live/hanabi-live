// The states of "uiScreenshots.ts": the screens and main elements that it takes screenshots of.

/* eslint-disable no-await-in-loop -- A browser page visits its states one at a time. */

import { IDLE_WARNING_MS, MAX_CHAT_LENGTH } from "@hanabi-live/data";
import type { CardOrder, PlayerIndex } from "@hanabi-live/game";
import { DEFAULT_VARIANT_RECIPE } from "@hanabi-live/game";
import { SECOND_IN_MILLISECONDS } from "complete-common";
import type { Page, WebSocketRoute } from "playwright";
import { BUNDLE_FILENAME } from "./browserSupport.ts";
import type { Cast } from "./uiScreenshotsCast.ts";
import {
  ANIMAL_CLUE_VARIANT_RECIPE,
  BEST_SCORES_USERNAME,
  BOB,
  DUAL_COLOR_VARIANT_RECIPE,
  HOLE_VARIANT_RECIPE,
  INVERTED_VARIANT_RECIPE,
  LOCKED_TABLE_NAME,
  LONG_VARIANT_RECIPE,
  SEED,
  USERNAME,
} from "./uiScreenshotsCast.ts";
import {
  chooseClueForNextPlayer,
  clickCanvasElement,
  clickNav,
  clickPanelButton,
  closeConnection,
  dispatchUncaughtError,
  DRAG_STEPS,
  endBobsGame,
  getPlayedCardCenter,
  hoverCanvasElement,
  hoverForTooltip,
  hoverIfVisible,
  joinTable,
  leaveReplay,
  leaveTable,
  openGameWithRoutedSocket,
  openMenu,
  openReplay,
  ownCard,
  playCard,
  pointAtNextPlayersClueButton,
  pressSpectateTwice,
  scrollTableToBottom,
  settle,
  showClassic,
  signInNewAccount,
  signOutOfNewAccount,
  tap,
  toggleHGroupConventions,
  TOOLTIP_SELECTOR,
  turnFields,
  useClassicScreen,
  useStylesheet,
  writeNote,
} from "./uiScreenshotsPage.ts";

/** The cards in the discards, and the first card of the next player's hand. */
const DISCARD_CARD_SELECTOR = '#game-new-ui [data-card-place^="discard-"]';

const NEXT_HAND_FIRST_CARD_SELECTOR =
  '#game-new-ui [data-card-place="hand-1-0"]';

/** Bob's arrow, but not a copy of an earlier arrow that is still fading out. */
const ARROW_SELECTOR = "#game-new-ui [data-highlight-arrow]:not([inert])";

/** Notes whose keywords draw a mark or a border on a card, by the place of the card. */
const KEYWORD_NOTES = [
  ["hand-1-1", "f"],
  ["hand-1-2", "cm"],
  ["hand-1-3", "ptd"],
  // Two keywords, so that the card shows both of their marks.
  ["hand-2-0", "[fix][!]"],
  ["hand-2-1", "spook"],
  ["hand-2-2", "!"],
  ["hand-2-3", "blank"],
] as const;

/** The note that the account writes on the next player's first card. */
const NEXT_HAND_NOTE = "r1 maybe :D";

/** How many times a state clicks an element that can miss while the page redraws it. */
const MAX_CLICK_ATTEMPTS = 3;

/** A username that no account has, for the warning of "warning-modal". */
const MISSING_USERNAME = "NoSuchPlayer";

/** The warning that the server sends for `MISSING_USERNAME`. */
const MISSING_USERNAME_WARNING = `User "${MISSING_USERNAME}" does not exist.`;

/** The error that the server sends when it stops for maintenance. */
const MAINTENANCE_ERROR =
  "The server is going down for maintenance. Your game progress has been saved.\nReload the page after the server restarts.";

export interface State {
  readonly name: string;
  readonly path: string;
  readonly loggedIn: boolean;
  /**
   * Whether the state shows only what its own accounts do, so that it can run at the same time as
   * other isolated states. The other states run first, one at a time, with the seeded accounts.
   */
  readonly isolated?: boolean;
  /**
   * Runs before the page loads, such as to set up a game that the page then shows. The page is
   * blank, so that the browser's account is not connected.
   */
  readonly setup?: (cast: Cast) => Promise<void>;
  /** Runs at the setup size, after the page loads. */
  readonly prepare?: (page: Page, cast: Cast) => Promise<void>;
  /**
   * Runs after `prepare`, and opens a window, such as the New UI's chat window. Each screenshot of
   * the page has one of the window beside it, which ends in ".window".
   */
  readonly openWindow?: (page: Page) => Promise<Page>;
  /** Runs after the screenshots, so that the next state starts from the lobby. */
  readonly cleanup?: (page: Page) => Promise<void>;
  /**
   * The element that the pointer rests on during the screenshots, such as one with a tooltip: a
   * selector, or a function that moves the pointer.
   */
  readonly hover?: string | ((page: Page, cast: Cast) => Promise<void>);
  /** The text of an error that the page logs on purpose, such as an error from the server. */
  readonly expectedConsoleError?: string;
}

/** A text of the given length in characters, such as a chat message. */
function longText(length: number) {
  return "The quick brown fox. ".repeat(length).slice(0, length);
}

export function getStates(): readonly State[] {
  return [
    {
      name: "login",
      path: "/",
      loggedIn: false,
    },
    {
      name: "profile",
      path: `/profile/${USERNAME}`,
      loggedIn: false,
    },
    {
      name: "best-scores",
      path: `/best-scores/${BEST_SCORES_USERNAME}`,
      loggedIn: false,
      // The scores link to their games.
      prepare: async (page) => {
        await page.locator('a[href^="/replay/"]').first().waitFor();
      },
    },
    {
      name: "history",
      path: `/history/${BEST_SCORES_USERNAME}`,
      loggedIn: false,
      // Filter by a player count, so that the filters show a selected choice, and type a variant
      // name that other names contain, so that the box suggests them and "Exact match" shows.
      prepare: async (page) => {
        await page
          .getByRole("button", {
            name: "3",
            exact: true,
          })
          .click();
        await page.getByRole("button", { name: "Clear filters" }).waitFor();
        await page.getByRole("combobox", { name: "Variant" }).fill("Rainbow");
        await page.getByRole("listbox").waitFor();
        await page.getByRole("checkbox", { name: "Exact match" }).waitFor({
          state: "attached",
        });
      },
    },
    // Open a dropdown, which the page draws.
    {
      name: "dropdown",
      path: `/history/${USERNAME}`,
      loggedIn: false,
      prepare: async (page) => {
        await page.getByRole("combobox", { name: "Sort" }).click();
        await page.getByRole("option", { name: "Lowest score" }).waitFor();
      },
    },
    {
      name: "seed",
      path: `/seed/${SEED}`,
      loggedIn: false,
    },
    {
      name: "tags",
      path: `/tags/${USERNAME}`,
      loggedIn: false,
    },
    {
      name: "password-reset",
      path: "/password-reset",
      loggedIn: false,
    },
    {
      name: "pips-reference",
      path: "/public/standalone/pips-reference.html",
      loggedIn: false,
      prepare: async (page) => {
        await page.locator(".pip-count").waitFor();
      },
    },
    {
      name: "login-alert",
      path: "/",
      loggedIn: false,
      prepare: async (page) => {
        await page.click("#login-button");
        await page.locator("#login-alert").waitFor();
        await settle(page);
      },
    },
    // A new account sees the tutorial. These states sign in after the check that skips it.
    {
      name: "tutorial",
      path: "/",
      loggedIn: false,
      // The new account shows in the lobby's list of the accounts that are online.
      isolated: true,
      prepare: async (page) => {
        await signInNewAccount(page, "TutorialFirst");
      },
      cleanup: signOutOfNewAccount,
    },
    {
      name: "lobby",
      path: "/",
      loggedIn: true,
    },
    // The buttons that switch between the halves of the lobby only show on small screens, so they
    // are clicked without the pointer.
    {
      name: "lobby-panel-online",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickPanelButton(page, "online");
      },
    },
    {
      name: "lobby-panel-chat",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickPanelButton(page, "chat");
      },
    },
    {
      name: "user-menu",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await page.locator("#lobby-users-table-tbody a").first().click();
      },
    },
    {
      name: "emoji-picker",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await page.click("#lobby-chat-input + button");
        // The emotes load once the picker shows them.
        await page.waitForFunction(() =>
          [
            ...document.querySelectorAll<HTMLImageElement>("#emoji-modal img"),
          ].every((image) => image.complete),
        );
      },
    },
    // A table with a password asks for it before the account joins.
    {
      name: "password-modal",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.openLockedTable();
      },
      prepare: async (page) => {
        const row = page.locator('#lobby [id^="join-"]', {
          hasText: LOCKED_TABLE_NAME,
        });
        const modal = page.locator("#password-modal");
        // The tables of the other states can redraw the list while the page clicks the row, which
        // then misses it.
        for (let attempt = 1; ; attempt++) {
          await row.click();
          try {
            await modal.waitFor({ timeout: SECOND_IN_MILLISECONDS });
            break;
          } catch (error) {
            if (attempt === MAX_CLICK_ATTEMPTS) {
              throw error;
            }
          }
        }
        await settle(page);
      },
    },
    // A request that the server rejects shows a warning, such as a friend who does not exist.
    {
      name: "warning-modal",
      path: "/",
      loggedIn: true,
      expectedConsoleError: MISSING_USERNAME_WARNING,
      prepare: async (page) => {
        await page.fill("#lobby-chat-input", `/friend ${MISSING_USERNAME}`);
        await page.press("#lobby-chat-input", "Enter");
        await page.locator("#warning-modal").waitFor();
        await settle(page);
      },
    },
    // The banner while the connection to the server is down. New connections never reach the
    // server, so the page keeps trying.
    {
      name: "lobby-reconnecting",
      path: "/",
      loggedIn: true,
      isolated: true,
      prepare: async (page) => {
        await page.routeWebSocket(/\/ws/u, () => {
          // The route does not connect to the server, so the page waits.
        });
        await page.evaluate(closeConnection);
        await page.locator("[data-reconnecting-banner]").waitFor();
        await settle(page);
      },
    },
    // An error that the page did not catch shows its stack trace.
    {
      name: "error-modal",
      path: "/",
      loggedIn: true,
      isolated: true,
      prepare: async (page) => {
        await page.evaluate(dispatchUncaughtError);
        await page.locator("#error-modal").waitFor();
        await settle(page);
      },
    },
    {
      name: "chat-length-over-limit",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await page.fill("#lobby-chat-input", longText(MAX_CHAT_LENGTH + 20));
      },
      hover: async (page) => {
        await hoverIfVisible(page, "#lobby-chat-input ~ span");
      },
    },
    {
      name: "create-game",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "create-game");
      },
    },
    {
      // A clock and two errors.
      name: "create-game-errors",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "create-game");
        await page.click('label[for="createTableTimed"]');
        await page.fill("#createTableTimeBaseMinutes", "0");
        await page.fill("#create-game-seed", "a b!");
        await settle(page);
      },
      // The form remembers its options, which the other states need to be the defaults.
      cleanup: async (page) => {
        await page.fill("#createTableTimeBaseMinutes", "2");
        await page.click('label[for="createTableTimed"]');
        await settle(page);
      },
    },
    {
      // The open variant dropdown, with the basic variants and those of the account's last games.
      name: "create-game-variant-dropdown",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.saveGames([LONG_VARIANT_RECIPE, "r-y-g-b-wh", "r-y-g-b-pi"]);
      },
      prepare: async (page) => {
        await clickNav(page, "create-game");
        await page.click("#create-game-variant-dropdown1");
        await page.locator("#create-game-variant-dropdown1:open").waitFor();
        await settle(page);
      },
    },
    {
      // The menu of curated variants, which opens from the variant dropdown.
      name: "create-game-curated-variants",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "create-game");
        await page.selectOption(
          "#create-game-variant-dropdown1",
          "Other curated variants",
        );
        await page
          .getByRole("navigation", { name: "Other curated variants" })
          .waitFor();
        await settle(page);
      },
    },
    {
      // The variant builder, with two special suits and two special ranks that it combines into one
      // variant.
      name: "create-game-variant-builder",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "create-game");
        await page.click('button[aria-label="Build a variant"]');
        const builder = page.locator("#create-game-variant-builder");
        // Fewer than the most suits, so that the deck shows its empty slots.
        await builder
          .getByRole("button", {
            name: "4 suits",
            exact: true,
          })
          .click();
        await builder
          .getByRole("button", {
            name: "Rainbow",
            exact: true,
          })
          .click();
        await builder
          .getByRole("button", {
            name: "Black",
            exact: true,
          })
          .click();
        // Tomato makes Red ambiguous too, so the table gets another variant. It is in the picker of
        // colored suits.
        for (const name of ["Add a colored suit", "Tomato"]) {
          await builder
            .getByRole("button", {
              name,
              exact: true,
            })
            .click();
        }
        // Pink goes on the ones and Brown on the fives, each from the picker of its rank, which
        // closes again.
        for (const name of [
          "More rules for the ones",
          "Pink Ones",
          "More rules for the ones",
          "More rules for the fives",
          "Brown Fives",
          "More rules for the fives",
        ]) {
          await builder
            .getByRole("button", {
              name,
              exact: true,
            })
            .click();
        }
        // The dropdown shows the variant that the builder chose, and the builder shows the variant
        // that a table with it gets, which the server creates when a table uses it.
        await page
          .locator("#create-game-variant-dropdown1")
          .locator("option", {
            hasText:
              "Pink-Ones & Brown-Fives & Tomato & Black & Rainbow (4 Suits)",
          })
          .waitFor({ state: "attached" });
        await builder.getByText("Plays as:").waitFor();
        // The menu of a deck card, which makes its suit dark, reversed, or inverted. The deck comes
        // before the suit buttons of the same name.
        await builder
          .getByRole("button", {
            name: "Rainbow",
            exact: true,
          })
          .first()
          .click();
        // The menu is in the site's tooltip, outside of the builder.
        await page.getByRole("dialog").waitFor();
        await settle(page);
      },
      // The form remembers its variant, which the other states need to be the default.
      cleanup: async (page) => {
        await page.selectOption("#create-game-variant-dropdown1", "No Variant");
        await settle(page);
      },
    },
    {
      name: "watch-replay",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "replay");
      },
    },
    {
      name: "resources",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "resources");
      },
    },
    {
      name: "settings",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "settings");
      },
    },
    // The open list of H-Group levels, which is a grid.
    {
      name: "settings-h-group-level",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "settings");
        await toggleHGroupConventions(page, true);
        await page.locator("#hGroupLevel").selectOption("12");
      },
      hover: async (page) => {
        const select = page.locator("#hGroupLevel");
        // The list stays open at another size, so it is not scrolled into view by a click.
        await select.evaluate((element) => {
          element.scrollIntoView({ block: "center" });
        });
        if (!(await select.evaluate((element) => element.matches(":open")))) {
          await select.click();
        }
        await select.locator("option").first().waitFor();
      },
      cleanup: async (page) => {
        const select = page.locator("#hGroupLevel");
        // With "--compare", the list is already closed: Chrome closes it when the stylesheets
        // change. Then the Escape key would close the settings instead.
        if (await select.evaluate((element) => element.matches(":open"))) {
          await page.keyboard.press("Escape");
        }
        await select.selectOption("");
        await toggleHGroupConventions(page, false);
      },
    },
    {
      name: "lobby-history",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await clickNav(page, "history");
      },
    },
    {
      name: "lobby-other-scores",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        // The lobby opens the other scores of a seed when its address changes to their hash.
        await page.evaluate((otherScoresSeed) => {
          globalThis.history.replaceState(undefined, "", "/lobby");
          globalThis.location.hash = `#history-other-scores-${otherScoresSeed}`;
        }, SEED);
        await settle(page);
      },
    },
    {
      name: "replay",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: useClassicScreen,
      prepare: async (page, cast) => {
        await openReplay(page, cast.replayId);
      },
      cleanup: leaveReplay,
    },
    // The tooltip of the deck in the classic game screen, which lists the game's options.
    {
      name: "replay-tooltip",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: useClassicScreen,
      prepare: async (page, cast) => {
        await openReplay(page, cast.replayId);
      },
      hover: async (page) => {
        await hoverCanvasElement(page, ["deck"]);
        await page.locator(".game-tooltips-ul").waitFor();
      },
      cleanup: leaveReplay,
    },
    // The modal that changes a card into another during a hypothetical.
    {
      name: "morph-modal",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: useClassicScreen,
      prepare: async (page, cast) => {
        await openReplay(page, cast.replayId);
        await hoverCanvasElement(page, ["enterHypoButton"]);
        await page.mouse.down();
        await page.mouse.up();
        await settle(page);
        // An Alt + right-click on a card morphs it.
        await hoverCanvasElement(page, ["playerHands", 0, "children", 0]);
        await page.keyboard.down("Alt");
        await page.mouse.down({ button: "right" });
        await page.mouse.up({ button: "right" });
        await page.keyboard.up("Alt");
        await page.locator("#morph-modal").waitFor();
      },
      cleanup: async (page) => {
        await page.click("#morph-modal-button-cancel");
        await settle(page);
        await leaveReplay(page);
      },
    },
    // A hypothetical in the replay, with "Edit cards" checked and the other checkboxes not.
    {
      name: "hypothetical",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: useClassicScreen,
      prepare: async (page, cast) => {
        await openReplay(page, cast.replayId);
        await clickCanvasElement(page, ["enterHypoButton"]);
        await clickCanvasElement(page, ["editCardsCheckbox"]);
      },
      cleanup: leaveReplay,
    },
    // The account joins the open table, and leaves it again at the end, so that the lobby stays the
    // same for the other states.
    {
      name: "pregame",
      path: "/",
      loggedIn: true,
      prepare: joinTable,
      cleanup: leaveTable,
    },
    {
      name: "pregame-chat",
      path: "/",
      loggedIn: true,
      // The button only shows on narrow or short screens, but the click sets the same classes at
      // every size.
      prepare: async (page) => {
        await joinTable(page);
        await page
          .locator("#lobby-toggle-show-game-chat")
          .dispatchEvent("click");
        await settle(page);
      },
      cleanup: leaveTable,
    },
    // The variants that "/findvariant" offers, which the account can suggest to the leader.
    {
      name: "pregame-find-variant",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        await joinTable(page);
        await page
          .locator("#lobby-toggle-show-game-chat")
          .dispatchEvent("click");
        const input = page.locator("#lobby-chat-pregame-input");
        await input.fill("/fv");
        await input.press("Enter");
        await page
          .getByRole("navigation", { name: "Find a variant" })
          .waitFor();
        await settle(page);
      },
      cleanup: async (page) => {
        await page.keyboard.press("Escape");
        await leaveTable(page);
      },
    },
    // The account watches the pregame that it sat at. On the way, it goes back to the lobby with
    // the browser's back button and returns, and it presses "Spectate" twice before the server
    // answers. A page error on one of these steps fails the run.
    {
      name: "pregame-spectator",
      path: "/",
      loggedIn: true,
      prepare: async (page) => {
        const pregame = page.locator("#lobby-pregame");
        await joinTable(page);
        await page.goBack();
        await pregame.waitFor({ state: "hidden" });
        await joinTable(page);
        await page.evaluate(pressSpectateTwice);
        await page.locator("#nav-buttons-pregame-join").waitFor();
        await settle(page);
      },
      cleanup: leaveTable,
    },
    // Bob's game: Bob and the account play at a table that four accounts watch. If Bob goes first,
    // he clues the account's newest card.
    {
      name: "new-ui-game",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(2);
      },
    },
    // Bob's game with five players, so that the game screen shows a crowded table. The account
    // shows the clocks, which an untimed game hides by default. The last clue touches a card that
    // an earlier clue touched, and a card that no clue touched.
    {
      name: "new-ui-five-players",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          showClocks: true,
        });
        await game.clueAgain();
      },
    },
    // Bob's game with five players, with the warning that the game ends soon because no one took a
    // turn. The server warns only near the end of a long wait, so the state sends the warning
    // itself, through the connection of the page.
    {
      name: "new-ui-idle-warning",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page) => {
        const sockets: WebSocketRoute[] = [];
        await page.routeWebSocket("**/ws?*", (socket) => {
          socket.connectToServer();
          sockets.push(socket);
        });
        // The route only sees connections that open after it.
        await page.reload();
        await page.evaluate(useStylesheet, `/public/css/${BUNDLE_FILENAME}`);
        await page.waitForURL(/\/game\/\d+/u);
        await page.locator("#game-new-ui [data-hand]").first().waitFor();
        const tableId = Number(
          /\/game\/(?<tableId>\d+)/u.exec(page.url())?.groups?.["tableId"],
        );
        sockets.at(-1)?.send(
          JSON.stringify({
            event: "idleWarning",
            data: {
              idleRemainingMs: IDLE_WARNING_MS - 34 * SECOND_IN_MILLISECONDS,
              tableId,
            },
          }),
        );
        await page.locator("#idle-modal").waitFor();
        await settle(page);
      },
    },
    // Bob's game with five players, where the account plays a card on its turn that its note says
    // is not playable, which asks it to confirm.
    {
      name: "new-ui-confirm-play",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardUntilAccountsTurn();
        // No 5 can be played at the start.
        await game.noteHand("r5");
      },
      prepare: async (page) => {
        await playCard(
          page,
          page
            .locator(
              '#game-new-ui button[aria-label*="to the play stacks or the discard pile"]',
            )
            .first(),
        );
        await page.locator("#confirm-modal").waitFor();
        await settle(page);
      },
    },
    // Bob's game with five players, where the account opens the prompt that changes the efficiency.
    {
      name: "new-ui-efficiency-prompt",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page) => {
        await page
          .locator('#game-new-ui button[aria-label^="Future efficiency"]')
          .first()
          .click();
        await page.locator("#number-prompt").waitFor();
        await settle(page);
      },
    },
    // Bob's game with five players, after the server closed the connection for maintenance. The
    // state sends the server's error itself, through the connection of the page.
    {
      name: "new-ui-error-modal",
      path: "/",
      loggedIn: true,
      isolated: true,
      expectedConsoleError: MAINTENANCE_ERROR,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page) => {
        // After the error, the server stays down, and the page waits instead of reloading.
        const socket = await openGameWithRoutedSocket(page);
        socket.send(
          JSON.stringify({
            event: "error",
            data: {
              message: MAINTENANCE_ERROR,
              code: "maintenance",
            },
          }),
        );
        await page.locator("#error-modal").waitFor();
        await settle(page);
      },
    },
    // Bob's game with five players, after the connection to the server dropped while the device is
    // online.
    {
      name: "new-ui-reconnecting",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page) => {
        const socket = await openGameWithRoutedSocket(page);
        await socket.close();
        await page.locator("[data-reconnecting-panel] .fa-plug").waitFor();
        await settle(page);
      },
    },
    // Bob's game with five players in colorblind mode, so that the corner of each card shows the
    // suit's letter before the rank. The players discard first, so that each row of the discard
    // pile shows its suit's letter before its cards. The last clue touches cards that no other clue
    // touched.
    {
      name: "new-ui-colorblind",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          colorblindMode: true,
        });
        await game.discardTurns(15);
        await game.clueAgain();
      },
    },
    // A timed game with five players, which the account paused on its turn.
    {
      name: "new-ui-paused",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, { timed: true });
        await game.discardUntilAccountsTurn();
        await game.pause();
      },
    },
    // Bob's game with five players, with the chat in its own window. The account sends a message
    // from the window.
    {
      name: "new-ui-chat-window",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      openWindow: async (page) => {
        const [chatWindow] = await Promise.all([
          page.waitForEvent("popup"),
          page
            .getByRole("button", { name: "Open chat in a new window" })
            .click(),
        ]);
        const input = chatWindow.locator("#game-chat-input");
        await input.fill("Hello from the chat window");
        await input.press("Enter");
        await chatWindow
          .locator("#game-chat-text")
          .getByText("Hello from the chat window")
          .waitFor();
        return chatWindow;
      },
    },
    // Bob's game with five players in a variant with suits of two colors, so that each play stack
    // has a label beside it with its letter in notes, and the empty stacks show the triangles of
    // their colors. The tooltip of the first label names its suit.
    {
      name: "new-ui-suit-labels",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5, {
          variantRecipe: DUAL_COLOR_VARIANT_RECIPE,
        });
      },
      hover: async (page) => {
        await hoverForTooltip(page, page.locator("[data-suit-label]").first());
      },
    },
    // Bob's game with five players in a "Throw It in a Hole" variant, after the account plays a
    // card into the hole, which does not show. The strike boxes show question marks, since the
    // players cannot see their strikes. The account notes a rank on the first stack base, so that
    // the stack shows that card.
    {
      name: "new-ui-hole",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          variantRecipe: HOLE_VARIANT_RECIPE,
        });
        await game.discardUntilAccountsTurn();
      },
      prepare: async (page) => {
        await playCard(
          page,
          page
            .locator(
              '#game-new-ui button[aria-label*="to the play stacks or the discard pile"]',
            )
            .first(),
        );
        await page.locator("#game-new-ui [data-card-place=hole]").waitFor();
        await settle(page);
        await writeNote(
          page,
          page.locator("#game-new-ui [data-stack-base]").first(),
          "3",
        );
      },
    },
    // Bob's game with five players in a variant with inverted suits. The cards of the inverted
    // suits show the Uno reverse sign of the orange suit, beside the arrow of a reversed suit.
    {
      name: "new-ui-inverted-suits",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5, { variantRecipe: INVERTED_VARIANT_RECIPE });
      },
    },
    // In a five-player game where the players played cards until the deck ran out, the page is
    // scrolled to the discard pile. In the phone layout, the strip at the top shows the play
    // stacks.
    {
      name: "new-ui-stack-strip",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.emptyDeck();
      },
      hover: scrollTableToBottom,
    },
    // After every player has discarded cards in a "Cow and Pig" game, so that the clue log and the
    // clue tokens show the animal of each clue instead of its color or number.
    {
      name: "new-ui-animal-clues",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          variantRecipe: ANIMAL_CLUE_VARIANT_RECIPE,
        });
        await game.discardTurns(15, { mixClueTypes: true });
      },
    },
    // It is the account's turn and the team has no clues, so that the clue buttons show crossed
    // out.
    {
      name: "new-ui-no-clues",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.spendClues();
      },
    },
    // It is the account's turn and the team has every clue token, so that the discard pile shows
    // that no one can discard. The variant has no inverted suit, since in a variant with one, a
    // discard at max clues is allowed.
    {
      name: "new-ui-max-clues",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          variantRecipe: DUAL_COLOR_VARIANT_RECIPE,
        });
        await game.returnToMaxClues();
      },
    },
    // The deck is empty, so that it shows the turns left in the final round. One player has
    // discarded since then, so that their hand is short, with its cards on the side of the chop.
    {
      name: "new-ui-empty-deck",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.emptyDeck();
        await game.discardTurns(1);
      },
    },
    // After every player has discarded cards, a click on the third player's name lists their
    // actions: clues and discards. The account shows the clocks, so each action shows its time.
    {
      name: "new-ui-player-log",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          showClocks: true,
        });
        await game.discardTurns(15);
      },
      prepare: async (page) => {
        await page.locator("[data-name-chip]").nth(2).click();
        await page.getByRole("dialog").waitFor();
        await settle(page);
      },
    },
    // The action log tab of a five-player game after some turns of clues and discards. When the
    // status panel shares a box with the logs, the box's "Actions" tab opens it.
    {
      name: "new-ui-action-log",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardTurns(15);
      },
      // The tabs are opened at each size, since the logs move when the window changes its size.
      hover: async (page) => {
        // Only one of the two tabs is on the screen.
        await page
          .getByRole("tab", { name: /^(?:Action Log|Actions)$/u })
          .click();
        await settle(page);
      },
    },
    // On the account's turn in a five-player game, every other hand shows its clue button. The
    // mouse is over the next player's button, which raises it.
    {
      name: "new-ui-clue-buttons",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardUntilAccountsTurn();
      },
      hover: pointAtNextPlayersClueButton,
    },
    // On the account's turn in a five-player game, it opens the clue menu on the next player's hand
    // and chooses a clue. The clues that would touch no cards are left out.
    {
      name: "new-ui-clue-menu",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardUntilAccountsTurn();
      },
      prepare: chooseClueForNextPlayer,
    },
    // The account taps its last card on its turn in a five-player game, which opens the card's note
    // popup. In the phone layout, the popup is at the edge of the window.
    {
      name: "new-ui-note-popup",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardUntilAccountsTurn();
      },
      prepare: async (page) => {
        await writeNote(page, ownCard(page, 3), "chop?");
      },
      hover: async (page) => {
        const card = ownCard(page, 3).getByRole("button").first();
        if ((await card.getAttribute("aria-expanded")) !== "false") {
          return;
        }

        await tap(card);
        await page.getByRole("menu").waitFor();
      },
    },
    // After the account plays a card that it does not know.
    {
      name: "new-ui-play",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(2);
        await game.play("account", true);
      },
    },
    // The account drags a card, so that the play stacks and the discard pile show that it can drop
    // the card on them.
    {
      name: "new-ui-drag",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardUntilAccountsTurn();
      },
      hover: async (page) => {
        const from = await ownCard(page, 0).boundingBox();
        if (from === null) {
          throw new Error("The account's card is not on the screen.");
        }
        await page.mouse.move(
          from.x + from.width / 2,
          from.y + from.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(
          from.x + from.width / 2,
          from.y + from.height * 2,
          { steps: DRAG_STEPS },
        );
        await settle(page);
      },
    },
    // After the account plays a card, Bob plays one, and the account misplays one.
    {
      name: "new-ui-misplay",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(2);
        await game.playAndMisplay();
      },
    },
    // After a player discards a card, the account steps back over it in the in-game replay, where
    // the drawn card goes back to the deck. The bar says whose turn it is in the game.
    {
      name: "new-ui-replay",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardTurns(1);
      },
      prepare: async (page) => {
        await page.getByRole("button", { name: "Replay" }).click();
        await page.getByRole("button", { name: "Previous turn" }).click();
        await settle(page);
      },
    },
    // In the in-game replay of a five-player game, the account starts a hypothetical of its own and
    // plays a card in it. Then it clicks a card in the discard pile, which shows the turn of that
    // discard on the hypothetical's timeline. The hypothetical keeps its move.
    {
      name: "new-ui-own-hypothetical",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardTurns(15);
      },
      prepare: async (page) => {
        await page.getByRole("button", { name: "Replay" }).click();
        await page.getByRole("button", { name: "Enter hypothetical" }).click();
        const undo = page.getByRole("button", { name: "Undo the last move" });
        await playCard(
          page,
          page
            .locator(
              '#game-new-ui button[aria-label*="to the play stacks or the discard pile"]',
            )
            .first(),
        );
        await undo.and(page.locator(":enabled")).waitFor();
        // The next card in the row covers the rest of the card.
        await page
          .locator(DISCARD_CARD_SELECTOR)
          .first()
          .click({
            position: {
              x: 5,
              y: 5,
            },
          });
        await page.locator(ARROW_SELECTOR).waitFor();
        await settle(page);
      },
    },
    // After Bob clues the account twice, with the account's discard between the clues. The mouse
    // button is held down on the card that the first clue touched and the second missed, so the
    // clue log shows only those two clues.
    {
      name: "new-ui-clue-log-press",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(2);
        await game.clueTwice();
      },
      hover: async (page, cast) => {
        await page.mouse.up();
        await hoverIfVisible(
          page,
          `#game-new-ui [data-card-order="${cast.bobsGame().cluedCard()}"]`,
        );
        await page.mouse.down();
        await settle(page);
      },
    },
    // The players discard until an unclued orange card is on Bob's chop. Every player follows the
    // H-Group conventions, so the card shows the badge of an inverted card on chop.
    {
      name: "new-ui-inverted-chop",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, { hGroupLevels: true });
        await game.discardTurns(5);
      },
    },
    // The last player discarded a card that has one copy left, which may be on the chop of the
    // player whose turn it is. Every player follows the H-Group conventions, so the hand and the
    // discard pile warn of a Double Discard, and the pile's tooltip names the card.
    {
      name: "new-ui-double-discard",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, { hGroupLevels: true });
        await game.discardTurns(7);
      },
      hover: async (page) => {
        await hoverForTooltip(
          page,
          page.locator("#game-new-ui [data-discard-pile]"),
        );
      },
    },
    // The tooltip of the game's information. Every player chose an H-Group level, so it shows the
    // lowest.
    {
      name: "new-ui-game-info-tooltip",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5, { hGroupLevels: true });
      },
      hover: async (page) => {
        await hoverForTooltip(
          page,
          page.locator(
            '#game-new-ui [aria-label^="Show the game\'s information"]',
          ),
        );
      },
    },
    // The account types a note on the third card of the last player's hand, which is at the bottom
    // of the screen, on turn 10. The note already has sections for turns 2 and 5, so the box shows
    // a row for each turn, and the account types in the row of turn 10. Then it adds a row, types
    // its turn, 1, and presses Enter, which moves to the row's text. It types the text and clicks
    // the turn again, so that the turn shows as it does while the account types it. The pointer
    // then rests on the turn of the first row, which shows how a turn looks on a hover.
    {
      name: "new-ui-note-editor",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardTurns(8);
      },
      prepare: async (page) => {
        const card = page
          .locator("#game-new-ui [data-hand]")
          .last()
          .locator("[data-card-place]")
          .nth(2);
        for (const text of ["#2 5 save", "#5 chop moved"]) {
          await card.click({ button: "right" });
          await page.keyboard.type(text);
          await page.keyboard.press("Enter");
        }
        await card.click({ button: "right" });
        await page.keyboard.type(NEXT_HAND_NOTE);
        await page.getByRole("button", { name: "Add turn" }).click();
        await page.keyboard.type("1");
        await page.keyboard.press("Enter");
        await page.keyboard.type("5 save?");
        await turnFields(page).last().click();
      },
      hover: async (page) => {
        await turnFields(page).first().hover();
      },
    },
    // The account's notes: on the first card of its own hand, one that makes it show as its real
    // identity, which the clues always allow, so that its note shows a pencil. Other notes are on
    // its third card, which no clue touched, on its last card, which it marks as trash, on the next
    // player's first card, and on a discarded card. Notes on the other cards of the next two hands
    // show each mark and border that a keyword draws. The table has five players, and every player
    // has discarded cards, so that some cards are the last copies. The pointer is over the first
    // card.
    {
      name: "new-ui-note-tooltip",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardTurns(15);
      },
      prepare: async (page, cast) => {
        const first = ownCard(page, 0);
        const order = Number(await first.getAttribute("data-card-order"));
        await writeNote(
          page,
          first,
          await cast.bobsGame().identityNote(order as CardOrder),
        );
        await writeNote(page, ownCard(page, 2), "chop?");
        await writeNote(page, ownCard(page, 3), "kt");
        await writeNote(
          page,
          page.locator(NEXT_HAND_FIRST_CARD_SELECTOR),
          NEXT_HAND_NOTE,
        );
        for (const [place, text] of KEYWORD_NOTES) {
          await writeNote(
            page,
            page.locator(`#game-new-ui [data-card-place="${place}"]`),
            text,
          );
        }
        await writeNote(
          page,
          // The last card, since the rows of the discard pile overlap.
          page.locator(DISCARD_CARD_SELECTOR).last(),
          "discarded",
        );
      },
      hover: async (page) => {
        await hoverForTooltip(page, ownCard(page, 0));
      },
    },
    // The bubble of every card that a card can be, which opens over a card in the account's hand.
    // The table has five players, and every player has discarded cards, so that the account rules
    // out some of the cards. The variant's color clues touch every 1, so that the bubble can show
    // cards that the separate suits and ranks cannot show. The card's note rules out a red 1, a
    // green 1, and an orange 4, and the bubble says how many cards the note and the discarded cards
    // rule out. The card's pips show every mark: a suit that a clue touched, and suits and ranks
    // that the note or the seen cards rule out.
    {
      name: "new-ui-possible-cards",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.discardTurns(15, { mixClueTypes: true });
      },
      prepare: async (page) => {
        await writeNote(page, ownCard(page, 2), "!r1, !g1, !o4");
      },
      hover: async (page) => {
        // The third card, since the clues leave both its suit and its rank unknown. The bubble
        // opens only while Space is held.
        await ownCard(page, 2).hover();
        await page.keyboard.down("Space");
        // A copy of the bubble of the last width can still be fading out.
        await page.locator("[data-possible-cards]:not([inert] *)").waitFor();
      },
    },
    // The menu of the "End game" button.
    {
      name: "new-ui-end-game-menu",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(2);
      },
      hover: async (page) => {
        await openMenu(
          page.getByRole("button", {
            name: "End game",
            exact: true,
          }),
        );
      },
    },
    // The tooltip of a card on a play stack of the classic screen, in a shared replay: the notes of
    // the players on the card, and then the description of its suit.
    {
      name: "classic-stack-tooltip",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5, {
          variantRecipe: DUAL_COLOR_VARIANT_RECIPE,
        });
        await game.playWithNotes(["m", "m"]);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        await showClassic(page);
      },
      hover: async (page) => {
        await settle(page);
        const point = await page.evaluate(getPlayedCardCenter);
        await page.mouse.move(point.x, point.y);
        await page.locator(TOOLTIP_SELECTOR).waitFor();
      },
    },
    // Bob points the arrow at the name of the second player, on the classic screen.
    {
      name: "classic-name-arrow",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        await showClassic(page);
        cast.bobsGame().showArrow({
          type: "player",
          playerIndex: 1 as PlayerIndex,
        });
        await settle(page);
      },
    },
    // After the account switches to the classic screen.
    {
      name: "new-ui-classic",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(2);
      },
      prepare: showClassic,
    },
    // The classic screen's chat window, with a message with an emote and a link in it.
    {
      name: "classic-game-chat",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(2);
      },
      prepare: async (page) => {
        await showClassic(page);
        await page.keyboard.press("Alt+KeyC");
        await page.locator("#game-chat-input").waitFor();
        await page.fill(
          "#game-chat-input",
          "Hello Kappa, see https://example.com",
        );
        await page.press("#game-chat-input", "Enter");
        await page.locator("#game-chat-text", { hasText: "Hello" }).waitFor();
        await settle(page);
      },
    },
    // After Bob ends a five-player game. It is now a shared replay that Bob leads. The account goes
    // back a turn on its own, so that the timeline also marks the turn that Bob shows.
    {
      name: "new-ui-shared-replay",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        await page.getByRole("button", { name: "Previous turn" }).click();
        await page.getByRole("button", { name: /'s turn$/u }).waitFor();
      },
    },
    // After Bob ends a four-player game of No Variant, the replay controls have the button that
    // asks the engine about the turn on screen. The pointer rests on it, which shows its tooltip.
    {
      name: "new-ui-engine-button",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(4, { variantRecipe: DEFAULT_VARIANT_RECIPE });
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
      },
      hover: async (page) => {
        await hoverForTooltip(
          page,
          page.getByRole("button", { name: "Ask the engine" }),
        );
      },
    },
    // The players of a five-player game strike out. On the turn on which the game ended, the deck
    // shows how it ended. The pointer rests on it, which shows its tooltip.
    {
      name: "new-ui-game-over",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.strikeOut();
      },
      prepare: async (page) => {
        await page.locator("[data-result]").waitFor();
      },
      hover: async (page) => {
        await hoverForTooltip(page, page.locator("[data-result]"));
      },
    },
    // Bob, who leads a five-player shared replay, points an arrow at a card that a clue touched, so
    // that the arrow points up at it from below. The account follows him, so it sees the arrow.
    {
      name: "new-ui-arrow",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(5);
        await game.clueAgain();
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        // The tokens show only on the turn of the last clue.
        cast.bobsGame().showSegment(2);
        await page
          .locator("#game-new-ui [data-turn]", { hasText: /^3/u })
          .waitFor();
        await settle(page);
        const order = await page
          .locator("#game-new-ui [data-hand] [data-card-order]", {
            has: page.locator("[data-clue-marker]"),
          })
          .first()
          .getAttribute("data-card-order");
        cast.bobsGame().showArrow({
          type: "card",
          order: Number(order) as CardOrder,
        });
        await page.locator(ARROW_SELECTOR).waitFor();
        await settle(page);
      },
    },
    // The account watches a five-player game. Three players write notes with sections on Bob's
    // first card, and the tooltip of the card shows them in a table with a row for each turn. Bob
    // also writes a note on his newest card, so that its sticky note shows a dot until the account
    // reads it.
    {
      name: "new-ui-spectator-note-table",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startWatchedGame();
      },
      prepare: async (page, cast) => {
        await page.locator("#game-new-ui [data-hand]").first().waitFor();
        const game = cast.watchedGame();
        game.writeNote(0 as CardOrder, "#1 5 save?");
        game.writeNote(0 as CardOrder, "#1 5 | #4 b5", 1);
        game.writeNote(
          0 as CardOrder,
          `#3 chop moved | #4 b5 | #6 ${"a".repeat(80)}`,
          2,
        );
        game.writeNote(3 as CardOrder, "5 save?");
        await page
          .locator(
            '#game-new-ui [data-card-order="3"] svg[aria-label="Note"] [data-note-unread]',
          )
          .waitFor();
      },
      hover: async (page) => {
        await hoverForTooltip(
          page,
          page.locator('#game-new-ui [data-card-order="0"]'),
        );
      },
    },
    // The account watches a five-player game from the first player's seat, so that player's cards
    // are hidden. To change the seat, the page leaves the game and watches it again.
    {
      name: "new-ui-shadowing",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startWatchedGame();
      },
      prepare: async (page) => {
        const hand = page.locator("#game-new-ui [data-hand]").first();
        await hand.waitFor();
        await openMenu(page.getByRole("button", { name: "View as" }));
        await page.getByRole("menu").locator("button").first().click();
        await page.getByRole("button", { name: /^Viewing as /u }).waitFor();
        await hand.waitFor();
      },
    },
    // Bob, who leads a five-player shared replay, goes back to the first turn. The account follows
    // him, so a large "<<" flashes over the table. The flash is held at its peak.
    {
      name: "new-ui-leader-direction",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        cast.bobsGame().showSegment(0);
        const arrows = page.locator("#game-new-ui [data-leader-direction]");
        await arrows.waitFor();
        await arrows.evaluate((element) => {
          for (const animation of element.getAnimations()) {
            animation.cancel();
          }
          (element as SVGElement).style.setProperty("opacity", "1");
        });
      },
    },
    // Bob, who leads a five-player shared replay, starts a hypothetical that the account follows.
    // He gives two clues in it, and the account steps back to the first one.
    {
      name: "new-ui-spectator-hypothetical",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        // The game is over on its last turns, so the hypothetical starts on the first turn.
        cast.bobsGame().showSegment(0);
        cast.bobsGame().startHypothetical();
        await page.getByRole("button", { name: "First turn" }).waitFor();
        cast.bobsGame().giveHypotheticalClue(0, 1, 1);
        cast.bobsGame().giveHypotheticalClue(1, 2, 2);
        // The account goes to the start of the hypothetical, and then one move forward. The step
        // forward is enabled again only once the second clue has arrived.
        function enabled(name: string) {
          return page.locator(`button[aria-label="${name}"]:not([disabled])`);
        }
        await enabled("First turn").click();
        await enabled("Next turn").click();
        await enabled("Next turn").waitFor();
        await enabled("Previous turn").waitFor();
      },
    },
    // The menu that views a five-player shared replay from another seat, with the pointer on the
    // first seat.
    {
      name: "new-ui-view-as-menu",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
      },
      hover: async (page) => {
        await openMenu(page.getByRole("button", { name: /^Viewing as /u }));
        await page.getByRole("menu").locator("button").first().hover();
      },
    },
    // Bob passes the lead of the shared replay to the account, which opens the menu of "Play
    // again".
    {
      name: "new-ui-shared-replay-leader",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(2);
        await game.playAndMisplay();
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        const game = cast.bobsGame();
        game.passLeader();
        await page
          .getByRole("button", { name: `Leader: ${USERNAME}` })
          .waitFor();
        // Bob is not ready, so that the menu shows who is not ready.
        await game.setReady(false);
      },
      hover: async (page) => {
        await openMenu(page.getByRole("button", { name: "Play again" }));
        // A copy of the menu can still fade out where it was before the window's new size.
        await page
          .getByRole("menu")
          .getByText(/^Not ready: Bob/u)
          .waitFor();
      },
    },
    // Bob, who leads a five-player shared replay, loses his connection. He still leads it while the
    // server waits for him to come back. The pointer rests on the leader menu, which shows its
    // tooltip.
    {
      name: "new-ui-leader-away",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        cast.bobsGame().disconnectBob();
        await page.locator("[data-leader-away]").waitFor();
      },
      hover: async (page, cast) => {
        await hoverForTooltip(
          page,
          page.getByRole("button", {
            name: `Leader: ${cast.name(BOB)} (disconnected)`,
          }),
        );
      },
    },
    // The leader of the shared replay opens the menu that passes the lead to someone else, and
    // points at the first person in it.
    {
      name: "new-ui-leader-menu",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        const game = await cast.startBobsGame(2);
        await game.playAndMisplay();
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        cast.bobsGame().passLeader();
        await page
          .getByRole("button", { name: `Leader: ${USERNAME}` })
          .waitFor();
      },
      // The pointer is on the first person, to show that the names can be pressed.
      hover: async (page) => {
        await openMenu(
          page.getByRole("button", { name: `Leader: ${USERNAME}` }),
        );
        await page.getByRole("menuitem").first().hover();
      },
    },
    // A hypothetical that the account leads in a five-player game, from the first turn, after the
    // first two players play a card in it. The second player draws a card that the hypothetical
    // hides.
    {
      name: "new-ui-hypothetical",
      path: "/",
      loggedIn: true,
      isolated: true,
      setup: async (cast) => {
        await cast.startBobsGame(5);
      },
      prepare: async (page, cast) => {
        await endBobsGame(page, cast);
        cast.bobsGame().passLeader();
        // Only the leader can start a hypothetical, so wait until the lead reaches the account.
        await page
          .getByRole("button", { name: `Leader: ${USERNAME}` })
          .waitFor();
        await page.getByRole("button", { name: "First turn" }).click();
        await page
          .locator('#game-new-ui button[aria-label="First turn"]:disabled')
          .waitFor();
        await page.getByRole("button", { name: "Enter hypothetical" }).click();
        // Each of the first two players plays the first card in their hand.
        for (const nextTurn of [2, 3]) {
          await playCard(
            page,
            page
              .locator(
                '#game-new-ui button[aria-label*="to the play stacks or the discard pile"]',
              )
              .first(),
          );
          await page
            .locator("#game-new-ui [data-turn]", {
              hasText: new RegExp(`^${nextTurn}$`, "u"),
            })
            .waitFor();
        }
        await settle(page);
      },
    },
  ];
}
