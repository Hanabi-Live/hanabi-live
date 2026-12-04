// The options of "uiScreenshots.ts". "runTests.ts" also parses them, so that a wrong option fails
// before the slow build of the server and the client.

import { parseArgs } from "node:util";

/**
 * Sizes from the widest to the narrowest supported width, across the width breakpoints in
 * "public/css/tokens.css". Two of them are shorter than the height breakpoint, so that both sides
 * of it are seen.
 */
export const SIZES = [
  // The New UI shows the bar along the bottom only from 1600px (see "BAR_ONE_ROW_WIDTH").
  {
    width: 1920,
    height: 900,
  },
  {
    width: 1600,
    height: 900,
  },
  {
    width: 1200,
    height: 800,
  },
  {
    width: 800,
    height: 500,
  },
  {
    width: 600,
    height: 500,
  },
  // The smallest supported width (see "AGENTS.md"). Do not make it wider: a phone that is 360px
  // wide is more common than one that is 375px wide.
  {
    width: 360,
    height: 700,
  },
] as const;

export interface Options {
  /** What the user should look at in the screenshots. "index.html" shows it at the top. */
  readonly reason: string;
  readonly states: readonly string[];
  readonly widths: readonly number[];
  readonly dark: boolean;
  readonly webkit: boolean;
  readonly compare: string | undefined;
}

export function parseOptions(args: readonly string[]): Options {
  const { values } = parseArgs({
    args: [...args],
    options: {
      reason: {
        type: "string",
      },
      state: {
        type: "string",
        multiple: true,
      },
      width: {
        type: "string",
        multiple: true,
      },
      dark: {
        type: "boolean",
      },
      webkit: {
        type: "boolean",
      },
      compare: {
        type: "string",
      },
    },
  });
  const reason = values.reason?.trim() ?? "";
  if (reason === "") {
    throw new Error(
      'Give a reason for the screenshots with --reason "<text>". Say what the user should look at in them. The top of "index.html" shows it.',
    );
  }
  const widths = (values.width ?? []).map(Number);
  const allowedWidths = SIZES.map((size) => size.width);
  for (const width of widths) {
    if (!allowedWidths.includes(width as (typeof allowedWidths)[number])) {
      throw new Error(`The width must be one of: ${allowedWidths.join(", ")}`);
    }
  }
  return {
    reason,
    states: values.state ?? [],
    widths,
    dark: values.dark ?? false,
    webkit: values.webkit ?? false,
    compare: values.compare,
  };
}
