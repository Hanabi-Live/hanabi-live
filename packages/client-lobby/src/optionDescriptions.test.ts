import { defaultOptions } from "@hanabi-live/game";
import { expect, test } from "vitest";
import { getOptionDescriptions } from "./optionDescriptions.ts";

/** The tooltip of the timer icon of a table with this base time. */
function getTimerTooltip(baseSeconds: number): string | undefined {
  const descriptions = getOptionDescriptions({
    name: "my table",
    maxPlayers: 5,
    options: {
      ...defaultOptions,
      timeControl: {
        baseSeconds,
        perTurnSeconds: 20,
      },
    },
  });
  return descriptions.find((description) => description.name === "timer")
    ?.tooltip;
}

test("the timer tooltip gives a base time of less than an hour in minutes", () => {
  expect(getTimerTooltip(60)).toContain("<strong>1:00 minute</strong>");
  expect(getTimerTooltip(120)).toContain("<strong>2:00 minutes</strong>");
});

test("the timer tooltip gives a base time of an hour or more in hours", () => {
  expect(getTimerTooltip(3600)).toContain("<strong>1:00:00 hour</strong>");
  expect(getTimerTooltip(5400)).toContain("<strong>1:30:00 hours</strong>");
});

test("the timer tooltip gives a base time of less than a minute in seconds", () => {
  expect(getTimerTooltip(30)).toContain("<strong>30 seconds</strong> plus");
  expect(getTimerTooltip(1)).toContain("<strong>1 second</strong> plus");
});
