// Durations, as the clocks and the tooltips write them.

import {
  HOUR_IN_MILLISECONDS,
  MINUTE_IN_MILLISECONDS,
  SECOND_IN_MILLISECONDS,
} from "complete-common";

const SECONDS_PER_MINUTE = MINUTE_IN_MILLISECONDS / SECOND_IN_MILLISECONDS;
export const SECONDS_PER_HOUR = HOUR_IN_MILLISECONDS / SECOND_IN_MILLISECONDS;

/** Formats a duration in milliseconds as `secondsToClockString` does. A negative one is 0. */
export function millisecondsToClockString(milliseconds: number): string {
  const time = Math.max(milliseconds, 0);
  return secondsToClockString(Math.ceil(time / SECOND_IN_MILLISECONDS));
}

/** Formats a duration as "m:ss", or as "h:mm:ss" when it is at least an hour long. */
export function secondsToClockString(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor(
    (totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE,
  );
  const seconds = padTwoDigits(totalSeconds % SECONDS_PER_MINUTE);

  return hours > 0
    ? `${hours}:${padTwoDigits(minutes)}:${seconds}`
    : `${minutes}:${seconds}`;
}

function padTwoDigits(value: number): string {
  return value.toString().padStart(2, "0");
}
