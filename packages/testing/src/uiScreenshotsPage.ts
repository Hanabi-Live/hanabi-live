// The steps that "uiScreenshots.ts" and its states take in a browser page.

/* eslint-disable no-await-in-loop -- A browser page visits its states one at a time. */

import type { Locator, Page, WebSocketRoute } from "playwright";
import { BUNDLE_HREF } from "./browserSupport.ts";
import type { Cast } from "./uiScreenshotsCast.ts";

/**
 * The longest time to wait for a page's animations to end, so that one that never ends cannot stop
 * the run.
 */
const MAX_ANIMATION_WAIT_MILLISECONDS = 10_000;

/** How often to check whether the fireworks, which a canvas draws, have ended. */
const FIREWORKS_CHECK_MILLISECONDS = 100;

/**
 * How long the lobby ignores clicks on a row of its table list after the row appears or moves
 * (`MOVED_ROW_CLICK_DELAY_MS` in "TablesList.tsx"), with time to spare.
 */
const ROW_CLICK_DELAY_MILLISECONDS = 700;

/**
 * How long a click on a row of the lobby's table list can take to open the table, and how many
 * times to click before giving up.
 */
const ROW_CLICK_WAIT_MILLISECONDS = 3000;

const MAX_ROW_CLICKS = 5;

/** The tooltip that the site shows, once it is open. */
export const TOOLTIP_SELECTOR = ".tooltip-bubble:popover-open";

/** The turn fields of the note box. */
export function turnFields(page: Page): Locator {
  return page.getByRole("textbox", {
    name: "Turn",
    exact: true,
  });
}

/**
 * A card of the account's own hand, counted from 0 on the left. The account's hand is the first on
 * the screen, whatever its seat.
 */
export function ownCard(page: Page, index: number): Locator {
  return hands(page).first().locator("[data-card-place]").nth(index);
}

/** The hands of the New UI's game screen, from the top. */
export function hands(page: Page): Locator {
  return page.locator("#game-new-ui [data-hand]");
}

/** The button that opens the clue menu on the hand of the next player. */
function nextPlayersClueButton(page: Page): Locator {
  return hands(page).nth(1).locator("[data-clue-button] button");
}

/**
 * Taps the middle of an element as a finger does. The browser has no touch screen, so it sends the
 * events of a tap that the page reads: a touch pointer goes down and up, and then clicks.
 */
export async function tap(locator: Locator): Promise<void> {
  await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const init = {
      bubbles: true,
      cancelable: true,
      pointerType: "touch",
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    };
    for (const type of ["pointerdown", "pointerup", "click"]) {
      element.dispatchEvent(new PointerEvent(type, init));
    }
  });
}

/** Moves the mouse over the next player's clue button in the New UI, which brightens it. */
export async function pointAtNextPlayersClueButton(page: Page): Promise<void> {
  await nextPlayersClueButton(page).hover();
}

/**
 * Scrolls the New UI's table to its bottom, which shows the discard pile in the phone layout. It
 * runs at each size, since the table scrolls only in the phone layout.
 */
export async function scrollTableToBottom(page: Page): Promise<void> {
  await page.evaluate(scrollToBottom);
  await settle(page);
}

/** Runs in the page. Scrolls each scrolling element of the New UI's table to its bottom. */
function scrollToBottom() {
  for (const element of document.querySelectorAll("#game-new-ui main *")) {
    const { overflowY } = getComputedStyle(element);
    if (overflowY !== "auto" && overflowY !== "scroll") {
      continue;
    }
    element.scrollTop = element.scrollHeight;
  }
}

/**
 * Opens the New UI's clue menu on the next player's hand, and chooses the first clue that the rules
 * allow, so that its cards show which ones it would touch.
 */
export async function chooseClueForNextPlayer(page: Page): Promise<void> {
  await nextPlayersClueButton(page).click();
  await page
    .getByRole("dialog", { name: /^Give .* a clue$/u })
    .locator("button[aria-pressed]:enabled:not([data-clue-preview])")
    .first()
    .click();
  await settle(page);
}

export async function writeNote(
  page: Page,
  card: Locator,
  text: string,
): Promise<void> {
  await card.click({ button: "right" });
  await page.getByRole("textbox", { name: "Note" }).fill(text);
  await page.keyboard.press("Enter");
}

/** How many times to press Escape to go from the deepest screen back to the lobby. */
const MAX_ESCAPES = 3;

/**
 * Turns the H-Group features on or off on the Settings page. Their checkbox is the label beside it.
 */
