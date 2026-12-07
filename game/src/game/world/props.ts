// Interactive and animated props of the raid map, built from the structures kit (kit_build.ts): breakable wall
// sections with debris, the vine door, the exits (hatch, return tubes, raft, tunnel, boat), portals into the grotto,
// readable easter eggs, and the small motions that make set pieces alive (flames, flags, the hatch periscope).
// Built once with the world; resetProps() puts every per-raid state back at the start of a raid.
import * as THREE from "three";
import { G, V } from "../core/state";
import {
  WALLS,
  DOOR,
  POI,
  PORTALS,
  ZIPLINES,
  PLACED,
  DEMO,
  COVE_BOAT,
  ROUTE_LOCKS,
  portalOpen,
  STORY_READS,
} from "./map/grove";
import { UNDER_X } from "./map/outline";
import { houseModule } from "./kit_house";
import { groundHeight } from "./terrain-height";
import { placedParts, contactShade } from "./dress";
import { addPieces, pieceRec } from "./dress-pieces";
import { addLamp } from "./lights";
import { mergePieces } from "./kitutil";
import * as K from "./kit_build";
import { EXIT_DEFS, exitCondition } from "./extraction";
import { buildStoryProps } from "./storyprops";
import { EXIT_SITES } from "./map/exit-sites";
import { buildBeacon, buildTube } from "./exit-tubes";
import { localPlayer } from "../core/players";
import { Chunk, Exit, exits, flags, flames, live, pullLever, walls } from "./props-live";
const yawOf = (a: number[], b: number[]) => Math.atan2(b[0] - a[0], b[1] - a[1]);
export function exitStatus(exit: Exit) {
  const me = localPlayer();
  exit.definition = EXIT_DEFS[exit.kind];
  if (exit.open && exit.definition.activation && !exit.activated) return { open: false, reason: `E · ${exit.definition.activation}` };
  exit.condition = exitCondition(exit.definition, me.pack, G.raidT, G.save.fixtures);
  return { open: exit.open && exit.condition.open, reason: exit.open ? exit.condition.reason : "route closed" };
}
export const portalMarks: {
  id: string;
  x: number;
  z: number;
  to: { x: number; z: number };
  label: string;
  oneWay?: boolean;
}[] = [];
/** things you can read with E: the notes and gags from the Shorts (LORE.md) */
export const reads: { x: number; z: number; label: string; text: () => string }[] = [];

export const zipAnchors = () => ({ a: live.zipA, b: live.zipB, handle: live.zipHandle });

