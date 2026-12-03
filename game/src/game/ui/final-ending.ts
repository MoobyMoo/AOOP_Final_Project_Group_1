import type { SaveV1, Settlement } from "../contracts";
import { finalClearStats } from "../core/final-completion";
import "./final-ending.css";

export function finalEndingHtml(save: SaveV1, record: Settlement) {
  if (record.reason !== "evacuation" || record.finalMission?.outcome !== "escaped") return "";
  const stats = finalClearStats(save);
  const seconds = Math.floor(record.elapsed);
  return `<section class="island-ending"><div class="ending-horizon" aria-hidden="true">⛵</div>` +
    `<h2>You left the island</h2><p>The reef slips behind the stern. Dial's signal fades into open water.</p>` +
    `<p>No guards. No walls. Just the horizon.</p><p>Island escape recorded · Clear ${stats.count} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}</p>` +
    `<button class="v6-btn pri" data-a="dests">Continue exploring</button><button class="v6-btn" data-a="dest:final-evacuation">Replay final evacuation</button></section>`;
}
