/** The suit count that most curated variants have, which their short names leave out. */
const USUAL_SUITS_SUFFIX = " (5 Suits)";

/**
 * The name that a list of curated variants shows: without "(5 Suits)", unless another variant of
 * its group has the same name with another suit count, such as Dual-Color (6 Suits).
 */
export function getCuratedLabel(
  name: string,
  groupNames: readonly string[],
): string {
  if (!name.endsWith(USUAL_SUITS_SUFFIX)) {
    return name;
  }
  const short = name.slice(0, -USUAL_SUITS_SUFFIX.length);
  const shared = groupNames.some(
    (other) => other !== name && other.startsWith(`${short} (`),
  );
  return shared ? name : short;
}
