// These represent actions that can modify the state store. (They cause a state duplication to occur
// and the state reducers to fire.) All of the sub-actions from the "gameEvent" command are listed
// here.

import type { ReplyData, ServerEventData, Spectator } from "@hanabi-live/data";
import type {
  CardIdentity,
  CardOrder,
  GameAction,
  PlayerIndex,
} from "@hanabi-live/game";
import type { ActionIncludingHypothetical } from "../hypotheticalState.ts";
import type { AuthorNote, AuthorNotes } from "./AuthorNote.ts";
import type { ClientAction } from "./ClientAction.ts";

export type Action =
  | ActionInit
  | ActionGameStateLoaded
  | GameAction
  | NoteAction
  | ReplayAction
  | ActionCardIdentities
  | ActionPremove
  | ActionPause
  | ActionPauseQueue
  | ActionSpectators
  | ActionSeatChosen
  | ActionGameFinished
  | ActionSharedReplayState;

export type { ActionIncludingHypothetical } from "../hypotheticalState.ts";

/** The actions that change the notes. The game's own state does not use the notes. */
export type NoteAction =
  | ActionEditNote
  | ActionNoteList
  | ActionNoteListPlayer
  | ActionReceiveNote
  | ActionSetEfficiencyModifier;

export type ReplayAction =
  | ActionReplayEnter
  | ActionReplayExit
  | ActionReplaySegment
  | ActionReplaySharedSegment
  | ActionReplayUseSharedSegments
  | ActionReplayHypotheticalPosition
  | ActionReplayOwnHypotheticalPosition
  | ActionReplayLeader
  | ActionRestartDeclined
  | HypotheticalAction;

type HypotheticalAction =
  | ActionHypotheticalStart
  | ActionHypotheticalEnd
  | ActionHypotheticalActions
  | ActionHypotheticalBack
  | ActionHypotheticalShowDrawnCards
  | ActionHypotheticalShow;

// ----------------------
// Initialization actions
// ----------------------

/** The parts of the reply to "gameInitLoad" that the state uses. */
export interface ActionInit extends Readonly<
  Pick<ReplyData["gameInitLoad"], "startedAt" | "finishedAt" | "mode">
> {
  readonly type: "init";
}

/**
 * Everything about the game that we may see, which the server sends when we load the game or
 * reconnect ("gameState"). The state applies it as one update, in the order of these fields.
 */
interface ActionGameStateLoaded {
  readonly type: "gameStateLoaded";

  /** Where the shared replay is, in a shared replay. */
  readonly sharedReplay: Omit<ActionSharedReplayState, "type"> | undefined;

  /** The game's events so far, as the game state applies them. */
  readonly actions: readonly GameAction[];

  /** The identity of every card, in a replay. */
  readonly cardIdentities: readonly CardIdentity[] | undefined;

  /** The notes that we may see. */
  readonly notes: readonly AuthorNotes[];

  /** Whether the game is paused, in a game in progress. */
  readonly pause: Omit<ActionPause, "type"> | undefined;
  readonly spectators: readonly Spectator[];

  /**
   * The shared replay's hypothetical, if it has one, which we join, and the place on its timeline
   * that the leader shows.
   */
  readonly hypothetical:
    | (Omit<ActionHypotheticalStart, "type"> & {
        readonly position: number | undefined;
      })
    | undefined;
}

// ---------------------
// Miscellaneous actions
// ---------------------

interface ActionCardIdentities {
  readonly type: "cardIdentities";
  readonly cardIdentities: readonly CardIdentity[];
}

interface ActionPremove {
  readonly type: "premove";
  readonly premove: ClientAction | undefined;
}

interface ActionPause extends Readonly<
  Pick<ServerEventData["pause"], "pausingPlayerIndex" | "queued">
> {
  readonly type: "pause";
}

interface ActionPauseQueue {
  readonly type: "pauseQueue";
  readonly queued: boolean;
}

interface ActionSpectators {
  readonly type: "spectators";
  readonly spectators: readonly Spectator[];
}

/**
 * We view a replay from another seat, or from no seat when the index is `undefined`. The client
 * makes this action; the server does not send it.
 */
interface ActionSeatChosen {
  readonly type: "seatChosen";
  readonly playerIndex: PlayerIndex | undefined;
}

interface ActionGameFinished extends Readonly<
  Pick<ServerEventData["gameFinished"], "view" | "sharedReplay" | "seed">
