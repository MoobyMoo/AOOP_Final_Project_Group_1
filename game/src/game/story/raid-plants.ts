// The story bible's raid plants (section 8): the props that tell a story where you find them, read or held.
// Split from story/raid.ts (code-health C).
import * as THREE from "three";
import { G, type Crate } from "../core/state";
import { hud } from "../ui/hud";
import { sfx } from "../core/audio";
import { homeItems, qs } from "../core/quests";
import { itemType, own } from "../loot/instances";
import { placeItem } from "../loot/crates";
import { isBoss } from "../ai/boss";
import { HIRED_LINES } from "../ai/bossdata";
import { asset as kitAsset } from "../world/kit-load";
import { kitMaterial } from "../world/kitutil";
import { labelMat, setLabel } from "./labels";
import { floatText } from "../../fx";
import { logRadio } from "./dialogue";
import { BOSS_ENCOUNTER } from "../world/map/boss-encounter";
import { walkable } from "../world/grid-core";
import { localPlayer } from "../core/players";
import { storyRun } from "./raid-state";

const has = (type: string) => {
  const me = localPlayer();
  return [...homeItems(G.save), ...me.pack, ...(G.save.satchel?.items ?? []), ...G.pickups.map((p) => p.item)].some(
    (inst) => itemType(inst) === type,
  );
};
export const readOrHeld = (note: string) => qs(G.save).notes.includes(note) || has(note);
export const clearSpot = (x: number, z: number) => {
  for (const r of [0, 0.8, 1.6, 2.4, 3.2, 4])
    for (let k = 0; k < 12; k++) {
      const px = x + Math.sin(k * 0.52) * r,
        pz = z + Math.cos(k * 0.52) * r;
      if (walkable(px, pz)) return { x: px, z: pz };
    }
  return null;
};
/** add an item to a lootable's search after it was rolled (a search not yet begun gets it at the end) */
function slip(c: Crate, item: string) {
  const inst = own(item);
  const ss = c.session as unknown as
    | { duration: number; slots: { item: string; revealAt: number; revealed: boolean; taken: boolean }[] }
    | null
    | undefined;
  if (ss) {
    ss.duration += 1;
    ss.slots.push({ item: inst, revealAt: ss.duration, revealed: false, taken: false });
  }
  c.items?.push(inst);
}
export function stepPlants() {
  const s = qs(G.save);
  for (const e of G.enemies) {
    if (isBoss(e) && e.down && s.active.includes("escape_engine") && !storyRun.plantSeen.has("launch-engine") && !has("launch_engine")) {
      const body = G.crates.find(crate => crate.kind === "body" && crate.enemy === e);
      if (body) {
        slip(body, "launch_engine");
        storyRun.plantSeen.add("launch-engine");
        hud.toast("Dial: The foreman had the launch engine. Search his body and bring it home.", "radio");
      }
    }
    // the receipt: with the payroll, the first time Knucklebark goes down (until you've read it)
    if (isBoss(e) && e.down && !storyRun.plantSeen.has("receipt") && !readOrHeld("note_sal_receipt")) {
      const body = G.crates.find((c) => c.kind === "body" && c.enemy === e);
      if (body) {
        storyRun.plantSeen.add("receipt");
        slip(body, "note_sal_receipt");
      }
    }
    // the Warden's crate: on the loading dock once the foreman is down, while Dial wants it
    if (
      isBoss(e) &&
      e.down &&
      !storyRun.plantSeen.has("crate") &&
      s.active.includes("dial_crate") &&
      !has("warden_crate")
    ) {
      storyRun.plantSeen.add("crate");
      const at = clearSpot(BOSS_ENCOUNTER.x + 3, BOSS_ENCOUNTER.z - 2);
      if (at) {
        placeItem(own("warden_crate"), at.x, at.z);
        const line = "That's her crate on the dock. Lift with your knees.";
        logRadio(line);
        hud.toast(`📻 <b>Dial:</b> ${line}`, "radio"); // story and a task recap: it waits out the fight
      }
    }
    // a Hired Gun, the first time one sees you
    if (
      e.armed?.faction === "hired" &&
      !e.down &&
      !storyRun.plantSeen.has("merc") &&
      !["patrol", "sleep", "return"].includes(e.state)
    ) {
      storyRun.plantSeen.add("merc");
      floatText(HIRED_LINES.firstSight, e.p.clone().setY(e.p.y + 2.6), "#f3ead6", 20);
    }
  }
  for (const c of G.crates) {
    // the saucer's sealed pod holds a laminated voucher (until you've read it): the card lies in the pod while it's
    // there
    if (
      c.socket === "alien-pod" &&
      !storyRun.plantSeen.has("voucher") &&
      !c.started &&
      !readOrHeld("note_alien_voucher")
    ) {
      storyRun.plantSeen.add("voucher");
      slip(c, "note_alien_voucher");
      storyRun.voucherCard = hang(c.obj, "voucher_slot", "prop_voucher");
      if (storyRun.voucherCard) storyRun.voucherCard.rotation.y = 0.35;
    }
    if (c.socket === "alien-pod" && storyRun.voucherCard && !holds(c, "note_alien_voucher")) {
      storyRun.voucherCard.removeFromParent();
      storyRun.voucherCard = null;
    }
    // R-1's panel prints a strip of tape before the parts drop: it hangs out of the slot on its chest, and reads on the
    // HUD
    if (c.socket === "robot-panel" && c.started && !storyRun.plantSeen.has("tape")) {
      storyRun.plantSeen.add("tape");
      tape("ASSET LOCATED. 1 SUIT. 1 BRIEFCASE. 1 BOWLER. VALUE: PENDING. OWNER: PENDING. COUNTING.");
      const strip = hang(c.obj, "tape_slot", "prop_tape_strip");
      if (strip)
        setLabel(
          strip,
          "tape_label",
          labelMat(64, 448, "#f6f1e2", (x, w, h) => {
            // printed down the strip, a line to a row
            x.fillStyle = "#1f1d1a";
            x.font = '700 15px "IBM Plex Mono", monospace';
            [
              "ASSET",
              "LOCATED",
              "",
              "1 SUIT",
              "1 CASE",
              "1 BOWLER",
              "",
              "VALUE:",
              "PENDING",
              "OWNER:",
              "PENDING",
              "",
              "COUNT",
              "ING...",
            ].forEach((line, i) => x.fillText(line, w / 2, 26 + i * 30, w - 6));
            void h;
          }),
        );
    }
  }
}
/** is this item still in the lootable (not yet taken out of its search)? */
const holds = (c: Crate, type: string) => {
  const ss = c.session as unknown as { slots: { item: string; taken: boolean }[] } | null | undefined;
  return ss
    ? ss.slots.some((q) => !q.taken && itemType(q.item) === type)
    : !!c.items?.some((i) => itemType(i) === type);
};
/** a small kit prop on a raid prop's named point (R-1's tape_slot, the pod's voucher_slot:
 *  tools/blender/build/g_factions.py). It is a child of that prop, so it goes when the prop is cleared at the next raid
 *  (ai/raid-events.ts disposeProp) */
function hang(on: THREE.Object3D | undefined, slot: string, name: string): THREE.Object3D | null {
  const at = (on?.userData.parts as Record<string, THREE.Object3D> | undefined)?.[slot];
  if (!on || !at) return null;
  try {
    const b = kitAsset(name),
      root = b.parts.root;
    for (const p of b.pieces) {
      const m = new THREE.Mesh(p.geo, kitMaterial(p.mat));
      m.castShadow = m.receiveShadow = true;
      m.userData.ownedGeometry = true;
      root.add(m);
    }
    root.position.copy(at.position);
    on.add(root);
    return root;
  } catch (e) {
    console.warn(`story plant ${name}: kit missing`, e);
    return null;
  }
}
function tape(text: string) {
  const layer = document.querySelector("#ui .ui-ref.h3");
  if (!layer) return;
  const el = document.createElement("div");
  el.className = "tape3";
  el.textContent = text;
  layer.appendChild(el);
  sfx("tick");
  requestAnimationFrame(() => el.classList.add("on"));
  setTimeout(() => {
    el.classList.remove("on");
    setTimeout(() => el.remove(), 500);
  }, 6000);
}
