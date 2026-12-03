import * as tooltips from "@hanabi-live/client-core/tooltips.ts";
import type { Spectator } from "@hanabi-live/data";
import { getSpectatorsTooltip } from "../../../spectatorsTooltip.ts";
import { isZenShown } from "../../../zen.ts";
import { globals } from "../../UiGlobals.ts";

export function onSpectatorsChanged(data: {
  spectators: Spectator[];
  finished: boolean;
}): void {
  if (isZenShown(data.finished)) {
    globals.elements.spectatorsLabel?.visible(false);
    globals.elements.spectatorsNumLabel?.visible(false);
    return;
  }

  const visible = data.spectators.length > 0;
  globals.elements.spectatorsLabel?.visible(visible);
  globals.elements.spectatorsNumLabel?.visible(visible);

  if (visible) {
    globals.elements.spectatorsNumLabel?.text(
      data.spectators.length.toString(),
    );

    const content = getSpectatorsTooltip(
      data.spectators,
      data.finished,
      data.finished ? "Shared Replay Viewers" : "Spectators",
    );
    tooltips.setContent("spectators", content);
  } else {
    tooltips.close("spectators");
  }

  globals.layers.UI.batchDraw();
}