> {
  readonly type: "gameFinished";

  /** Every action of the game, with the clues that a player saw only in part. */
  readonly actions: readonly GameAction[];

  /** The server does not send this; the client records when it received the message. */
  readonly finishedAt: string;

  /** The name of the shared replay's leader, which the server sends as a user ID. */
  readonly leader: string;
}

/** Where a shared replay is now, which the server sends in the game's state. */
interface ActionSharedReplayState extends Readonly<
  Pick<
    NonNullable<SharedReplayPhase["sharedReplay"]>,
    "turn" | "efficiencyModifier" | "restartDecliners"
  >
> {
  readonly type: "sharedReplayState";

  /** The name of the shared replay's leader, which the server sends as a user ID. */
  readonly leader: string;
}

type SharedReplayPhase = Extract<
  ServerEventData["gameState"]["phase"],
  { type: "replay" }
>;

// --------------
// Replay actions
// --------------

export interface ActionReplayEnter {
  readonly type: "replayEnter";
  readonly segment: number;
}

interface ActionReplayExit {
  readonly type: "replayExit";
}

interface ActionReplaySegment {
  readonly type: "replaySegment";
  readonly segment: number;
}

interface ActionReplaySharedSegment {
  readonly type: "replaySharedSegment";
  readonly segment: number;
}

interface ActionReplayUseSharedSegments {
  readonly type: "replayUseSharedSegments";
  readonly useSharedSegments: boolean;
}

/**
 * Shows a place on the timeline of the leader's hypothetical on our own (see
 * "hypotheticalTimeline.ts"). We stop following the leader.
 */
interface ActionReplayHypotheticalPosition {
  readonly type: "replayHypotheticalPosition";
  readonly position: number;
}

/**
 * Shows a place on the timeline of our own hypothetical (see "hypotheticalTimeline.ts"). The
 * hypothetical stays as it is.
 */
interface ActionReplayOwnHypotheticalPosition {
  readonly type: "replayOwnHypotheticalPosition";
  readonly position: number;
}

interface ActionReplayLeader {
  readonly type: "replayLeader";
  readonly username: string;
}

interface ActionRestartDeclined {
  readonly type: "restartDeclined";

  /** The names of the players who will not play again if the leader restarts. */
  readonly restartDeclined: readonly string[];
}

// --------------------
// Hypothetical actions
// --------------------

export interface ActionHypotheticalStart {
  readonly type: "hypotheticalStart";

  /** Whether this is for the shared replay's hypothetical, rather than our own. */
  readonly shared: boolean;
  readonly showDrawnCards: boolean;
  readonly actions: readonly ActionIncludingHypothetical[];
}

export interface ActionHypotheticalEnd {
  readonly type: "hypotheticalEnd";

  /** Whether this is for the shared replay's hypothetical, rather than our own. */
  readonly shared: boolean;
}

/** The actions of one move in a hypothetical, or one changed card. */
export interface ActionHypotheticalActions {
  readonly type: "hypotheticalActions";

  /** Whether this is for the shared replay's hypothetical, rather than our own. */
  readonly shared: boolean;
  readonly actions: readonly ActionIncludingHypothetical[];
}

export interface ActionHypotheticalBack {
  readonly type: "hypotheticalBack";

  /** Whether this is for the shared replay's hypothetical, rather than our own. */
  readonly shared: boolean;
}

interface ActionHypotheticalShowDrawnCards {
  readonly type: "hypotheticalShowDrawnCards";

  /** Whether this is for the shared replay's hypothetical, rather than our own. */
  readonly shared: boolean;
  readonly showDrawnCards: boolean;
}

/**
 * The place on the timeline of the shared hypothetical that the leader shows (see
 * "hypotheticalTimeline.ts"). Undefined shows its newest move.
 */
interface ActionHypotheticalShow {
  readonly type: "hypotheticalShow";
  readonly position: number | undefined;
}

// ------------
// Note actions
// ------------

interface ActionEditNote {
  readonly type: "editNote";
  readonly order: CardOrder;
  readonly text: string;
}

interface ActionReceiveNote {
  readonly type: "receiveNote";
  readonly order: CardOrder;
  readonly note: AuthorNote;
}

export interface ActionNoteListPlayer {
  readonly type: "noteListPlayer";
  readonly texts: readonly string[];
}

export interface ActionNoteList {
  readonly type: "noteList";
  readonly notes: readonly AuthorNotes[];
}

interface ActionSetEfficiencyModifier {
  readonly type: "setEfficiencyModifier";
  readonly efficiencyModifier: number;
}
