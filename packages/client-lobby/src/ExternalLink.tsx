/** A link that opens in a new tab. */
export function ExternalLink(
  props: React.ComponentProps<"a">,
): React.JSX.Element {
  return <a {...props} rel="noopener noreferrer" target="_blank" />;
}
