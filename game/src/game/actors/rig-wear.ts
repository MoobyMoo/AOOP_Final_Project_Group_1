// A monkey's look and what it wears: the palette from the look, the part list (what gear hides or adds), the socket
// pieces and the skinned body armour, broken gear going dull, and knocking a piece off. MonkeyRig (actors/rig.ts)
// owns one and hands it what it needs of the rig (WearHost). Split from rig.ts's MonkeyRig (code-health D).
import * as THREE from "three";
import type { MonkeyLook, Gear, WearSlot } from "../contracts";
import { setRegion, shade, regionDefault, STATIC_PALETTE, REGIONS, type Region } from "./charmat";
import { instWearable, wearable, hasWearable, baseId, instDur, WEAR_ZONES } from "./wearables";
import { DEFAULT_LOOK, lookExt, type MonkeyEnemySpec } from "./look";
import { EQUIP } from "../loot/equipment";
import { Model, armorPart, clamp } from "./rig-load";
import type { CharRig, GearMats } from "./rig-char";

const SLOTS = ["head", "face", "body", "back", "ears"] as const;
/** palette regions the body itself uses; every other region in a monkey's palette belongs to its body armour */
const BODY_REGS = new Set<Region>([
  "fur",
  "face",
  "suit",
  "pants",
  "tie",
  "feet",
  "shirt",
  "dark",
  "white",
  "pupil",
  "gold",
  "mouth",
  "tongue",
  "suit2",
  "stripeA",
  "stripeB",
  "sole",
  "fur2",
  "ear",
  "square",
]);
const ARMOR_REGS = REGIONS.map((r, i) => (BODY_REGS.has(r) ? -1 : i)).filter((i) => i >= 0);
/** broken gear (durability 0): its colours go dull and dark */
function dull(pal: Float32Array, i: number) {
  const o = i * 3,
    l = pal[o] * 0.3 + pal[o + 1] * 0.5 + pal[o + 2] * 0.2;
  pal[o] = (pal[o] * 0.4 + l * 0.6) * 0.5;
  pal[o + 1] = (pal[o + 1] * 0.4 + l * 0.6) * 0.5;
  pal[o + 2] = (pal[o + 2] * 0.4 + l * 0.6) * 0.5;
}
/** how far a pack moves out when body armour is worn under it (fractions added to the back socket's x / z scale) */
const ARMOR_FIT = { x: 0.1, z: 0.09 };

/** what the wear needs of its rig: the palette and the sockets, the head and ear bones the look scales, the model's
 *  part list, and the rig's per-slot materials and part switch */
export interface WearHost {
  readonly pal: Float32Array;
  readonly sockets: CharRig["sockets"];
  readonly model: Model;
  readonly root: THREE.Group;
  readonly head: THREE.Bone;
  readonly earL: THREE.Bone;
  readonly earR: THREE.Bone;
  matsFor(key: string): GearMats;
  setParts(names: string[]): void;
}

export class MonkeyWear {
  look: MonkeyLook = DEFAULT_LOOK;
  gear: Gear = { head: null, face: null, body: null, back: null, ears: null };
  /** the rigid piece on each socket (body armour is skinned into the mesh instead) */
  gearObj: Record<WearSlot, THREE.Object3D | null> = {
    head: null,
    face: null,
    body: null,
    back: null,
    ears: null,
  };
  armored = false;
  /** from the look: the tail's curl (rad) and the belly (-1..1, the build morph) */
  curl = 0;
  build = 0;

