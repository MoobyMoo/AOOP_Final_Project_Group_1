// The co-op partner's body on this machine: a Player in G.players that this machine does not control (core/players.ts
// addRemotePlayer), with its own rig in the creator look the partner chose, the gun in its hand and its own gun
// effects. core/raid-render.ts poses it like the local hero; the host steps it from the guest's commands
// (net/host.ts), the guest moves it where the host's snapshots say (net/guest.ts).
import * as THREE from "three";
import { G, type Player, type PlayerId, type ProfileId } from "../core/state";
import { addRemotePlayer, removePlayer } from "../core/players";
import type { Gear, MonkeyLook } from "../contracts";
import { createRig } from "../actors/rig";
import { materialize } from "../actors/dissolve";
import { createGunFx } from "../combat/gunfx";
import { arsenalHooks } from "../combat/arsenal";
import { gunAt } from "./protocol";

/** what each side tells the other about itself when they connect (HELLO / WELCOME) and when its kit changes (LOOK) */
export type PartnerInfo = { look: MonkeyLook; gear: Gear };

const PARTNER_ID = 2 as PlayerId;
/** label: what this machine calls the partner ("Host" on the guest's screen, "Friend" on the host's) */
export function addAvatar(info: PartnerInfo, scene: THREE.Scene, profile: string, label: string): Player {
  const p = addRemotePlayer(PARTNER_ID, profile as ProfileId);
  p.rig = createRig("monkey", info.look);
  p.rig.root.add(nameTag(label, p.rig.bounds.height));
  p.fx = createGunFx(scene);
  p.gear = { ...info.gear };
  p.rig.setGear?.(p.gear);
  mountGun(p, "kingpin45");
  p.pp = p.rig.root.position; // as for the local hero (core/raid.ts): the body's position is the rig root's
  scene.add(p.rig.root);
  materialize(p.rig.root, scene); // each player sees the other arrive by the Banana Express (actors/dissolve.ts)
  return p;
}
/** put this gun model in the partner's hand (a gun index from the wire) */
function mountGun(p: Player, id: string | undefined) {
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

/** a small pale pill over the partner's head (v6's accent and ink, home/station6.css), so two monkeys in the same
 *  starting kit can be told apart. Drawn over the scene, its size fixed in the world */
function nameTag(text: string, height: number): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 72;
  const x = c.getContext("2d")!;
  x.font = '800 40px "Nunito", sans-serif';
  const w = Math.min(244, x.measureText(text).width + 44);
  x.fillStyle = "rgba(23, 33, 38, 0.82)";
  x.beginPath();
  x.roundRect((256 - w) / 2, 6, w, 60, 30);
  x.fill();
  x.fillStyle = "#fff1b8";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 128, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false }));
  tag.scale.set(1.9, 0.53, 1);
  tag.position.y = height + 0.75;
  tag.renderOrder = 20;
  tag.name = "partner-tag";
  return tag;
}