export async function toggleHGroupConventions(
  page: Page,
  on: boolean,
): Promise<void> {
  if ((await page.locator("#hGroupConventions").isChecked()) !== on) {
    await page.locator("#hGroupConventions + label").click();
  }
}

/**
 * Opens the menu of a button, unless it is open. The New UI's bar moves between the bottom of the
 * screen and the right column when the window changes its size, and that closes its menus.
 */
export async function openMenu(button: Locator): Promise<void> {
  if ((await button.getAttribute("aria-expanded")) !== "true") {
    await button.click();
  }
}

/**
 * Runs in the page. Waits until no animation runs that ends on its own, including the fireworks
 * that the New UI draws on a canvas over the page. Two frames first let a change of style start its
 * transitions.
 */
async function waitForAnimations({
  maxMilliseconds,
  fireworksCheckMilliseconds,
}: {
  readonly maxMilliseconds: number;
  readonly fireworksCheckMilliseconds: number;
}) {
  const deadline = performance.now() + maxMilliseconds;
  for (;;) {
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(resolve);
      });
    });
    const running = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === "running"
          && animation.effect?.getComputedTiming().endTime !== Infinity,
      );
    const fireworks = document.querySelector("body > canvas") !== null;
    const remaining = deadline - performance.now();
    if ((!fireworks && running.length === 0) || remaining <= 0) {
      return;
    }
    await Promise.race([
      fireworks
        ? new Promise((resolve) => {
            setTimeout(resolve, fireworksCheckMilliseconds);
          })
        : Promise.allSettled(
            running.map(async (animation) => await animation.finished),
          ),
      new Promise((resolve) => {
        setTimeout(resolve, remaining);
      }),
    ]);
  }
}

/**
 * Waits until the page is still: its animations have ended, and the classic game screen has drawn
 * itself again after a resize.
 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(waitForAnimations, {
    maxMilliseconds: MAX_ANIMATION_WAIT_MILLISECONDS,
    fireworksCheckMilliseconds: FIREWORKS_CHECK_MILLISECONDS,
  });
  if (!(await page.locator(".konvajs-content").isVisible())) {
    return;
  }

  await page.waitForFunction(isCanvasDrawn);
}

/** Rests the pointer on an element and waits for its tooltip. */
export async function hoverForTooltip(
  page: Page,
  element: Locator,
): Promise<void> {
  await element.hover();
  await page.locator(TOOLTIP_SELECTOR).waitFor();
}

/** Hovers over an element, unless the screen is too small to show it, such as a chat in a tab. */
export async function hoverIfVisible(
  page: Page,
  selector: string,
): Promise<void> {
  const element = page.locator(selector);
  if (await element.isVisible()) {
    await element.hover();
  }
}

/** Signs in to a test account that does not exist yet, which shows the tutorial. */
export async function signInNewAccount(
  page: Page,
  username: string,
): Promise<void> {
  await page.goto(`${new URL(page.url()).origin}/?login=${username}`);
  await page.locator("#tutorial-yes").waitFor();
  await settle(page);
}

/**
 * Forgets the account that "signInNewAccount" signed in to, so that later states are signed out.
 */
export async function signOutOfNewAccount(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.evaluate(() => {
    globalThis.localStorage.clear();
    globalThis.sessionStorage.clear();
  });
}

/** Clicks a button that switches between the halves of the lobby on small screens. */
export async function clickPanelButton(
  page: Page,
  panel: string,
): Promise<void> {
  await page.locator(`#lobby-toggle-show-${panel}`).dispatchEvent("click");
  await settle(page);
}

export async function clickNav(page: Page, id: string): Promise<void> {
  await page.click(`#nav-buttons-lobby-${id}`);
  await settle(page);
}

/**
 * Opens the replay of a seeded game from the lobby. The client ignores a "/replay/<id>" path for an
 * account that is a few seconds old.
 */
export async function openReplay(page: Page, replayId: number): Promise<void> {
  await clickNav(page, "replay");
  await page.fill("#replay-id", replayId.toString());
  await page.click("#replay-submit");
  await page.waitForSelector(".konvajs-content");
  await settle(page);
}

/**
 * Leaves a replay. The server keeps the account in it until it goes back to the lobby. In a
 * hypothetical, the first Escape only ends the hypothetical.
 */
export async function leaveReplay(page: Page): Promise<void> {
  const lobby = page.locator("#lobby");
  for (let i = 0; i < MAX_ESCAPES && !(await lobby.isVisible()); i++) {
    await page.keyboard.press("Escape");
    await settle(page);
  }
  await lobby.waitFor();
}

