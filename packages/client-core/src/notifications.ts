// The site has the ability to send (optional) notifications.

import { PROJECT_NAME } from "@hanabi-live/data";
import * as modals from "./modals.ts";

/** Asks for the permission to send notifications, and warns when the browser refuses it. */
export function requestPermission(): void {
  // From: https://stackoverflow.com/questions/38422340/check-if-browser-notification-is-available
  if (
    !("Notification" in globalThis)
    || Notification.permission === "granted"
  ) {
    return;
  }

  const notificationAdvice =
    "You may have previously denied notifications for this page. Please explicitly enable permission. For example, on Google Chrome, click the lock in the top-left corner.";
  Notification.requestPermission()
    .then((permission) => {
      // If they have previously denied the permission pop-up dialog, then nothing will appear when
      // "Notification.requestPermission()" is invoked.
      if (permission !== "granted") {
        modals.showWarning(
          `The website does not have permission to send desktop notifications. ${notificationAdvice}`,
        );
      }
    })
    .catch(() => {
      modals.showWarning(
        `Something went wrong when checking for desktop notification permission. ${notificationAdvice}`,
      );
    });
}

export function send(msg: string, tag: string | undefined): void {
  // From: https://stackoverflow.com/questions/38422340/check-if-browser-notification-is-available
  if (
    !("Notification" in globalThis)
    || Notification.permission !== "granted"
  ) {
    return;
  }

  let notification: Notification;
  try {
    notification = new Notification(`${PROJECT_NAME}: ${msg}`, {
      icon: "/public/img/favicon-32x32.png",
      tag,
    });
  } catch (error) {
    // Some Android browsers disallow constructing a notification despite granted permission.
    if (error instanceof TypeError) {
      return;
    }
    throw error;
  }

  notification.addEventListener("click", () => {
    window.focus();
  });
}
