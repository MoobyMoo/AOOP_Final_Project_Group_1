import type { Settlement } from "../contracts";
import { historyPage, raidHistoryHtml, raidHistorySummary } from "./raid-history";
import { migrateSettlements } from "../core/participation";

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const records = Array.from({ length: 23 }, (_, i) => ({
  id: `raid-${i}`, reason: i % 2 ? "raft" : "bonked", elapsed: 125, value: 50, bonus: 5,
  kept: [], lost: [], consumed: [], abandoned: [], before: [], after: [],
} as unknown as Settlement));
const before = JSON.stringify(records);
assert(historyPage(records, "all").entries[0].number === 23, "newest raid first");
assert(historyPage(records, "all", 2).entries.length === 3, "last page contains remaining raids");
assert(historyPage(records, "all", 999).page === 2, "page clamps after filtering");
assert(historyPage(records, "all", -3).page === 0, "negative page clamps");
assert(historyPage(records, "extracted").total === 11, "success filter");
assert(historyPage(records, "lost").total === 12, "failure filter");
assert(historyPage(records, "extracted").entries[0].number === 22, "original raid number retained");
assert(raidHistoryHtml([]).includes("No raids yet"), "first-time empty state");
assert(raidHistoryHtml([records[0]], "extracted").includes("No raids match"), "filtered empty state");
assert(raidHistoryHtml(records).includes("Not recorded"), "old saves do not invent statistics");
const recent = structuredClone(records[0]);
recent.report = { finishedAt: 1796212800000, kills: 7, crates: 3 };
recent.reason = '<img src=x onerror="oops">';
const html = raidHistoryHtml([recent]);
assert(html.includes("Bonks 7"), "saved combat stats render");
assert(html.includes("Crates opened: 3"), "saved crate stats render");
assert(!html.includes("<img"), "save-derived labels are escaped");
assert(JSON.stringify(migrateSettlements([recent], "local")[0].report) === JSON.stringify(recent.report), "report survives save migration");
assert(JSON.stringify(records) === before, "view leaves settlement ledger unchanged");
assert(raidHistorySummary(records).successes === 11 && raidHistorySummary(records).averageSeconds === 125,"summary derives from the actual ledger");
assert(historyPage(records,"all",0,"Raft extraction").total === 11,"search uses readable exit names");
assert(historyPage(records,"lost",0,"Raft extraction").total === 0,"search composes with failure filters");
console.log("Raid history: 18 checks passed");
