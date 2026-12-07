import { itemType } from "../loot/instances";
import { takeUnits } from "../loot/stacks";

/** seconds you stand in an exit ring before you leave (the hatch's "count to five" in core/quest-data.ts and the
 *  ring note in loot/storyitems.ts; tools/rulescheck.mjs checks those words) */
const DWELL_SECONDS = 5;
/** the kinds of way out; EXIT_DEFS below has the rules of each. A placed exit (world/props-live.ts Exit) has its own
 *  site id as well: the return tubes share one kind (world/map/exit-sites.ts) */
export type ExitKind = "hatch" | "raft" | "tunnel" | "boat" | "tube" | "evacuation";
type ExitRequirement =
  | { kind: "item"; item: string; consume: boolean }
  | { kind: "boss"; flag: string }
  | { kind: "timed"; from: number; until: number };
export type ExitDef = {
  id: ExitKind;
  dwellSeconds: number;
  requirements: ExitRequirement[];
  interruptOnDamage: boolean;
  activation?: string;
};
export const EXIT_DEFS: Record<ExitKind, ExitDef> = {
  evacuation: { id: "evacuation", dwellSeconds: 0, requirements: [], interruptOnDamage: false },
  hatch: { id: "hatch", dwellSeconds: DWELL_SECONDS, requirements: [], interruptOnDamage: false },
  boat: {
    id: "boat",
    dwellSeconds: DWELL_SECONDS,
    requirements: [{ kind: "item", item: "oar", consume: false }],
    interruptOnDamage: false,
  },
  raft: { id: "raft", dwellSeconds: 12, requirements: [], interruptOnDamage: true, activation: "Signal raft pickup" },
  tunnel: { id: "tunnel", dwellSeconds: DWELL_SECONDS, requirements: [{ kind: "item", item: "vine_rope", consume: true }], interruptOnDamage: false },
  // a Banana Express return tube: free, like the hatch (Duckov's generated exits ask nothing either)
  tube: { id: "tube", dwellSeconds: DWELL_SECONDS, requirements: [], interruptOnDamage: false },
};
export function exitCondition(
  def: ExitDef,
  items: readonly string[],
  elapsed: number,
  flags: readonly string[] = [],
): { open: boolean; reason: string } {
  for (const requirement of def.requirements) {
    if (requirement.kind === "item" && !items.some((inst) => itemType(inst) === requirement.item))
      return { open: false, reason: `needs an ${requirement.item.replaceAll("_", " ")}` };
    if (requirement.kind === "boss" && !flags.includes(requirement.flag))
      return { open: false, reason: "defeat the boss first" };
    if (requirement.kind === "timed" && (elapsed < requirement.from || elapsed > requirement.until))
      return { open: false, reason: `open ${requirement.from}–${requirement.until}s` };
  }
  return { open: true, reason: "ready" };
}
export function advanceExit(
  def: ExitDef,
  progress: number,
  dt: number,
  state: { inside: boolean; alive: boolean; open: boolean; damaged?: boolean },
): number {
  return !state.inside || !state.alive || !state.open || (state.damaged && def.interruptOnDamage)
    ? 0
    : Math.min(def.dwellSeconds, progress + Math.max(0, dt));
}
export function exitRecovery(def: ExitDef, items: readonly string[]) {
  const kept = [...items], costs: string[] = [];
  for (const req of def.requirements) if (req.kind === "item" && req.consume) costs.push(...takeUnits(kept, req.item, 1));
  return { kept, costs };
}
export const exitCosts = (def: ExitDef, items: readonly string[]) => exitRecovery(def, items).costs;
export function exitBrief(kind: ExitKind) {
  const def = EXIT_DEFS[kind];
  return (def.activation ? `Use the signal, then wait ${def.dwellSeconds}s` : `Wait ${def.dwellSeconds}s`) +
    def.requirements.map(req => req.kind === "item" ? ` · ${req.consume ? "Pays" : "Requires"} 1 ${req.item.replaceAll("_", " ")}${req.consume ? " on successful extraction" : " (kept)"}` : req.kind === "boss" ? " · Defeat the guard" : ` · Open ${req.from}–${req.until}s`).join("") +
    (def.interruptOnDamage ? " · Damage resets the wait" : "");
}
