import { userIdSchema, userRefSchema } from "../generated/protocol.ts";
import type { UserId } from "../types/UserId.ts";

// Each tab remembers the account it signed in to, so that reloading or reconnecting does not switch
// it to the account most recently signed in to in another tab. New tabs use that latest account.

const STORAGE_KEY = "hanabi-account";
const SIGNED_OUT_KEY = "hanabi-signed-out";

/**
 * Runs a use of the sessionStorage API, which may be unavailable. Without it, gives the fallback.
 */
function withSessionStorage<T>(use: (storage: Storage) => T, fallback: T): T {
  try {
    return use(sessionStorage);
  } catch {
    // Without sessionStorage, the tab uses the latest account like before.
    return fallback;
  }
}

function getTabAccount(): UserId | undefined {
  return withSessionStorage((storage) => {
    const result = userIdSchema.safeParse(Number(storage.getItem(STORAGE_KEY)));
    return result.success ? result.data : undefined;
  }, undefined);
}

export function setTabAccount(userId: UserId): void {
  withSessionStorage((storage) => {
    storage.setItem(STORAGE_KEY, String(userId));
  }, undefined);
}

/**
 * Remembers that this tab signed out, so that the page it loads next shows the sign-in screen. It
 * does not fall back to an account that is still signed in from another tab.
 */
export function markTabSignedOut(): void {
  withSessionStorage((storage) => {
    storage.removeItem(STORAGE_KEY);
    storage.setItem(SIGNED_OUT_KEY, "true");
  }, undefined);
}

/**
 * Whether this tab has just signed out. It forgets the sign-out, so that a reload signs in again.
 */
export function takeTabSignedOut(): boolean {
  return withSessionStorage((storage) => {
    const signedOut = storage.getItem(SIGNED_OUT_KEY) !== null;
    storage.removeItem(SIGNED_OUT_KEY);
    return signedOut;
  }, false);
}

/** Remembers the account from a successful "/login" response body. */
export function setTabAccountFromLogin(body: unknown): void {
  const result = userRefSchema.safeParse(body);
  if (result.success) {
    setTabAccount(result.data.userId);
  }
}

/** Adds this tab's account to a path that the server authenticates. */
export function withTabAccount(path: string): string {
  const account = getTabAccount();
  if (account === undefined) {
    return path;
  }
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}account=${account}`;
}
