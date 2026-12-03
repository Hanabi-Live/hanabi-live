import type { LogEntry } from "@hanabi-live/game";
import type { LogLine } from "../../../logText.ts";
import { getLogLines } from "../../../logText.ts";
import { globals } from "../../UiGlobals.ts";

export function onLogChanged(log: readonly LogEntry[]): void {
  const lines = getLogLines(log, globals.metadata);
  updateActionLog(lines);
  updateFullActionLog(lines);
}

function updateActionLog(log: readonly LogLine[]) {
  const { actionLog } = globals.elements;
  if (actionLog === undefined) {
    return;
  }

  actionLog.update(log);

  globals.layers.UI.batchDraw();
}

function updateFullActionLog(log: readonly LogLine[]) {
  const { fullActionLog } = globals.elements;
  if (fullActionLog === undefined) {
    return;
  }

  fullActionLog.reset();
  for (const line of log) {
    fullActionLog.addMessage(line.turn, line.text);
  }

  globals.layers.UI2.batchDraw();
}
