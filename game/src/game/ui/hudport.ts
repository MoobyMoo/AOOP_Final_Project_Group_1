// The HUD and the loot screen as the game's systems see them (code-health C). The player, combat, the enemies, the
// raid loot and the world call the screen through these two bindings, never by importing ui/hud.ts or
// ui/lootview.ts. main.ts plugs the real ones in at boot (bindHud), before anything runs. So the arrows point one
// way: the HUD reads the game, the game never imports the HUD's module, and the two can't form an import cycle.
// The bindings are live: `hud.toast(...)` runs the real hud object's own method.
import type * as THREE from "three";
import type { Crate, Enemy } from "../core/state";
import type { BossBar } from "./hudboss";
import type { LootTarget } from "./loot-state";

/** a toast's look: info (plain), a note found, a radio line, a job done */
export type NoteKind = "info" | "note" | "radio" | "done";

/** what the game asks of the HUD (ui/hud.ts `hud` has these and more) */
export type HudPort = {
  health(): void;
  use(u: { id: string; t: number; time: number } | null): void;
  ammo(): void;
  pack(): void;
  prompt(t: string): void;
  boss(b: BossBar | null): void;
  bark(t: string, at: () => THREE.Vector3): void;
  toast(t: string, kind?: NoteKind): void;
  banner(t: string, sub?: string, o?: { force?: boolean; low?: boolean }): void;
  search(c: Crate | null, k: number): void;
  hurt(src: string): void;
  enemyDown(e: Enemy): void;
  bonkOut(): void;
  noiseRing(at: THREE.Vector3, r: number): void;
  extract(label: string, k: number, secs?: number | null): void;
};
/** the loot screen (ui/lootview.ts) as the raid loot opens and closes it */
export type LootScreen = {
  open(t: LootTarget | null): void;
  close(): void;
  isOpen(): boolean;
  target(): LootTarget | null;
};

export let hud: HudPort;
export let lootScreen: LootScreen;
/** main.ts, once at boot */
export function bindHud(h: HudPort, loot: LootScreen) {
  hud = h;
  lootScreen = loot;
}
