// The initial login page.

import { reloadOutdatedClient } from "@hanabi-live/client-core/outdatedClient.ts";
import { screenChanged } from "@hanabi-live/client-core/sessionSlice.ts";
import { store } from "@hanabi-live/client-core/store.ts";
import { Screen } from "@hanabi-live/client-core/types/Screen.ts";
import { getUrlFromPath } from "@hanabi-live/client-core/utils.ts";
import {
  VERSION,
  errorDetails,
  httpError,
  loginRequestSchema,
  noticeSchema,
  setTabAccountFromLogin,
  takeTabSignedOut,
} from "@hanabi-live/data";
import { assertDefined } from "complete-common";
import { flushSync } from "react-dom";
import type { z } from "zod";
import {
  loginAlertCleared,
  loginFailed,
  loginPageChanged,
  loginStageChanged,
  loginStarted,
  noAccountFound,
} from "./login/loginSlice.ts";
import { loginRequestBody } from "./loginRequestBody.ts";

/** Checks our saved session again, after the check failed. */
export function retryAutomaticLogin(): void {
  store.dispatch(loginAlertCleared());
  store.dispatch(loginStageChanged("loading"));
  signInAutomatically();
}

/** Sends a login request. `isNewAccount` confirms the creation of an account that has none. */
export function signIn(
  username: string,
  password: string,
  newPassword: string | undefined,
  isNewAccount: boolean,
): void {
  store.dispatch(loginStarted());

  // Send a login request to the server; if successful, we will get a cookie back.
  const url = getUrlFromPath("/login");
  const data = loginRequestSchema.parse({
    username,
    password,
    newPassword,
    version: VERSION,
    createAccount: isNewAccount,
  });

  console.log(`Sending a login request to: ${url}`);
  requestLogin(url, data)
    .then((login) => {
      if (login === undefined) {
        return;
      }
      if (login === "noAccount") {
        if (newPassword === undefined) {
          store.dispatch(noAccountFound(username));
        } else {
          formError("There is no account with that username.");
        }
        return;
      }
      if ("outdated" in login) {
        store.dispatch(
          loginFailed({
            message: "",
            latestVersion: login.outdated,
          }),
        );
        return;
      }
      if ("passwordReset" in login) {
        store.dispatch(
          loginFailed({
            message: login.passwordReset,
            passwordReset: true,
          }),
        );
        return;
      }
      // We successfully got a cookie; attempt to establish a WebSocket connection.
      setTabAccountFromLogin(login.body);
      connect();
    })
    .catch((error: unknown) => {
      formError(errorDetails(error, "Logging in"));
    });
}

/**
 * Resolves to undefined when the page is reloading to update an outdated client, to "noAccount"
 * when the username has no account and we did not ask to create one, to the server's message when
 * the account needs a password reset, and to the server's release when a reload did not update an
 * outdated client.
 */
async function requestLogin(
  url: string,
  data: z.output<typeof loginRequestSchema>,
): Promise<
  | "noAccount"
  | { body: unknown }
  | { passwordReset: string }
  | { outdated: string }
  | undefined
> {
  const response = await fetch(url, {
    method: "POST",
    body: loginRequestBody(data),
  });
  if (!response.ok) {
    const notice = await errorNotice(response);
    const code = notice?.code;
    if (code === "outdatedClient") {
      return reloadOutdatedClient()
        ? undefined
        : { outdated: notice!.latestVersion ?? "" };
    }
    if (code === "noAccount") {
      return code;
    }
    if (code === "passwordResetRequired") {
      return { passwordReset: notice!.message };
    }
    throw await httpError(response, "Logging in");
  }
  return { body: await response.json() };
}

/** The notice of an HTTP error response, if it has one. */
async function errorNotice(
  response: Response,
): Promise<z.output<typeof noticeSchema> | undefined> {
  try {
    const parsed = noticeSchema.safeParse(await response.clone().json());
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Opens the WebSocket connection to the server (see `automaticLogin`). */
let connectToServer: (() => void) | undefined;

function connect() {
  assertDefined(connectToServer, "The page cannot connect before it signs in.");
  connectToServer();
}

/**
 * Signs in when the page loads: as the test account that the URL names, or with the session cookie
 * that we may have. `connectWebSocket` opens the WebSocket connection, which the app sets up.
 */
export function automaticLogin(connectWebSocket: () => void): void {
  connectToServer = connectWebSocket;
  signInAutomatically();
}

function signInAutomatically() {
  // Automatically sign in to the WebSocket server if a query string of "?login" is present (which
  // is intended to be used with test accounts).
  const urlParams = new URLSearchParams(globalThis.location.search);
  const username = urlParams.get("login");
  if (username !== null && username !== "") {
    console.log(`Automatically logging in as "${username}".`);
    // For test accounts, we use the username as the password, and create the account if needed.
    signIn(username, username, undefined, true);
    return;
  }

  // Another tab can still be signed in, but this tab signed out, so it does not use that account.
  if (takeTabSignedOut()) {
    show();
    return;
  }

  // Connect with the session cookie that we may have. Without a valid session, the server answers
  // with a "signInRequired" error, and the sign-in form shows.
  connect();
}

// -------------------------
// Miscellaneous subroutines
// -------------------------

function show() {
  store.dispatch(loginStageChanged("signIn"));
}

/** Leaves the login screen for the tutorial or, for a user who has seen it, for the lobby. */
export function hide(firstTimeUser: boolean): void {
  if (!firstTimeUser && store.getState().session.screen === Screen.Login) {
    // During the tutorial, the server can already have sent us to a pre-game screen, so only leave
    // the login screen.
    store.dispatch(screenChanged(Screen.Lobby));
  }

  // "App.tsx" shows the page at once, so that the code that runs next finds the lobby.
  flushSync(() => {
    store.dispatch(loginPageChanged(firstTimeUser ? "tutorial" : "lobby"));
  });
}

/** Shows why the sign-in form cannot be sent, such as an empty field. */
export function formError(message: string): void {
  store.dispatch(loginFailed({ message }));
}