/**
 * Runs in the page. The center of an element of the classic game screen, which draws on a canvas,
 * in page coordinates. The path leads from "globals.elements" to the element, such as
 * `["playerHands", 0, "children", 0]` for the first card of the first hand.
 */
function getCanvasElementCenter(elementPath: ReadonlyArray<string | number>): {
  readonly x: number;
  readonly y: number;
} {
  interface CanvasElement {
    getClientRect: () => {
      x: number;
      y: number;
      width: number;
      height: number;
    };
  }
  let value: unknown = (
    globalThis as unknown as { globals: { elements: unknown } }
  ).globals.elements;
  for (const key of elementPath) {
    value = (value as Record<string | number, unknown> | undefined)?.[key];
  }
  if (value === undefined) {
    throw new Error(
      `The game screen has no element at: ${elementPath.join(".")}`,
    );
  }
  const rect = (value as CanvasElement).getClientRect();
  const canvas = document.querySelector(".konvajs-content");
  if (canvas === null) {
    throw new Error("The game screen is not drawn.");
  }
  const origin = canvas.getBoundingClientRect();
  return {
    x: origin.x + rect.x + rect.width / 2,
    y: origin.y + rect.y + rect.height / 2,
  };
}

/** Runs in the page. The center of the top card of the first play stack that has a played card. */
export function getPlayedCardCenter(): {
  readonly x: number;
  readonly y: number;
} {
  interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  interface Stack {
    children: Array<{
      card: { isStackBase: boolean };
      getClientRect: () => Rect;
    }>;
  }
  const { playStacks } = (
    globalThis as unknown as {
      globals: { elements: { playStacks: Map<unknown, Stack> } };
    }
  ).globals.elements;
  for (const stack of playStacks.values()) {
    const top = stack.children.at(-1);
    if (top !== undefined && !top.card.isStackBase) {
      const rect = top.getClientRect();
      const canvas = document.querySelector(".konvajs-content");
      if (canvas === null) {
        throw new Error("The game screen is not drawn.");
      }
      const origin = canvas.getBoundingClientRect();
      return {
        x: origin.x + rect.x + rect.width / 2,
        y: origin.y + rect.y + rect.height / 2,
      };
    }
  }
  throw new Error("No play stack has a played card.");
}

/**
 * Runs in the page. Whether the classic game screen has finished drawing itself for a new size, and
 * no Konva animation, such as the tween of a card, runs. The canvas draws the last frame of a tween
 * when it ends.
 */
function isCanvasDrawn(): boolean {
  const page = globalThis as unknown as {
    globals: { isResizing?: boolean };
    Konva: { Animation: { animations: ReadonlySet<unknown> } };
  };
  return (
    page.globals.isResizing !== true
    && page.Konva.Animation.animations.size === 0
  );
}

/**
 * Moves the pointer onto an element of the classic game screen. After the window resizes, the
 * screen draws new elements in place of the old ones, so this waits for them first.
 */
export async function hoverCanvasElement(
  page: Page,
  elementPath: ReadonlyArray<string | number>,
): Promise<void> {
  await settle(page);
  const { x, y } = await page.evaluate(getCanvasElementCenter, elementPath);
  await page.mouse.move(x, y);
}

/** Clicks an element of the classic game screen. */
export async function clickCanvasElement(
  page: Page,
  elementPath: ReadonlyArray<string | number>,
): Promise<void> {
  await hoverCanvasElement(page, elementPath);
  await page.mouse.down();
  await page.mouse.up();
  await settle(page);
}

/** How many moves a drag takes, so that the game screen sees the pointer travel. */
export const DRAG_STEPS = 10;

/**
 * The first card of the account's hand, which it can drag to the play stacks or the discard pile.
 */
export function draggableCard(page: Page): Locator {
  return page
    .locator(
      '#game-new-ui button[aria-label*="to the play stacks or the discard pile"]',
    )
    .first();
}

/** Drags a card from a hand onto the play stacks, as a player would. */
export async function playCard(page: Page, card: Locator): Promise<void> {
  const from = await card.boundingBox();
  const to = await page
    .locator("#game-new-ui [data-play-stacks]")
    .boundingBox();
  if (from === null || to === null) {
    throw new Error("The card or the play stacks are not on the screen.");
  }
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: DRAG_STEPS,
  });
  await page.mouse.up();
}

/** Makes the account see the classic screen, as a setup step. */
export async function useClassicScreen(cast: Cast): Promise<void> {
  await cast.setNewUi(false);
}

