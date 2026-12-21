// The statistics of a game, as the screens write them.

/** The number of decimal places shown for each efficiency figure. */
export const EFFICIENCY_DECIMAL_PLACES = 2;

/** Returns an efficiency with its decimal places, or "-" when there is none. */
export function formatEfficiency(efficiency: number | undefined): string {
  return efficiency === undefined
    ? "-"
    : efficiency.toFixed(EFFICIENCY_DECIMAL_PLACES);
}

/** Whether the pace still matters, so that the screens show its number. */
export function isPaceShown(
  pace: number | undefined,
  finalRoundEffectivelyStarted: boolean,
  allOrNothing: boolean,
): pace is number {
  return pace !== undefined && !finalRoundEffectivelyStarted && !allOrNothing;
}

/** Returns the pace as the classic screen shows it, or "-" when pace no longer matters. */
export function formatPace(
  pace: number | undefined,
  finalRoundEffectivelyStarted: boolean,
  allOrNothing: boolean,
): string {
  if (!isPaceShown(pace, finalRoundEffectivelyStarted, allOrNothing)) {
    return "-";
  }

  return pace > 0 ? `+${pace}` : pace.toString();
}
