import type { LogEntry } from "@hanabi-live/game";
import type { LogLine } from "../../../logText.ts";
import {
  getLogEntryPlayerIndex,
  getLogLine,
  getLogLines,
} from "../../../logText.ts";
import { globals } from "../../UiGlobals.ts";

export function onLogChanged(log: readonly LogEntry[]): void {
  updateActionLog(getLogLines(log, globals.metadata));
  updateFullActionLog(log);
}

function updateActionLog(log: readonly LogLine[]) {
  const { actionLog } = globals.elements;
  if (actionLog === undefined) {
    return;
  }

  actionLog.update(log);

  globals.layers.UI.batchDraw();
}

function updateFullActionLog(log: readonly LogEntry[]) {
  const { fullActionLog } = globals.elements;
  if (fullActionLog === undefined) {
    return;
  }

  fullActionLog.reset();
  for (const entry of log) {
    const line = getLogLine(entry, globals.metadata);
    fullActionLog.addMessage(
      line.turn,
      line.text,
      getLogEntryPlayerIndex(entry),
    );
  }

  globals.layers.UI2.batchDraw();
}
