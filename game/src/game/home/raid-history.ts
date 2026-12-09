import type { Settlement } from "../contracts";
import { raidDamageHtml } from "../ui/raid-damage";
import { itemDef } from "../loot/items";
import { countItems, quantity } from "../loot/stacks";
import { head } from "./plate";
import { finalRetryHtml } from "../ui/final-ending";

export type HistoryFilter = "all" | "extracted" | "lost";
const PAGE_SIZE = 10;
const failed = (record: Settlement) => ["bonked", "quit", "reload"].includes(record.reason);
export function raidHistorySummary(records: readonly Settlement[]) {
  const successes = records.filter(r => !failed(r));
  return { total: records.length, successes: successes.length,
    rate: records.length ? Math.round(successes.length / records.length * 100) : 0,
    recovered: records.reduce((sum,r) => sum + r.value,0),
    averageSeconds: successes.length ? Math.round(successes.reduce((sum,r) => sum+r.elapsed,0)/successes.length) : null };
}
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const endings: Record<string, string> = {
  evacuation: "Island escape completed",
  bonked: "Bonked out", quit: "Left raid", reload: "Interrupted raid",
  raft: "Raft extraction", tunnel: "Tunnel extraction", boat: "Boat extraction",
  hatch: "Hatch extraction", tube: "Tube extraction",
};
export function historyPage(records: readonly Settlement[], filter: HistoryFilter, requestedPage = 0, search = "") {
  const query = search.trim().toLocaleLowerCase("en");
  const entries = records.map((record, index) => ({ record, number: index + 1 }))
    .filter(({ record }) => filter === "all" || (filter === "lost" ? failed(record) : !failed(record)))
    .filter(({record,number}) => !query || [String(number),record.reason,endings[record.reason] ?? "",record.report?.defeatCause ?? "",record.report?.event ?? "",record.report?.difficulty ?? "normal",...record.kept.concat(record.lost,record.consumed).map(i => itemDef(i).name)].join(" ").toLocaleLowerCase("en").includes(query))
    .reverse();
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const page = Math.min(pages - 1, Math.max(0, Math.floor(requestedPage) || 0));
  return { entries: entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), page, pages, total: entries.length };
}
function itemList(label: string, items: readonly string[]) {
  const counts = new Map<string, number>();
  for (const inst of items) {
    const name = itemDef(inst).name;
    counts.set(name, (counts.get(name) ?? 0) + quantity(inst));
  }
  return `<div><h4>${label} (${countItems(items)})</h4>${counts.size
    ? `<ul>${[...counts].map(([name, count]) => `<li>${esc(name)} × ${count}</li>`).join("")}</ul>`
    : `<p class="dim">None</p>`}</div>`;
}
export function raidHistoryHtml(records: readonly Settlement[], filter: HistoryFilter = "all", requestedPage = 0, search = "") {
  const stats = raidHistorySummary(records);
  const { entries, page, pages, total } = historyPage(records, filter, requestedPage, search);
  const filters: [HistoryFilter, string][] = [["all", "All raids"], ["extracted", "Extracted"], ["lost", "Lost / interrupted"]];
  const tabs = filters.map(([key, label]) =>
    `<button type="button" class="v6-btn" data-history-filter="${key}" aria-pressed="${key === filter}">${label}</button>`).join("");
  const rows = entries.map(({ record: r, number }) => {
    const seconds = Math.max(0, Math.floor(r.elapsed));
    const date = r.report && Number.isFinite(r.report.finishedAt)
      ? esc(new Date(r.report.finishedAt).toLocaleString("en-GB")) : "Date not recorded";
    return `<details class="history-entry"><summary><strong>Raid ${number} · ${esc(endings[r.reason] ?? r.reason)}</strong>` +
      `<span>${date} · ${Math.floor(seconds / 60)}m ${seconds % 60}s</span>` +
      `<span>Haul ${r.value} · Bonus ${r.bonus} · Bonks ${r.report?.kills ?? "Not recorded"} · ${esc(r.report?.difficulty ?? "normal")}</span></summary>` +
      `<p class="dim">Crates opened: ${r.report?.crates ?? "Not recorded"}. Haul value is the value of retained items; bonus is paid separately.</p>` +
      (r.report?.advice ? `<p><b>Next expedition preparation</b><br>${esc(r.report.advice)}</p>` : "") +
      `<section class="history-quests"><h4>◆ Quest progress on return</h4>` +
      (r.report?.jobs ? r.report.jobs.length ? `<ul>${r.report.jobs.map(job => `<li><b>${esc(job.title)}</b>${job.ready ? " · Ready to deliver" : ""}<p>${esc(job.text)}</p></li>`).join("")}</ul>` : `<p>No active quest progress recorded on this return.</p>`
        : `<p class="dim">Quest progress was not recorded for this older raid.</p>`) + `</section>` +
      (r.finalMission ? `<p>Final evacuation: ${esc(r.finalMission.outcome)}</p>` : "") +
      finalRetryHtml(r) +
      (failed(r) ? raidDamageHtml(r.report?.damage,r.report?.defeatCause) : "") +
      `<div class="history-items">${itemList("Brought home", r.kept)}${itemList("Lost", r.lost)}` +
      `${itemList("Consumed", r.consumed)}</div></details>`;
  }).join("");
  return `${head("Raid history", `${total} matching raids`)}<section class="history-summary" aria-label="All recorded expeditions"><p>↗ Successful extractions <b>${stats.successes}/${stats.total} · ${stats.rate}%</b> · ▣ Recovered value <b>${stats.recovered}</b></p><p>◷ Average successful expedition: ${stats.averageSeconds === null ? "Not recorded" : `${Math.floor(stats.averageSeconds/60)}m ${stats.averageSeconds%60}s`}</p></section><p class="dim">Newest first. Open a raid to inspect its items.</p>` +
    `<form data-history-search-form><label>Search item, exit, event or damage source<input type="search" data-history-search maxlength="80" value="${esc(search)}"></label><button class="v6-btn" type="submit">Search</button></form><div class="history-controls">${tabs}<button type="button" class="v6-btn" data-close>Close</button></div>` +
    (rows || `<p class="history-empty">${records.length ? "No raids match this filter." : "No raids yet. Your completed raids will appear here."}</p>`) +
    `<nav class="history-controls" aria-label="Raid history pages"><button type="button" class="v6-btn" data-history-page="${page - 1}" ${page === 0 ? "disabled" : ""}>Previous</button>` +
    `<span>Page ${page + 1} of ${pages}</span><button type="button" class="v6-btn" data-history-page="${page + 1}" ${page + 1 === pages ? "disabled" : ""}>Next</button></nav>`;
}
