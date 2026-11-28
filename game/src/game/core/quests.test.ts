// The job engine's qualifiers (Moo, 2026-11-28: "using what weapon on what enemies sometimes... doing some stuff
// others"). Duckov's kill task keeps the counter and each qualifier as separate fields (weapon, headshot, enemy type,
// scene: D/Duckov.Quests.Tasks/QuestTask_KillCount.cs); ours are the ko task's `weapon`, `headshot`, `kind` and `area`,
// and extract's `via`. Two credit paths, each once per enemy (story/raid.ts): the scan (any KO, whoever landed it)
// credits only tasks without a weapon or headshot condition; "yours" (`by`, the local player landed it) credits only
// the tasks with one. node tools/tstest.mjs src/game/core/quests.test.ts --location
import { migrate } from "./save";
import { QUESTS, qs, questEvent, sanitizeQuests, taskKey, type QuestEvent } from "./quests";
import { GUNS } from "../combat/guns";
import type { GunClass } from "../combat/gun-types";
import { ZONES, AREA_LABELS } from "../world/map/zones";
import { ENCOUNTERS } from "../world/map/encounters";
import { FAUNA_SPAWNS } from "../world/map/wildlife";
import { demoSpawns } from "../ai/encounters";
import type { Pt } from "../world/map/types";

let checks = 0;
function assert(ok: boolean, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(message);
}

/** a save on these jobs (prerequisites don't matter to crediting: tasks listen while their job is active) */
function on(...ids: string[]) {
  const save = migrate(null);
  qs(save).active = [...ids];
  return save;
}
const have = (save: ReturnType<typeof on>, id: string, i = 0) => qs(save).progress[taskKey(id, i)] ?? 0;
const ko = (e: Partial<Extract<QuestEvent, { t: "ko" }>>): QuestEvent => ({ t: "ko", kind: "wild", boss: false, ...e });
const mine = (weapon: string, head = false, cls?: string) => ({ weapon, head, cls });

