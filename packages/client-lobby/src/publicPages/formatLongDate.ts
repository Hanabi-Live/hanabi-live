/**
 * A date such as "March 5, 2026", in the user's language. It takes the date as the server sends it.
 */
export function formatLongDate(date: string): string {
  return new Date(date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
