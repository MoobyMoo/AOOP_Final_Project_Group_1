import type { SaveV1, Settlement } from "../contracts";
import { ACHIEVEMENTS, achievementProgress, claimAchievement, sanitizeAchievementClaims } from "./achievements";
import { commitSave, migrate, profileKey } from "./save";
import { noRounds } from "../combat/calibers";
import { ITEMS } from "../loot/items";
import { achievementsHtml } from "../home/achievements";

let checks = 0;
function assert(ok: unknown, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(message);
}
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
});
const fresh = migrate(null);
const original = JSON.stringify(fresh);
assert(achievementProgress(fresh).length === 10, "ten milestones");
assert(achievementProgress(fresh).every((a) => !a.unlocked && !a.claimed), "new save starts locked");
assert(claimAchievement(fresh, "first_raid") === null, "locked reward refused");
assert(claimAchievement(fresh, "unknown") === null, "unknown reward refused");
assert(JSON.stringify(fresh) === original, "read and refused claims do not mutate the save");
assert(sanitizeAchievementClaims(["first_raid", "first_raid", 3, "unknown"]).join() === "first_raid", "claims validate and deduplicate");
assert(sanitizeAchievementClaims({ first_raid: true }).length === 0, "malformed claims ignored");
assert(!migrate({ ...fresh, achievementClaims: { first_raid: true } }).achievementClaims, "malformed claims do not survive migration");
const veteran = structuredClone(fresh);
veteran.raids = 20;
veteran.stats.extracts = 20;
veteran.settlements = [{
  id: "achievement-test", reason: "raft", elapsed: 120, value: 500, bonus: 0,
  kept: Object.keys(ITEMS).slice(0, 10), lost: [], consumed: [], abandoned: [], before: [], after: [],
  rounds: { before: noRounds(), after: noRounds(), spent: noRounds(), abandoned: noRounds() },
  report: { finishedAt: 1796212800000, kills: 50, crates: 50 },
}];
assert(achievementProgress(veteran).every((a) => a.unlocked), "existing history unlocks every eligible milestone");
const veteranBefore = JSON.stringify(veteran);
const first = claimAchievement(veteran, "first_raid")!;
assert(first !== null && first.money === veteran.money + 25, "correct reward amount");
assert(JSON.stringify(veteran) === veteranBefore, "successful claim returns a separate save");
assert(first.econ?.ledger.at(-1)?.k === "achievement", "dedicated wallet entry");
assert(first.econ?.ledger.at(-1)?.note === "first_raid", "wallet entry identifies the milestone");
assert(first.econ?.totals.achievement === 25, "wallet totals include the reward");
assert(claimAchievement(first, "first_raid") === null, "rapid duplicate claim refused");
const committed = commitSave(first);
const loaded = migrate(JSON.parse(store.get(profileKey())!));
assert(loaded.achievementClaims?.includes("first_raid"), "claim marker persists through actual storage and migration");
assert(loaded.econ?.ledger.at(-1)?.k === "achievement", "reward entry survives migration");
assert(claimAchievement(loaded, "first_raid") === null, "reload cannot claim again");
assert(committed.money === loaded.money, "wallet amount survives storage");
let all: SaveV1 = veteran;
for (const a of ACHIEVEMENTS) all = claimAchievement(all, a.id)!;
assert(all.money - veteran.money === ACHIEVEMENTS.reduce((sum, a) => sum + a.reward, 0), "all rewards total correctly");
assert(achievementProgress(all).every((a) => a.claimed), "all claims are independent");
const noReport = structuredClone(veteran);
delete noReport.settlements![0].report;
assert(achievementProgress(noReport).find((a) => a.id === "bonks_ten")?.progress === 0, "missing historical combat data is not invented");
assert(achievementProgress(noReport).find((a) => a.id === "first_extract")?.unlocked, "old extraction statistics still count");
const repeated = structuredClone(veteran);
repeated.settlements![0].kept = ["bandage@one", "bandage@two", "bandage~10@three"];
assert(achievementProgress(repeated).find((a) => a.id === "collector_ten")?.progress === 1, "collection counts types rather than instances or stack size");
const active = { ...veteran, activeRaid: {} as NonNullable<SaveV1["activeRaid"]> };
assert(claimAchievement(active, "first_raid") === null, "rewards cannot be claimed during an active raid");
const html = achievementsHtml(fresh);
assert(html.includes("disabled"), "locked buttons are disabled");
assert(achievementsHtml(all).includes("10 of 10 rewards claimed"), "claimed overview");
const bad = structuredClone(veteran);
bad.settlements![0].report!.kills = -50;
bad.settlements![0].report!.crates = NaN;
assert(achievementProgress(bad).find((a) => a.id === "bonks_ten")?.progress === 0, "negative statistics ignored");
assert(achievementProgress(bad).find((a) => a.id === "crates_ten")?.progress === 0, "non-finite statistics ignored");
const duplicateClaims = migrate({ ...all, achievementClaims: [...all.achievementClaims!, "first_raid", "unknown"] });
assert(duplicateClaims.achievementClaims?.length === 10, "migration keeps exactly the valid claimed ids");
const legacy = structuredClone(fresh);
legacy.raids = 1;
assert(achievementProgress(legacy).find((a) => a.id === "first_raid")?.unlocked, "pre-history saves retain their raid progress");
const partial = structuredClone(fresh);
partial.settlements = [{ ...veteran.settlements![0], report: undefined } as Settlement];
assert(achievementProgress(partial).find((a) => a.id === "haul_500")?.progress === 500, "haul milestone uses retained item value");
console.log(`Achievements: ${checks} checks passed`);
