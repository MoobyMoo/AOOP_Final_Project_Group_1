// Gun identity (npm run test:gunid). Moo, 2026-11-21: "no two guns should play the same right? the fire rate... the
// recoil.... and default scope?" and "sound effects too right". Each gun's feel fingerprint is read from its row
// (combat/guns.ts GUNS) in seven groups a player feels; a group counts as different between two guns when any of its
// numbers differs by at least the step below (our estimate of the smallest change a player notices in a few shots,
// research/look/gun_identity/TABLE.md). Rules:
//   1. no two guns share a sound recipe (set, core, tail and action takes, timing, rate, tone, gains, ring);
//   2. two guns of one class differ in at least SAME_CLASS of the seven groups;
//   3. any two guns differ in at least ANY_PAIR groups.
// GUNID_TABLE=1 prints the per-pair list for TABLE.md.
import { GUNS, GUN_IDS, type GunDef } from "./guns";
import { kitOf } from "../core/audio-guns";
import { ITEMS } from "../loot/items";
import { hasIcon } from "../ui/icons";
import { iconId } from "../ui/itemicon";

const SAME_CLASS = 4,
  ANY_PAIR = 3;
/** relative step: |a - b| / max(|a|, |b|) */
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-9);
/** rounds per second as a player feels it: a burst gun by its rate inside the burst */
const cadence = (g: GunDef) => 1 / g.interval;
type Diff = { group: string; what: string };
function soundKey(g: GunDef) {
  const s = g.sound,
    k = kitOf(s);
  return JSON.stringify([
    s.set,
    k.core,
    k.tail ?? "",
    k.mech ?? "",
    k.mechAt ?? 0,
    s.rate ?? 1,
    s.hp ?? 0,
    s.lp ?? 0,
    s.coreGain ?? 1,
    s.mechGain ?? 1,
    s.tailGain ?? 1,
    s.tail,
    !!g.suppressed,
  ]);
}
const f2 = (v: number) => +v.toFixed(2);
/** the groups in which two guns differ, each with the numbers that made it */
function differences(a: GunDef, b: GunDef): Diff[] {
  const out: Diff[] = [],
    ha = a.h,
    hb = b.h;
  const add = (group: string, what: string) => {
    if (!out.some((d) => d.group === group)) out.push({ group, what });
  };
  // cadence: the trigger mode, or 12% in rounds per second
  if (a.fire !== b.fire) add("cadence", `${a.fire} vs ${b.fire}`);
  else if (rel(cadence(a), cadence(b)) >= 0.12) add("cadence", `${f2(cadence(a))} vs ${f2(cadence(b))} /s`);
  // recoil shape: outward kick or sideways spread 20%, a sideways lean 3 px, the snap 20%, the hold 25%, the settle
  // 20%, a first-shot kick 0.15, a climb 0.015, a zigzag 0.3
  const outK = (g: GunDef) => g.h.scaleV * (g.h.vMin + g.h.vMax) * 0.5,
    side = (g: GunDef) => g.h.scaleH * (g.h.hMax - g.h.hMin) * 0.5,
    lean = (g: GunDef) => g.h.scaleH * (g.h.hMax + g.h.hMin) * 0.5;
  const recoil: [boolean, string][] = [
    [rel(outK(a), outK(b)) >= 0.2, `outward ${f2(outK(a))} vs ${f2(outK(b))} px`],
    [rel(side(a), side(b)) >= 0.2, `sideways ${f2(side(a))} vs ${f2(side(b))} px`],
    [Math.abs(lean(a) - lean(b)) >= 3, `lean ${f2(lean(a))} vs ${f2(lean(b))} px`],
    [rel(ha.recoilTime, hb.recoilTime) >= 0.2, `snap ${ha.recoilTime} vs ${hb.recoilTime} s`],
    [rel(ha.recoverDelay, hb.recoverDelay) >= 0.25, `hold ${ha.recoverDelay} vs ${hb.recoverDelay} s`],
    [rel(ha.recoverSpeed, hb.recoverSpeed) >= 0.2, `settle ${ha.recoverSpeed} vs ${hb.recoverSpeed} px/s`],
    [Math.abs(ha.first - hb.first) >= 0.15, `first shot x${ha.first} vs x${hb.first}`],
    [Math.abs(ha.climb - hb.climb) >= 0.015, `climb ${ha.climb} vs ${hb.climb}`],
    [Math.abs(ha.zig - hb.zig) >= 0.3, `zigzag ${ha.zig} vs ${hb.zig}`],
  ];
  const r = recoil.filter(([d]) => d).map(([, w]) => w);
  if (r.length) add("recoil", r.join(", "));
  // camera kick 15%
  if (rel(a.kick, b.kick) >= 0.15) add("kick", `${a.kick} vs ${b.kick}`);
  // the sight picture: the reticle, the ADS zoom (FOV 0.03) or reach (lead 0.08)
  if (a.sight !== b.sight) add("sight", `${a.sight} vs ${b.sight}`);
  else if (Math.abs(ha.adsFov - hb.adsFov) >= 0.03) add("sight", `zoom x${ha.adsFov} vs x${hb.adsFov}`);
  else if (Math.abs(ha.adsDist - hb.adsDist) >= 0.08) add("sight", `reach ${ha.adsDist} vs ${hb.adsDist}`);
  // aiming: time to full aim 15%, walking aimed 0.07
  if (rel(ha.adsTime, hb.adsTime) >= 0.15) add("aim", `ADS ${ha.adsTime} vs ${hb.adsTime} s`);
  else if (Math.abs(ha.adsWalk - hb.adsWalk) >= 0.07) add("aim", `aimed walk x${ha.adsWalk} vs x${hb.adsWalk}`);
  // feet and hands: move 0.02, draw 20%
  if (Math.abs(a.move - b.move) >= 0.02) add("handling", `move x${a.move} vs x${b.move}`);
  else if (rel(a.draw, b.draw) >= 0.2) add("handling", `draw ${a.draw} vs ${b.draw} s`);
  // sound: its own takes, or a voicing 8% in rate, a different tone or action
  const sa = a.sound,
    sb = b.sound,
    ka = kitOf(sa),
    kb = kitOf(sb);
  if (ka.core !== kb.core) add("sound", `${ka.core} vs ${kb.core}`);
  else if (rel(sa.rate ?? 1, sb.rate ?? 1) >= 0.08) add("sound", `rate ${sa.rate ?? 1} vs ${sb.rate ?? 1}`);
  else if ((sa.hp ?? 0) !== (sb.hp ?? 0) || (sa.lp ?? 0) !== (sb.lp ?? 0) || !!a.suppressed !== !!b.suppressed)
    add("sound", "tone");
  else if (ka.mech !== kb.mech) add("sound", `action ${ka.mech} vs ${kb.mech}`);
  return out;
}

