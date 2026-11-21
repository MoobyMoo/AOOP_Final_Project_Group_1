// The co-op partner's body on this machine: a Player in G.players that this machine does not control (core/players.ts
// addRemotePlayer), with its own rig in the creator look the partner chose, the gun in its hand and its own gun
// effects. core/raid-render.ts poses it like the local hero; the host steps it from the guest's commands
// (net/host.ts), the guest moves it where the host's snapshots say (net/guest.ts).
import type * as THREE from "three";
import { G, type Player, type PlayerId, type ProfileId } from "../core/state";
import { addRemotePlayer, removePlayer } from "../core/players";
import type { Gear, MonkeyLook } from "../contracts";
import { createRig } from "../actors/rig";
import { createGunFx } from "../combat/gunfx";
import { arsenalHooks } from "../combat/arsenal";
import { gunAt } from "./protocol";

/** what each side tells the other about itself when they connect (HELLO / WELCOME) and when its kit changes (LOOK) */
export type PartnerInfo = { look: MonkeyLook; gear: Gear };

const PARTNER_ID = 2 as PlayerId;
export function addAvatar(info: PartnerInfo, scene: THREE.Scene, profile: string): Player {
  const p = addRemotePlayer(PARTNER_ID, profile as ProfileId);
  p.rig = createRig("monkey", info.look);
  p.fx = createGunFx(scene);
  p.gear = { ...info.gear };
  p.rig.setGear?.(p.gear);
  mountGun(p, "kingpin45");
  p.pp = p.rig.root.position; // as for the local hero (core/raid.ts): the body's position is the rig root's
  scene.add(p.rig.root);
  return p;
}
/** put this gun model in the partner's hand (a gun index from the wire) */
export function mountGun(p: Player, id: string | undefined) {
  if (!id || id === p.gunViewId || !arsenalHooks.createView) return;
  const view = arsenalHooks.createView(id);
  p.gun?.root.removeFromParent();
  p.rig.sockets.handR.add(view.root);
  p.gun = view;
  p.gunViewId = id;
}
export const mountGunIndex = (p: Player, i: number) => mountGun(p, gunAt(i));
export function removeAvatar(p: Player | null) {
  if (!p) return;
  p.rig.root.removeFromParent();
  removePlayer(p);
}
/** the partner, if one is in this raid */
export const partner = (): Player | null => G.players.find((p) => !p.local) ?? null;