/** Switches the New UI to the classic screen with Alt + u. */
export async function showClassic(page: Page): Promise<void> {
  await page.locator("body").press("Alt+u");
  await page.waitForSelector(".konvajs-content");
  await settle(page);
}

/** Bob ends his game, which makes it a shared replay that he leads. */
export async function endBobsGame(page: Page, cast: Cast): Promise<void> {
  await page.locator('#game-new-ui [aria-label="Hands"]').waitFor();
  await cast.bobsGame().end();
  await page.getByRole("button", { name: "Ready" }).waitFor();
}

/**
 * Runs in the page. Presses the "Spectate" button of the pregame screen twice in a row, so that the
 * second press comes before the server answers the first.
 */
export function pressSpectateTwice(): void {
  const button = document.querySelector<HTMLElement>(
    "#nav-buttons-pregame-spectate",
  );
  button?.click();
  button?.click();
}

/** Leaves the table of the pregame screen. */
export async function leaveTable(page: Page): Promise<void> {
  await page.click("#nav-buttons-pregame-leave");
  await page.locator("#lobby-pregame").waitFor({ state: "hidden" });
  await settle(page);
}

/** Joins the first table, unless the account is already at one. */
export async function joinTable(page: Page): Promise<void> {
  const pregame = page.locator("#lobby-pregame");
  const row = page.locator("#lobby-games-table-tbody tr").first();
  await pregame.or(row).filter({ visible: true }).first().waitFor();
  if (!(await pregame.isVisible())) {
    await clickRow(page, row, pregame, "visible");
  }
}

/**
 * Clicks a row of the lobby's table list until the click opens its table: until an element shows or
 * hides. The lobby ignores a click on a row that has just appeared or moved, and the tables of
 * other states can move it at any time. The row animates, so it is never stable.
 */
export async function clickRow(
  page: Page,
  row: Locator,
  opened: Locator,
  state: "visible" | "hidden",
): Promise<void> {
  await row.waitFor();
  for (let attempt = 1; ; attempt++) {
    await page.waitForTimeout(ROW_CLICK_DELAY_MILLISECONDS);
    const visible = await opened.isVisible();
    if (visible === (state === "visible")) {
      return;
    }
    await row.click({ force: true });
    try {
      await opened.waitFor({
        state,
        timeout: ROW_CLICK_WAIT_MILLISECONDS,
      });
      return;
    } catch (error) {
      if (attempt === MAX_ROW_CLICKS) {
        throw error;
      }
    }
  }
}

/**
 * Opens the game again through a routed connection to the server, and returns it. After it closes,
 * a new connection never reaches the server, so the page keeps trying.
 */
export async function openGameWithRoutedSocket(
  page: Page,
): Promise<WebSocketRoute> {
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket("**/ws?*", (route) => {
    if (socket !== undefined) {
      return;
    }
    route.connectToServer();
    socket = route;
  });
  await page.reload();
  await page.evaluate(useStylesheet, BUNDLE_HREF);
  await page.waitForURL(/\/game\/\d+/u);
  await hands(page).first().waitFor();
  if (socket === undefined) {
    throw new Error("The game opened without a routed connection.");
  }
  return socket;
}

/** Runs in the page. Closes its connection to the server. */
export function closeConnection(): void {
  const page = globalThis as unknown as {
    globals2: { conn?: { ws: WebSocket } };
  };
  page.globals2.conn?.ws.close();
}

/**
 * Runs in the page. Sends an error event, as an error that the page did not catch does. Its stack
 * trace is not in the website's scripts, so the page does not report it.
 */
export function dispatchUncaughtError(): void {
  const error = new TypeError("Cannot read properties of undefined");
  globalThis.dispatchEvent(
    new ErrorEvent("error", {
      error,
      message: error.message,
    }),
  );
}

/**
 * Runs in the page. Loads a bundle in place of the page's stylesheets, or restores them. The new
 * bundle loads before the old stylesheets go, so that the page always has styles. Without them, an
 * open select changes its `appearance`, and Chrome closes it.
 */
export async function useStylesheet(href: string | undefined): Promise<void> {
  const old = [
    ...document.querySelectorAll<HTMLLinkElement>(
      'link[href*="/public/css/"], #ui-screenshots-stylesheet',
    ),
  ];
  if (href !== undefined) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    const loaded = new Promise((resolve, reject) => {
      link.addEventListener("load", resolve);
      link.addEventListener("error", reject);
    });
    link.href = href;
    document.head.append(link);
    await loaded;
    link.id = "ui-screenshots-stylesheet";
  }
  for (const link of old) {
    link.remove();
  }
  await document.fonts.ready;
}