export function buildProps(scene: THREE.Scene) {
  // ---- breakable wall sections: intact / debris / remains (kit_build wallSection)
  for (const w of WALLS) {
    if (!w.breakable) continue;
    const [a, b] = w.pts,
      len = Math.hypot(b[0] - a[0], b[1] - a[1]),
      mx = (a[0] + b[0]) / 2,
      mz = (a[1] + b[1]) / 2,
      y = groundHeight(mx, mz) - 0.04,
      yaw = yawOf(a, b);
    const built = K.wallSection(w.kind as K.WallKind, { length: len, breakable: true });
    if (pieceRec.on) pieceRec.owner = { src: "prop", k: "breakwall:" + w.kind, x: mx, z: mz, yaw, s: 1, id: w.id };
    addPieces(built.pieces, mx, mz, yaw, 1, y);
    pieceRec.owner = null;
    built.parts.root.position.set(mx, y, mz);
    built.parts.root.rotation.y = yaw;
    scene.add(built.parts.root);
    const chunks: Chunk[] = (built.parts.debris?.children ?? []).map((o) => ({
      o,
      p0: o.position.clone(),
      q0: o.quaternion.clone(),
      v: new THREE.Vector3(),
      w: new THREE.Vector3(),
      rest: true,
    }));
    walls.set(w.id, { id: w.id, parts: built.parts, chunks, t: -1, mid: new THREE.Vector3(mx, y + 1, mz) });
  }
  // ---- the vine door: frame in the chunks, the leaf swings
  {
    const d = K.door(),
      y = groundHeight(DOOR.x, DOOR.z) - 0.04;
    if (pieceRec.on)
      pieceRec.owner = { src: "prop", k: "vine_door", x: DOOR.x, z: DOOR.z, yaw: DOOR.yaw, s: 1, id: "vine" };
    addPieces(d.pieces, DOOR.x, DOOR.z, DOOR.yaw, 1, y);
    pieceRec.owner = null;
    d.parts.root.position.set(DOOR.x, y, DOOR.z);
    d.parts.root.rotation.y = DOOR.yaw;
    scene.add(d.parts.root);
    live.vineLeaf = d.parts.leaf;
  }
  // ---- exits: a ground ring that fills while you stand still in it
  exits.length = 0;
  const ring = (x: number, z: number, color: string) => {
    const r = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 2, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    r.rotation.x = -Math.PI / 2;
    r.position.set(x, groundHeight(x, z) + 0.07, z);
    r.renderOrder = 2;
    const f = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 48),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    f.rotation.x = -Math.PI / 2;
    f.position.copy(r.position);
    f.scale.setScalar(0.01);
    f.renderOrder = 2;
    scene.add(r, f);
    return [r, f] as const;
  };
  // the sites a raid draws its ways out from (world/map/exit-sites.ts): the hatch's yellow ring, and each return
  // tube's green ring round its brass mouth and smoke. All shut until openExits() picks this raid's (core/raid.ts)
  for (const s of EXIT_SITES) {
    const [x, z] = s.at;
    const [r, f] = ring(x, z, s.kind === "hatch" ? "#ffe066" : "#7fe08c");
    const exit: Exit = { id: s.id, kind: s.kind, x, z, ring: r, fill: f, bonus: 0, open: false };
    r.visible = f.visible = false;
    if (s.kind === "tube") {
      exit.tube = buildTube(x, groundHeight(x, z), z);
      exit.tube.marker.visible = exit.tube.smoke.visible = false;
      scene.add(exit.tube.marker, exit.tube.smoke);
    }
    exit.beacon = buildBeacon(x, groundHeight(x, z), z, s.kind === "hatch" ? "#ffe066" : "#7fe08c");
    exit.beacon.visible = false;
    scene.add(exit.beacon);
    exits.push(exit);
  }
  {
    const [r, f] = ring(POI.raft.x, POI.raft.z, "#7fd4ff");
    exits.push({ id: "raft", kind: "raft", x: POI.raft.x, z: POI.raft.z, ring: r, fill: f, bonus: 0.3, open: true });
  }
  {
    const [r, f] = ring(POI.tunnelExit.x, POI.tunnelExit.z, "#c9a0ff");
    const t = POI.tunnelExit;
    exits.push({ id: "tunnel", kind: "tunnel", x: t.x, z: t.z, ring: r, fill: f, bonus: 0, open: false });
  }
  // the cove boat (G1.5-13): the slice's second way home, the same ring and countdown as the others. The smugglers'
  // rowboat (the house kit's boat) lies at the waterline beside the ring
  {
    const [r, f] = ring(POI.coveBoat.x, POI.coveBoat.z, "#9fe6c8");
    const b = POI.coveBoat;
    exits.push({ id: "boat", kind: "boat", x: b.x, z: b.z, ring: r, fill: f, bonus: 0, open: true });
    try {
      const b = houseModule("boat"),
        q = COVE_BOAT.boat,
        y = groundHeight(q.x, q.z) + 0.04;
      if (pieceRec.on)
        pieceRec.owner = {
          src: "prop",
          k: "cove_boat",
          x: q.x,
          z: q.z,
          yaw: q.yaw,
          s: 1.25,
          id: "cove-boat",
          p: PLACED.find((p) => p.id === "cove-boat"),
        };
      // it lies on the shelving beach: tilt it to the slope like a loose prop (dress.ts settle), up to 12 deg
      const e = 0.9,
        gx = (groundHeight(q.x + e, q.z) - groundHeight(q.x - e, q.z)) / (2 * e),
        gz = (groundHeight(q.x, q.z + e) - groundHeight(q.x, q.z - e)) / (2 * e);
      const n = new THREE.Vector3(-gx, 1, -gz).normalize(),
        tq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n),
        ang = 2 * Math.acos(Math.min(1, tq.w)),
        max = (12 * Math.PI) / 180;
      addPieces(b.pieces, q.x, q.z, q.yaw, 1.25, y, ang > max ? new THREE.Quaternion().slerp(tq, max / ang) : tq);
      pieceRec.owner = null;
      contactShade(q.x, q.z, 1.4, 2.6, q.yaw, 4, 0.6);
    } catch (e) {
      console.warn("cove boat model", e);
    }
  }
  // the demo slice shuts the raft (north of the locks) and the tunnel (the grotto)
  if (DEMO)
    for (const e of exits)
      if (e.id === "raft" || e.id === "tunnel") {
        e.open = false;
        e.ring.visible = e.fill.visible = false;
      }
  // ---- portals (the models are placed pieces; these are the stand-here marks)
  portalMarks.length = 0;
  for (const p of PORTALS) {
    if (!portalOpen(p.id)) continue; // shut in the demo: the cave has fallen in, the well is boarded (reads below)
    portalMarks.push({ id: p.id, x: p.a.x, z: p.a.z, to: p.b, label: p.label, oneWay: p.oneWay });
    if (!p.oneWay) portalMarks.push({ id: p.id + "-back", x: p.b.x, z: p.b.z, to: p.a, label: "Climb back up" });
  }
  // ---- the zipline: tower, landing, cable and trolley from the kit
  for (const z of ZIPLINES) {
    const a = V(z.from.x, z.from.z, groundHeight(z.from.x, z.from.z)),
      b = V(z.to.x, z.to.z, groundHeight(z.to.x, z.to.z));
    const zl = K.zipline(a, b, { h: z.from.h, endH: z.to.h });
    scene.add(mergePieces(zl.pieces));
    scene.add(zl.parts.root);
    live.zipHandle = zl.parts.handle;
    live.zipA.copy(zl.parts.a.position);
    live.zipB.copy(zl.parts.b.position);
    portalMarks.push({
      id: "zip-" + z.id,
      x: a.x,
      z: a.z + 3.2,
      to: { x: b.x, z: b.z },
      label: "Ride the zipline to the beach",
      oneWay: true,
    });
  }
  // ---- moving bits of placed set pieces, lamps for the light pool
  for (const p of PLACED) {
    const parts = p.id ? placedParts.get(p.id) : undefined;
    if (p.k === "hatch" && parts) {
      live.scope = parts.scope ?? null;
      live.hatchLid = parts.lid ?? null;
    }
    if (p.k === "fusebox" && parts) live.lever = parts.lever ?? null;
    if (p.k === "well" && parts) live.bucket = parts.bucket ?? null;
    // underground the pools are local (G1.5 council fix round, track C): 3-5 u of warm light round a fire or a lantern
    // instead of an 11 u wash that made each hall one brown value; the crystals throw small cool pools against them
    if (p.k === "campfire")
      addLamp({
        pos: new THREE.Vector3(p.x, groundHeight(p.x, p.z) + 1.0, p.z),
        color: "#ff9a4a",
        power: p.x > UNDER_X ? 30 : 7,
        range: p.x > UNDER_X ? 6.5 : 11,
        on: () => true,
      }); // outdoors 14 -> 7 (F1): at 14 it washed the soot ring under the fire back to orange
    if ((p.k === "lantern" || p.k === "lantern_post") && p.x > UNDER_X)
      addLamp({
        pos: new THREE.Vector3(p.x, groundHeight(p.x, p.z) + (p.k === "lantern" ? 0.7 : 2.2), p.z),
        color: "#ffd08a",
        power: 13,
        range: 5.5,
        on: () => true,
      });
    if (p.k === "crystal" && p.x > UNDER_X)
      addLamp({
        pos: new THREE.Vector3(p.x, groundHeight(p.x, p.z) + 0.9, p.z),
        color: "#8fd6ff",
        power: 6,
        range: 4.2,
        on: () => true,
      });
    if (p.k === "vault")
      for (const [lx, lz] of [
        [-3, -3],
        [3, -3],
      ])
        addLamp({
          pos: new THREE.Vector3(p.x + lx, groundHeight(p.x, p.z) + 2.2, p.z + lz),
          color: "#ffb060",
          power: 14,
          range: 9,
          on: () => true,
        });
  }
  for (const parts of placedParts.values()) {
    if (parts.flame) flames.push(parts.flame);
    if (parts.flag) flags.push(parts.flag);
  }
  // ---- readable gags (LORE.md easter eggs)
  const byId = (id: string) => PLACED.find((p) => p.id === id)!;
  reads.length = 0;
  // the story bible's edited texts (research/story/STORY_BIBLE.md section 8, P9-P11) and its two new reads
  {
    const p = byId("bottle");
    reads.push({
      x: p.x,
      z: p.z,
      label: "Read the note in the bottle",
      text: () =>
        "“Quarterly return, by bottle. Income: nil. Outgoings: one cork. Held in trust: see attached. Nothing is attached. It's a bottle. I regret nothing and I itemise everything.” Signed, the first exile.",
    });
  }
  {
    const p = byId("audit");
    reads.push({
      x: p.x,
      z: p.z + 1.2,
      label: "Read the notice",
      text: () =>
        "NOTICE OF AUDIT. Subject: one (1) Monkey Businessman. “We know where the bananas went.” The nail has rusted through. Moss has grown over the date. This was nailed up long before you got here.",
    });
  }
  reads.push({
    x: STORY_READS.brassPlate.x,
    z: STORY_READS.brassPlate.z,
    label: "Read the brass plate",
    text: () =>
      "Eaten by salt. B-NA--V-LLE H-LD-NGS (OFFSHORE) LTD. REGISTERED OFFICE. NO HAWKERS. NO CIRCULARS. NO AUDITORS. Good name. You'd have used it.",
  });
  reads.push({
    x: STORY_READS.paperweight.x,
    z: STORY_READS.paperweight.z,
    label: "Look at the paperweight",
    text: () =>
      "A brass monkey in a bowler hat. Stamped underneath: THRIFT & TRUST. IN BANANAS WE TRUST. A gift for valued borrowers. The foreman is valued at eleven percent.",
  });
  {
    const p = byId("statue");
    reads.push({
      x: p.x + 1.6,
      z: p.z,
      label: "Read the plaque",
      text: () =>
        "A golden monkey in a bowler hat. The plaque: IN BANANAS WE TRUST. Finally. Recognition. It is heavier than it looks. Everything else on this island is lighter than it looks.",
    });
  }
  {
    const p = byId("vat");
    reads.push({
      x: p.x + 2.6,
      z: p.z + 2.6,
      label: "Look at the vat",
      text: () => "MOLASSES. The tank split years ago; the spill never quite dried.",
    });
  }
  {
    const p = byId("bomber");
    reads.push({
      x: p.x - 2.4,
      z: p.z + 3.4,
      label: "Look at the bomber",
      text: () => "Bullet holes all over the wings, none on the engines. The ones hit there never made it back.",
    });
  }
  // the demo's shut ways: read them with E (the map marks them too, ROUTE_LOCKS)
  for (const l of ROUTE_LOCKS)
    reads.push({ x: l.inside[0], z: l.inside[1], label: `Look at the ${l.label.toLowerCase()}`, text: () => l.note });
  if (!portalOpen("camp-well")) {
    const w = PORTALS.find((q) => q.id === "camp-well")!;
    reads.push({
      x: w.a.x,
      z: w.a.z,
      label: "Look down the well",
      text: () => "The Peel Gang nailed planks over it. Something down there echoes.",
    });
  }
  {
    const p = byId("fusebox");
    reads.push({ x: p.x - 1.2, z: p.z + 1.2, label: "Pull the lever (PULL TO OPEN)", text: pullLever });
  }
  buildStoryProps(scene); // the brass plate, the paperweight, the Ferris wheel on the horizon (world/storyprops.ts)
}
