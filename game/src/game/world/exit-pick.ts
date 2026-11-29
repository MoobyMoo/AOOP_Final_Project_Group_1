// Which ways out open this raid (Moo, 2026-11-28): Duckov's ExitCreator rule over our sites (world/map/exit-sites.ts
// has the rule's source and numbers). Pure: core/raid.ts calls chooseRaidExits once the spawn is final, and the raid
// keeps the answer until it ends. The co-op host sends its list to the guest (net/host.ts), which never draws its own.
import { mulberry32 } from "../loot/tables";
import { EXIT_ROLL, EXIT_SITES, type ExitSite } from "./map/exit-sites";

/** splits the exit draw off the raid seed into its own stream, as pickEntry does for the spawn
 *  (core/deployment.ts): the same seed always opens the same exits, and the draw never moves an enemy or crate roll */
const EXIT_SALT = 0xe417;
/** the tutorial raid's one way out: Barney teaches the hatch, a few steps from where you land */
const TUTORIAL_EXIT = "hatch";

type From = { x: number; z: number };
/** Duckov's draw: a count from roll.min..roll.max, then that many sites without replacement from the farthest
 *  share of them (rounded, never fewer than the count). Ties in distance fall back to the id, so the order is fixed */
export function pickExitSites(sites: readonly ExitSite[], from: From, rng: () => number, roll = EXIT_ROLL): string[] {
  const far = (s: ExitSite) => Math.hypot(s.at[0] - from.x, s.at[1] - from.z);
  const order = [...sites].sort((a, b) => far(b) - far(a) || (a.id < b.id ? -1 : 1));
  const count = Math.min(order.length, roll.min + Math.floor(rng() * (roll.max - roll.min + 1)));
  let pool = Math.max(count, Math.round(order.length * roll.farShare));
  const picked: string[] = [];
  for (let i = 0; i < count; i++) {
    const index = Math.floor(rng() * pool);
    pool--;
    picked.push(order.splice(index, 1)[0].id);
  }
  return picked;
}
/** this raid's open sites. Precedence: the host's list (a co-op guest, even on its own tutorial save), then the
 *  tutorial's fixed hatch, then the seeded draw from where the player landed */
export function chooseRaidExits(o: { host: readonly string[] | null; tutorial: boolean; seed: number; from: From }) {
  if (o.host) return [...o.host];
  if (o.tutorial) return [TUTORIAL_EXIT];
  return pickExitSites(EXIT_SITES, o.from, mulberry32((o.seed ^ EXIT_SALT) >>> 0));
}