let failed = 0,
  passed = 0;
function ok(cond: unknown, what: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log("FAIL", what);
  }
}
// node only (tools/tstest.mjs); the game's tsconfig has no node types
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const table = env.GUNID_TABLE === "1",
  lines: string[] = [];
const seen = new Map<string, string>();
for (const id of GUN_IDS) {
  const key = soundKey(GUNS[id]);
  ok(!seen.has(key), `${id} has the same sound recipe as ${seen.get(key)}`);
  seen.set(key, id);
}
for (let i = 0; i < GUN_IDS.length; i++)
  for (let j = i + 1; j < GUN_IDS.length; j++) {
    const a = GUNS[GUN_IDS[i]],
      b = GUNS[GUN_IDS[j]],
      same = a.cls === b.cls,
      d = differences(a, b);
    ok(
      d.length >= (same ? SAME_CLASS : ANY_PAIR),
      `${a.id} and ${b.id} differ in ${d.length} groups (${d.map((x) => x.group).join(", ") || "none"}); ` +
        `need ${same ? SAME_CLASS : ANY_PAIR}`,
    );
    if (table && same)
      lines.push(`- **${a.name} vs ${b.name}** (${d.length}/7): ${d.map((x) => `${x.group}: ${x.what}`).join("; ")}`);
  }
// 4. every gun item shows its rendered icon, never the emoji fallback (Moo, 2026-11-29: a wild monkey's Kingpin
//    dropped as "kingpin45" and showed the 🔫 emoji, a green water pistol, instead of the Kingpin)
for (const [id, d] of Object.entries(ITEMS))
  if (d.kind === "gun") ok(hasIcon(iconId(id)), `gun item ${id} has no rendered icon (iconId -> ${iconId(id)})`);
if (table) console.log(lines.join("\n"));
console.log(`${failed ? "FAIL" : "PASS"} gunid: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} gun identity checks failed`);