  constructor(
    private host: WearHost,
    readonly spec: MonkeyEnemySpec | null,
  ) {}
  /** head, face, back and ears pieces are rigid meshes on sockets; body armour is skinned into the mesh (refresh) */
  private attach(slot: WearSlot, inst: string | null) {
    this.gearObj[slot]?.removeFromParent();
    this.gearObj[slot] = null;
    const id = baseId(inst);
    if (!id || slot === "body") return;
    // headsets: the band goes over the bare head, or round the back of it ("<id>_nb") when a hat is in the way
    const mesh = slot === "ears" && this.gear.head && hasWearable(id + "_nb") ? id + "_nb" : id;
    const o = instWearable(mesh, this.host.matsFor(slot));
    o.name = id;
    this.host.sockets[slot].add(o);
    this.gearObj[slot] = o;
  }
  /** gear colours. Socket pieces have a palette copy per slot; body armour uses the non-body regions of the rig's own
   *  palette. The creator's tints (LookExt.gear[slot].main / .accent) recolour a piece's zones only when the piece is
   *  one of the player's own bound pieces (EQUIP[id].bound: bowler, shades, satchel); found gear keeps the colours it
   *  was made with. A broken piece (durability 0) goes dull and dark. */
  private gearColors() {
    const g = lookExt(this.look).gear;
    for (const slot of SLOTS) {
      const inst = this.gear[slot],
        id = baseId(inst),
        body = slot === "body";
      if (!id && !body) continue;
      const pal = body ? this.host.pal : this.host.matsFor(slot).pal,
        z = id ? WEAR_ZONES[id] : undefined,
        c = !this.spec && id && EQUIP[id]?.bound ? g?.[slot] : undefined;
      if (body)
        for (const i of ARMOR_REGS) {
          pal[i * 3] = STATIC_PALETTE[i * 3];
          pal[i * 3 + 1] = STATIC_PALETTE[i * 3 + 1];
          pal[i * 3 + 2] = STATIC_PALETTE[i * 3 + 2];
        }
      else pal.set(STATIC_PALETTE);
      if (z && c?.main) setRegion(pal, z.main, c.main);
      if (z?.accent && c?.accent) setRegion(pal, z.accent, c.accent);
      if (id === "prop_bandana" && this.spec?.bandana) setRegion(pal, "red", this.spec.bandana);
      if (id && instDur(inst) <= 0) {
        if (body) for (const i of ARMOR_REGS) dull(pal, i);
        else for (let i = 0; i < REGIONS.length; i++) dull(pal, i);
      }
    }
  }
  /** part list from the look + what the gear hides or adds */
  private refresh() {
    const l = this.look,
      x = lookExt(l),
      suit = !this.spec,
      jacket = x.jacket ?? "two";
    let noEars = false,
      noBrows = false,
      noTie = false;
    for (const slot of SLOTS) {
      const w = wearable(this.gear[slot]);
      if (w) {
        noEars ||= !!w.hidesEars;
        noBrows ||= !!w.hidesBrows;
        noTie ||= !!w.hidesTie;
      }
    }
    const parts = [
      "head",
      this.spec ? "torso_" + this.spec.torso : jacket === "vest" ? "torso_vest" : "torso_suit",
      "hands",
      "tail",
      "feet_" + l.feet.style,
      "eyes_" + l.eyes.style,
      "lids_" + l.eyes.style,
      "mouth_" + l.mouth,
    ];
    if (!noEars) parts.push("ears_" + l.ears.style);
    if (l.brows.style !== "none" && !noBrows) parts.push("brows_" + l.brows.style);
    if (suit) {
      parts.push("front_" + jacket);
      if (l.tie.style !== "none" && !noTie) parts.push("tie_" + l.tie.style);
      if (x.pocketSquare && jacket !== "vest" && !noTie) parts.push("square");
    }
    if (this.spec?.tuft) parts.push("tuft");
    const armor = this.gear.body ? armorPart(this.host.model, baseId(this.gear.body)!) : null;
    if (armor) parts.push(armor);
    this.armored = !!armor;
    this.host.setParts(parts);
    this.fitBack();
    this.gearColors();
  }
  /** packs and their straps follow the belly, and sit out over body armour */
  private fitBack() {
    const a = this.armored ? 1 : 0;
    this.host.sockets.back.scale.set(
      (1 + 0.18 * this.build) * (1 + ARMOR_FIT.x * a),
      1,
      (1 + 0.2 * this.build) * (1 + ARMOR_FIT.z * a),
    );
  }
  setLook(look: MonkeyLook) {
    this.look = look;
    const p = this.host.pal,
      x = lookExt(look),
      c = x.colors ?? {};
    setRegion(p, "fur", look.fur);
    setRegion(p, "fur2", shade(look.fur, -0.1));
    setRegion(p, "face", look.face);
    setRegion(p, "ear", c.innerEar ?? new THREE.Color(look.fur).lerp(new THREE.Color(look.face), 0.5));
    setRegion(p, "pupil", c.eyes ?? regionDefault("pupil"));
    setRegion(p, "shirt", c.shirt ?? regionDefault("shirt"));
    setRegion(p, "dark", c.brows ?? regionDefault("dark"));
    setRegion(p, "gold", c.buttons ?? regionDefault("gold"));
    setRegion(p, "square", c.square ?? regionDefault("square"));
    setRegion(p, "suit", look.suit);
    setRegion(p, "suit2", shade(look.suit, -0.055, 1.05));
    setRegion(p, "pants", look.pants);
    setRegion(p, "tie", look.tie.color);
    setRegion(p, "feet", look.feet.color);
    setRegion(p, "sole", shade(look.feet.color, -0.22));
    this.host.head.scale.setScalar(1 + look.headSize);
    this.host.earL.scale.setScalar(look.ears.size);
    this.host.earR.scale.setScalar(look.ears.size);
    this.curl = (look.tail.curl - 0.3) * 0.62;
    this.build = clamp(this.spec ? this.spec.build : (x.build ?? 0), -1, 1);
    this.refresh();
  }
  /** Wear this gear. Slots hold equipment instances ("id" or "id#durability"); durability 0 shows the piece broken.
   *  An unknown id or one with no mesh (the suit: it is the body) shows nothing. An enemy rig starts in
   *  enemyGear(seed, kind); on it a null slot keeps the kind's own prop (the bandit's bandana and sack). */
  setGear(gear: Gear) {
    const prev = this.gear,
      sp = this.spec;
    const next: Gear = sp
      ? {
          head: gear.head ?? sp.head,
          face: gear.face ?? sp.face,
          body: gear.body ?? sp.body,
          back: gear.back ?? sp.back,
          ears: gear.ears ?? sp.ears,
        }
      : { ...gear };
    this.gear = next;
    for (const slot of SLOTS) {
      if (slot === "body") continue;
      const id = baseId(next[slot]);
      if (id !== baseId(prev[slot]) || (id && !this.gearObj[slot]) || (slot === "ears" && !next.head !== !prev.head))
        this.attach(slot, next[slot]);
    }
    this.refresh();
  }
  knockOff(slot: WearSlot): THREE.Object3D | null {
    let o = this.gearObj[slot];
    if (slot === "body" && this.armored) {
      o = instWearable(baseId(this.gear.body)!, this.host.matsFor("body"));
      this.host.sockets.body.add(o);
    } // a rigid copy leaves; the skinned one goes
    if (!o) return null;
    o.updateWorldMatrix(true, false);
    if (this.host.root.parent) this.host.root.parent.attach(o);
    else o.removeFromParent();
    this.gearObj[slot] = null;
    this.gear = { ...this.gear, [slot]: null };
    this.refresh();
    return o;
  }
}
