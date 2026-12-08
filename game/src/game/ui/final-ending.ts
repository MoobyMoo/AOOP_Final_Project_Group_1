import type { SaveV1, Settlement } from "../contracts";
import { finalClearStats } from "../core/final-completion";
import "./final-ending.css";
import { esc } from "../story/dialogue";
import { petPortrait } from "../home/pet-icons";
import { milestoneSceneHtml } from "./story-milestone";
export function finalSouvenirHtml(save: SaveV1) {
  const stats = finalClearStats(save), last = stats.clears.at(-1);
  if (!last) return `<h2>Island escape journal</h2><p>Complete the final evacuation to earn your commemorative page.</p><button data-close>Close</button>`;
  const memory = last.finalMission?.souvenir;
  const format = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  return `<section class="island-ending ending-souvenir"><div class="ending-horizon" aria-hidden="true">⛵</div><h2>Island escape journal</h2>` +
    `<div class="ending-crew"><span class="ending-hero" aria-hidden="true">🐒</span><b>${esc(memory?.character ?? "Island survivor")}</b>` +
    (memory?.pet ? `<div>${petPortrait(memory.pet.species)}<b>${esc(memory.pet.name)}</b><small>Companion on this escape</small></div>` : "") + `</div>` +
    `<div class="ending-metrics"><p>🏆 Clears<b>${stats.count}</b></p><p>⏱ Latest escape<b>${format(last.elapsed)}</b></p><p>⚡ Best escape<b>${format(stats.bestSeconds!)}</b></p></div>` +
    `<p>Survival → Communications → Launch repairs → Island escape</p>` +
    (memory ? `<p>Journey at this clear: ${memory.raids} expeditions · ${memory.extracts} successful extractions</p>` : `<p>Character and companion details were not recorded for this older clear.</p>`) +
    `<p>${last.report ? esc(new Date(last.report.finishedAt).toLocaleString()) : "Clear date not recorded"}</p><button class="v6-btn" data-a="dests">Continue exploring</button><button class="v6-btn" data-close>Close</button></section>`;
}
export function finalRetryHtml(record: Settlement) {
  const mission = record.finalMission;
  if (!mission || mission.outcome === "escaped") return "";
  const phases = { activate: "Activate launch systems", pickup: "Collect evacuation supplies", deliver: "Load supplies at the dock", defend: "Protect the dock", board: "Board the launch" };
  const advice = mission.lastStep === "defend" || mission.lastStep === "board"
    ? "Pack compatible ammunition and healing. Clear threats around the dock so protection and boarding can progress."
    : "Check the mission marker and plan the supply route before engaging patrols.";
  return `<section class="final-retry"><h3>↻ Evacuation debrief</h3><p>${mission.cause === "timeout" ? "The evacuation window closed." : mission.cause === "defeated" ? "You were defeated before boarding." : "The mission ended before evacuation."}</p>` +
    `<p>Completed stages: ${mission.stages}/4${mission.lastStep ? ` · Last objective: ${phases[mission.lastStep]}` : ""}</p><p>${advice}</p>` +
    `<p>Launch repairs are retained. Retry begins a fresh mission; loose gear follows the usual defeat rules.</p><button class="v6-btn" data-a="dest:final-evacuation">Review retry briefing</button></section>`;
}

export function finalEndingHtml(save: SaveV1, record: Settlement) {
  if (record.reason !== "evacuation" || record.finalMission?.outcome !== "escaped") return "";
  const stats = finalClearStats(save);
  const seconds = Math.floor(record.elapsed);
  return `<section class="island-ending">${milestoneSceneHtml("escape")}` +
    `<h2>You left the island</h2><p>The reef slips behind the stern. Dial's signal fades into open water.</p>` +
    `<p>No guards. No walls. Just the horizon.</p><p>Island escape recorded · Clear ${stats.count} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}</p>` +
    `<button class="v6-btn" data-ending-journal>View escape journal</button><button class="v6-btn pri" data-a="dests">Continue exploring</button><button class="v6-btn" data-a="dest:final-evacuation">Replay final evacuation</button></section>`;
}
