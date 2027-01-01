// The users who are currently online, from the "welcome", "user", and "userRemoved" server
// messages.

import type { ServerEventData, UserId } from "@hanabi-live/data";
import type { PayloadAction } from "@reduxjs/toolkit";
import {
  createEntityAdapter,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";
import type { RootState } from "./store.ts";

type User = ServerEventData["user"];

/** How a user relates to us, which decides their color and position in the list. */
type UserKind = "self" | "friend" | "other";

export interface UserRow {
  readonly user: User;
  readonly kind: UserKind;
}

/** We are listed first, then our friends, then everyone else. */
const KIND_ORDER = {
  self: 0,
  friend: 1,
  other: 2,
} as const satisfies Record<UserKind, number>;

const usersAdapter = createEntityAdapter({
  selectId: (user: User) => user.userId,
});

const usersSlice = createSlice({
  name: "users",

  /** `botsShown` is whether the list shows the bots instead of the users. */
  initialState: usersAdapter.getInitialState({ botsShown: false }),
  reducers: {
    userChanged(state, action: PayloadAction<User>) {
      usersAdapter.setOne(state, action.payload);
    },

    /** Replaces the list, as the server sends it in its welcome. */
    usersListed(state, action: PayloadAction<readonly User[]>) {
      usersAdapter.setAll(state, action.payload);
    },
    userLeft(state, action: PayloadAction<UserId>) {
      usersAdapter.removeOne(state, action.payload);
    },
    botsShownChanged(state, action: PayloadAction<boolean>) {
      state.botsShown = action.payload;
    },
  },
});

export const { userChanged, usersListed, userLeft, botsShownChanged } =
  usersSlice.actions;
export const usersReducer = usersSlice.reducer;

const usersSelectors = usersAdapter.getSelectors(
  (state: RootState) => state.users,
);

/** Every online user, bots included. */
export const selectOnlineUsers = usersSelectors.selectAll;

const selectAllRows = createSelector(
  [
    usersSelectors.selectAll,
    (state: RootState) => state.session.username,
    (state: RootState) => state.session.friends,
  ],
  (
    users: readonly User[],
    username: string,
    friends: readonly string[],
  ): readonly UserRow[] => {
    const friendNames = new Set(friends);
    return users
      .map((user) => ({
        user,
        kind: getKind(user.username, username, friendNames),
      }))
      .toSorted((a, b) => {
        const kindOrder = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
        return kindOrder === 0
          ? // Sort case-insensitively, which does not happen by default.
            a.user.username
              .toLowerCase()
              .localeCompare(b.user.username.toLowerCase())
          : kindOrder;
      });
  },
);

function getKind(
  name: string,
  username: string,
  friendNames: ReadonlySet<string>,
): UserKind {
  if (name === username) {
    return "self";
  }
  return friendNames.has(name) ? "friend" : "other";
}

/** Bots are listed separately, since they are not really users. */
export const selectUserRows = createSelector(
  [selectAllRows],
  (rows): readonly UserRow[] => rows.filter((row) => !row.user.bot),
);

export const selectBotRows = createSelector(
  [selectAllRows],
  (rows): readonly UserRow[] => rows.filter((row) => row.user.bot),
);

export function selectUserCount(state: RootState): number {
  return selectUserRows(state).length;
}

/** The bots tab exists only while bots are online. */
export function selectBotsShown(state: RootState): boolean {
  return state.users.botsShown && selectBotRows(state).length > 0;
}

/** Whether the user with this name is online with a bot account. */
export function selectIsBot(state: RootState, username: string): boolean {
  return usersSelectors
    .selectAll(state)
    .some((loopUser) => loopUser.username === username && loopUser.bot);
}

/**
 * The highest H-Group level that an online user chose, if they chose one and have the H-Group
 * features enabled.
 */
export function selectHGroupLevel(
  state: RootState,
  username: string,
): number | undefined {
  const user = usersSelectors
    .selectAll(state)
    .find((loopUser) => loopUser.username === username);
  return user?.hGroupConventions === true ? user.hGroupLevel : undefined;
}

/** The tooltip that tells which H-Group level a player chose. */
export function getHGroupLevelTooltip(level: number): string {
  return `This player wants to play with H-Group conventions up to level <strong>${level}</strong>.`;
}
