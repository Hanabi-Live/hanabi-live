// The color of a user's name, which shows whether it is us, a friend, or someone else.

import { useAppSelector } from "@hanabi-live/client-core/store.ts";
import type { UserRow } from "@hanabi-live/client-core/usersSlice.ts";

export const NAME_CLASS_NAMES = {
  self: "tw:text-name-me",
  friend: "tw:text-friend",
  other: undefined,
} as const satisfies Record<UserRow["kind"], string | undefined>;

export function getNameClassName(
  name: string,
  username: string,
  friends: readonly string[],
): string | undefined {
  if (name === username) {
    return NAME_CLASS_NAMES.self;
  }
  return friends.includes(name)
    ? NAME_CLASS_NAMES.friend
    : NAME_CLASS_NAMES.other;
}

export function useNameClassName(name: string): string | undefined {
  const username = useAppSelector((state) => state.session.username);
  const friends = useAppSelector((state) => state.session.friends);
  return getNameClassName(name, username, friends);
}
