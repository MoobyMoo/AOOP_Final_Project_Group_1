// What the vault's panels and stations ask of the vault itself (code-health D): run an action from a panel button,
// and open a station's panel again after one. home/bunker.ts binds the real ones at boot (initBunkerKeys), so the
// room, the panels and the stations it imports never import it back: the arrows point one way, as with
// ui/hudport.ts. The bindings are live: `vault.act(...)` runs bunker.ts's own act().
import type { Station } from "./bunker-state";

/** what the panels and stations ask of the vault (home/bunker.ts act and open) */
export type VaultPort = {
  /** run a panel button's action (its data-a) */
  act(a: string): void;
  /** open a station's panel (again) */
  open(s: Station): void;
  /** do what the vault's Pack, Jobs or Build key does (the HUD's chips are buttons: a click is the key) */
  key(id: VaultKey): void;
};
/** the vault's own keys that have a chip on its HUD */
export type VaultKey = "pack" | "jobs" | "build";

export const vault: VaultPort = {
  act: () => {},
  open: () => {},
  key: () => {},
};

/** called once at boot by home/bunker.ts initBunkerKeys */
export function bindVault(port: VaultPort) {
  vault.act = port.act;
  vault.open = port.open;
  vault.key = port.key;
}
