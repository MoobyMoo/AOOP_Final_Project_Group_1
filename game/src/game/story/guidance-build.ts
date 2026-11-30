// A build or an upgrade you're after (a job's build task, Barney's bench lesson, a pinned plan) as one action: the
// first thing in its way, or the build itself (research/ux/G8_G13_LOGIC_SPECS.md G8). The gates come from the catalog
// and home/facilities.ts in the order canBuild checks them; no price or unlock rule is repeated here. Pure.
// A gate that a job opens is answered by that job's own cue: story/guidance.ts passes those routes in (Routes), so
// this file never imports it back.
import type { SaveV1 } from "../contracts";
import { arrived, unlocked, type NpcId } from "../core/quests";
import { lifetime, title as rank } from "../core/wallet";
import { TITLES, titleName } from "../core/networth";
import { builtCount, canBuild, canLevel, has, matsRows, nextLevel } from "../home/facilities";
import { defOf, findSpot } from "../home/facilities-place";
import type { Mats } from "../home/catalog";
import type { FacilityId } from "../home/vault-layout";
import { itemDef } from "../loot/items";
import {
  FREE_DEST,
  FREE_RIDE,
  LOOT_HOME,
  MAX_DEPTH,
  SOURCES,
  countOf,
  plural,
  type Cued,
  type GuideCtx,
  type Guidance,
} from "./guidance-data";

/** a build ("bench") or the next level of one */
export type Build = { id: string; level: boolean };
/** the jobs behind a blueprint and behind someone moving in, as their cues (null: nothing to route to) */
export type Routes = {
  unlock(key: string, depth: number): Cued | null;
  arrival(npc: NpcId, depth: number): Cued | null;
};
/** one question about a build: whose save, where you stand, the title above the line, and whether the line has to
 *  name the facility (a job's line does; a pinned plan's title already is the facility) */
export type BuildAsk = { save: SaveV1; ctx: GuideCtx; title: string; named: boolean; routes: Routes };

/** a facility's name without its leading article ("Supply Shelves") */
export const shortName = (facility: string) => (defOf(facility)?.name ?? facility).replace(/^(The|A) /, "");

/** the free ride out to Exile Beach: always open, so a short wallet or a closed gate always has a way forward */
export const freeRide = (purpose: string, title: string, where?: string): Guidance => ({
  purpose,
  title,
  action: FREE_RIDE,
  key: "E",
  target: "station:pod",
  dest: FREE_DEST,
  where,
});
/** the generic way forward when only a raid helps: out to the free beach, or home with what you found */
export function wayOut(ctx: GuideCtx, purpose: string, title: string, where?: string): Cued {
  if (ctx.scene === "raid") return { purpose, title, action: LOOT_HOME, where, target: "exit" };
  return freeRide(purpose, title, where);
}

/** the first thing between you and a build or an upgrade, in the order the catalog checks them: buildings it stands
 *  on, a title, a blueprint, someone moving in, then the bill (materials before bananas: a raid brings both), then
 *  room on the floor. null: nothing is in the way */
export function buildBlocker(ask: BuildAsk, plan: Build, purpose: string, depth = 0): Cued | null {
  const { save, ctx, title } = ask;
  const def = defOf(plan.id);
  if (!def || depth > MAX_DEPTH) return null;
  if (plan.level) {
    const next = nextLevel(save, def.id);
    if (!next) return null;
    if (!has(save, def.id as FacilityId)) return buildOrBlocker(ask, { id: def.id, level: false }, purpose, depth);
    if (canLevel(save, def.id).ok) return null;
    return billBlocker(ask, def.id, next.mats, next.cost, purpose);
  }
  const can = canBuild(save, def.id);
  if (builtCount(save.base, def.id) >= def.maxCount || can.free) return null;
  const missing = def.requires.find((r) => !has(save, r));
  if (missing) return buildOrBlocker(ask, { id: missing, level: false }, purpose, depth);
  if (def.netWorth && rank(save) < def.netWorth) {
    const where = `Net worth 🍌 ${lifetime(save)} of 🍌 ${TITLES[def.netWorth].at} for ${titleName(def.netWorth)}`;
    return earnCue(ask, `${purpose}:rank`, where);
  }
  if (def.unlock && !unlocked(save, def.unlock.key)) {
    const route = ask.routes.unlock(def.unlock.key, depth + 1);
    return route ?? wayOut(ctx, `${purpose}:blueprint`, title, def.unlock.reason);
  }
  if (def.npc && !arrived(save, def.npc.id)) {
    return ask.routes.arrival(def.npc.id, depth + 1) ?? wayOut(ctx, `${purpose}:npc`, title, def.npc.reason);
  }
  if (!can.ok) return billBlocker(ask, def.id, def.mats, def.cost, purpose);
  if (ctx.scene === "home" && !findSpot(save.base, def)) {
    const action = `Clear space for the ${shortName(def.id)}`;
    return { purpose: `${purpose}:room`, title, action, key: "B", target: "station:desk" };
  }
  return null;
}

/** nothing in the way: build it (or pay the level) at the blueprint desk, back in the vault */
export function buildCue(ask: BuildAsk, plan: Build, purpose: string): Cued {
  const name = shortName(plan.id);
  if (ask.ctx.scene === "raid") {
    const action = `Get home to ${plan.level ? "upgrade" : "build"} the ${name}`;
    return { purpose, title: ask.title, action, target: "exit" };
  }
  const action = `${plan.level ? "Upgrade" : "Build"} the ${name}`;
  return { purpose, title: ask.title, action, key: "B", target: "station:desk" };
}

/** a building another one stands on: what stops it, or building it */
function buildOrBlocker(ask: BuildAsk, plan: Build, purpose: string, depth: number): Cued {
  const inner = { ...ask, named: true };
  return buildBlocker(inner, plan, purpose, depth + 1) ?? buildCue(inner, plan, `${purpose}:${plan.id}`);
}

/** the bill: the first missing material (in bill order), then the bananas */
function billBlocker(ask: BuildAsk, id: string, mats: Mats, cost: number, purpose: string): Cued | null {
  const { save, ctx, title } = ask;
  const missing = matsRows(save, mats).find((r) => r.have < r.need);
  if (missing) {
    const n = missing.need - missing.have;
    const name = plural(itemDef(missing.id).name, n);
    const carried = countOf(ctx.pack, missing.id);
    const count = { have: missing.have, need: missing.need };
    if (ctx.scene === "raid" && carried >= n) {
      const action = `Extract with ${n} ${name}`;
      return { purpose: `${purpose}:carry`, title, action, count, carried, target: "exit" };
    }
    const action = ask.named ? `Find ${n} ${name} for the ${shortName(id)}` : `Find ${n} ${name}`;
    return {
      purpose: `${purpose}:short`,
      title,
      action,
      count,
      carried: carried || undefined,
      where: SOURCES[missing.id],
      target: `item:${missing.id}`,
    };
  }
  if (save.money >= cost) return null;
  return earnCue(ask, `${purpose}:money`, `🍌 ${save.money} of 🍌 ${cost}`);
}

/** bananas short: a sale if the Fence is in and something is spare (never a plan's own inputs: ctx.sellable leaves
 *  them out, home/econ-ui.ts sellable), else a free raid for loot */
function earnCue(ask: BuildAsk, purpose: string, where: string): Cued {
  const { save, ctx, title } = ask;
  if (ctx.scene === "home" && arrived(save, "fence") && ctx.sellable > 0) {
    return { purpose, title, action: "Sell spare loot at the Fence", key: "E", where, target: "station:sell" };
  }
  return wayOut(ctx, purpose, title, where);
}
