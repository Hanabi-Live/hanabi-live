/** The flags `keys` of `source`, with `false` for each flag that `source` leaves out. */
export function withFalseDefaults<const K extends string>(
  source: Partial<Readonly<Record<K, boolean>>>,
  keys: readonly K[],
): Readonly<Record<K, boolean>> {
  return Object.fromEntries(
    keys.map((key) => [key, source[key] ?? false]),
  ) as Record<K, boolean>;
}