// ---- the four KO tasks that shipped keep their rules: any downed enemy counts, whoever dropped it
{
  const save = on("barney_fight", "radio_gang", "sal_payroll");
  questEvent(save, ko({ kind: "bandit" }));
  assert(have(save, "radio_gang") === 1, "an unqualified bandit task counts a scanned bandit KO");
  assert(have(save, "barney_fight", 1) === 1, "'any' counts a bandit");
  questEvent(save, ko({ kind: "brute", boss: true }));
  assert(have(save, "sal_payroll") === 1, "the boss task counts the boss");
  assert(have(save, "radio_gang") === 1, "the boss is not a bandit");
  // the Hired Guns are kind bandit, faction hired: radio_gang has always counted them (left as shipped; reported)
  questEvent(save, ko({ kind: "bandit", faction: "hired" }));
  assert(have(save, "radio_gang") === 2, "a Hired Gun still counts for Gang Frequencies, as shipped");
}
// ---- animals now send KOs, and they never count as monkeys
{
  const save = on("barney_fight", "radio_gang");
  questEvent(save, ko({ kind: "wild", fauna: "boar" }));
  questEvent(save, ko({ kind: "wild", fauna: "croc" }));
  assert(have(save, "barney_fight", 1) === 0, "a boar or croc is not 'any' enemy (Barney's wild monkey)");
  assert(have(save, "radio_gang") === 0, "a croc is not a bandit");
}
// ---- a "yours" KO credits only qualified tasks, so one KO never counts twice
{
  const save = on("radio_gang", "sal_briefcase");
  questEvent(save, ko({ kind: "bandit" }));
  assert(have(save, "sal_briefcase") === 0, "a scanned KO (no weapon known) never credits a weapon task");
  questEvent(save, ko({ kind: "bandit", by: mine("briefcase") }));
  assert(have(save, "sal_briefcase") === 1, "your briefcase KO on a bandit credits Briefcase Diplomacy");
  assert(have(save, "radio_gang") === 1, "and not Gang Frequencies a second time (the scan already did)");
  questEvent(save, ko({ kind: "bandit", by: mine("kingpin45", false, "pistol") }));
  assert(have(save, "sal_briefcase") === 1, "a Kingpin KO is not a briefcase KO");
  questEvent(save, ko({ kind: "wild", by: mine("briefcase") }));
  assert(have(save, "sal_briefcase") === 1, "a briefcase KO on a wild monkey is not a bandit");
}
// ---- weapon by class, enemy type, area
{
  const save = on("sal_undercut", "radio_return");
  questEvent(save, ko({ kind: "bandit", faction: "hired", by: mine("kingpin45", false, "pistol") }));
  assert(have(save, "sal_undercut") === 1, "any pistol counts: the Kingpin on a Hired Gun");
  questEvent(save, ko({ kind: "bandit", faction: "wild", by: mine("kingpin45", false, "pistol") }));
  assert(have(save, "sal_undercut") === 1, "an armed wild monkey is not a Hired Gun");
  questEvent(save, ko({ kind: "bandit", faction: "hired", by: mine("peel_sprayer", false, "smg") }));
  assert(have(save, "sal_undercut") === 1, "an SMG is not a pistol");
  questEvent(save, ko({ kind: "bandit", area: "camp", by: mine("peel_sprayer", false, "smg") }));
  assert(have(save, "radio_return") === 1, "an SMG KO on a bandit in the camp credits Return to Sender");
  questEvent(save, ko({ kind: "bandit", area: "palms", by: mine("peel_sprayer", false, "smg") }));
  assert(have(save, "radio_return") === 1, "outside the camp it doesn't");
}
// ---- headshots required and forbidden
{
  const save = on("radio_clean", "keeper_snapper");
  questEvent(save, ko({ kind: "bandit", faction: "hired", area: "plantation", by: mine("kingpin45", false) }));
  assert(have(save, "radio_clean") === 0, "a body-shot KO is not a headshot");
  questEvent(save, ko({ kind: "wild", faction: "wild", area: "plantation", by: mine("kingpin45", true) }));
  assert(have(save, "radio_clean") === 1, "a headshot KO on an armed monkey at the plantation counts");
  questEvent(save, ko({ kind: "wild", area: "plantation", by: mine("kingpin45", true) }));
  assert(have(save, "radio_clean") === 1, "an unarmed monkey is not a gunner");
  questEvent(save, ko({ kind: "wild", fauna: "croc", area: "mangrove", by: mine("kingpin45", true) }));
  assert(have(save, "keeper_snapper") === 0, "the Keeper's croc: not the head");
  questEvent(save, ko({ kind: "wild", fauna: "croc", area: "mangrove", by: mine("briefcase", false) }));
  assert(have(save, "keeper_snapper") === 1, "a gentle KO on the mangrove croc counts");
}
// ---- extract by a given exit
{
  const save = on("fence_backdoor");
  questEvent(save, { t: "extract", dest: "beach", raid: "r1", via: "hatch" });
  assert(have(save, "fence_backdoor") === 0, "the hatch is not the cove boat");
  questEvent(save, { t: "extract", dest: "beach", raid: "r2", via: "boat" });
  assert(have(save, "fence_backdoor") === 1, "rowing the cove boat home counts");
}
// ---- every qualifier in the data resolves (a typo would make a job silently impossible)
{
  const classes = new Set<string>(Object.values(GUNS).map((g) => g.cls satisfies GunClass));
  const areas = new Set([...ZONES.map((z) => z.id), ...AREA_LABELS.map((a) => a.id)]);
  const kinds = ["any", "wild", "bandit", "brute", "boss", "hired", "gunner", "boar", "croc", "fauna"];
  const demoExits = ["hatch", "boat"]; // world/props.ts shuts the raft and the tunnel in the demo
  for (const q of QUESTS)
    for (const t of q.tasks) {
      if (t.t === "ko") {
        assert(kinds.includes(t.kind), `${q.id}: unknown enemy kind ${t.kind}`);
        if (t.weapon) {
          const ok = t.weapon === "briefcase" || classes.has(t.weapon) || t.weapon in GUNS;
          assert(ok, `${q.id}: unknown weapon ${t.weapon}`);
        }
        if (t.area) assert(areas.has(t.area), `${q.id}: unknown area ${t.area}`);
      }
      if (t.t === "extract" && t.via) assert(demoExits.includes(t.via), `${q.id}: ${t.via} is shut in the demo`);
    }
}
// ---- the enemies the new jobs name stand inside the areas they name
{
  const inside = (pts: Pt[], x: number, z: number) => {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, zi] = pts[i],
        [xj, zj] = pts[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
  };
  const zone = (id: string) => ZONES.find((z) => z.id === id)!.pts;
  const office = demoSpawns(() => 0.5).spawns.filter((s) => s.group === "hired-office");
  assert(office.length === 2, "the office pair always stands");
  for (const s of office) assert(inside(zone("plantation"), s.x, s.z), "the office Hired Guns are at the plantation");
  for (const [x, z] of FAUNA_SPAWNS.find((f) => f.id === "croc")!.points)
    assert(inside(zone("mangrove"), x, z), `the croc point ${x},${z} is in the mangrove`);
  for (const [x, z] of ENCOUNTERS.find((e) => e.id === "camp")!.points)
    assert(inside(zone("camp"), x, z), `the camp point ${x},${z} is in the camp`);
}
// ---- progress on a new job survives a save round trip
{
  const save = on("sal_briefcase");
  questEvent(save, ko({ kind: "bandit", by: mine("briefcase") }));
  const back = sanitizeQuests(JSON.parse(JSON.stringify(qs(save))), {
    salMovedIn: true,
    extracts: 1,
    raids: 1,
    lookDone: true,
  });
  assert(back.progress[taskKey("sal_briefcase", 0)] === 1, "a side job's KO count survives the save");
  assert(back.active.includes("sal_briefcase"), "and so does the job");
}
console.log(`Quest self-test: PASS (${checks} checks; qualifiers, two credit paths, data, areas, save)`);
