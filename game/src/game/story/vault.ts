// The NPCs in the vault (G1.5 row 40): where they stand, who you can talk to, their barks, and the job actions. The
// vault (home/bunker.ts) owns the room, the panels and the stations; this file places the cast in it. Nobody but Barney
// is there at the start (research/look/vault/PROGRESSION.md): each moves in once, with a short scene (playArrival):
//   the Fence        after your first extraction: behind his teller window, in the alcove by Barney's corner
//   Smuggler Sal     when Barney's chain ends: behind his corner desk, east of the round door
//   Dial             when Sal's "Office Supplies" (the radio parts) is in: at the radio desk beside his cousin
// Each stands where you can walk up and press E. Barks: one line over the head when you come near, keyed to
// milestones, each said once (saved in quests.seen).
import * as THREE from "three";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import {
  accept,
  arrived,
  jobsOf,
  markArrived,
  qs,
  questEvent,
  questOf,
  track,
  type Mover,
  type NpcId,
} from "../core/quests";
import { barneyPending } from "./tutorial";
import { payQuest } from "../core/settlement";
import { NPCS, BARKS, CHATTER, INVESTOR_HEADLINE, RESPONSES, SAL_COUNTS, chatterPages, npcRig } from "./npcs";
import { guide } from "./guidance";
import { markOf, poseMark } from "./marks";
import { speak } from "./typewriter";
import { panelReady } from "./plants";
import { portrait } from "./portrait";
const npcFace = (id: NpcId) => {
  const img = portrait(id);
  return img ? `<img src="${img}" alt="">` : "";
};
import { dialogueHtml, esc } from "./dialogue";
import { jobLogHtml, joblogHooks, notesLogHtml } from "./joblog";
import { menuOpened, menuHooks, openPage } from "../ui/menubar";
import { registerPadClose } from "../ui/menunav";
import type { Station } from "../home/bunker-state";
import { ARRIVAL_ROW_Z, DOOR } from "../home/catalog";
import { arrivalOf } from "../core/arrivals";

type NpcRig = ReturnType<typeof npcRig>;
type Placed = { id: NpcId; rig: NpcRig; free: boolean; at: THREE.Vector3; yaw: number };
const rigs = new Map<NpcId, NpcRig>();
let placed: Placed[] = [];
/** free-standing NPCs block a circle on the floor (home/bunker.ts collide) */
export const npcBlockers: { x: number; z: number; r: number }[] = [];
export type VaultApi = { show(html: string, cls?: string): void; close(): void; refresh(): void; money(): void };
let api: VaultApi | null = null;
export const initVault = (a: VaultApi) => {
  api = a;
};

/** where each NPC stands once they've moved in: behind their station (a local offset in its alcove) */
const AT: Record<Mover, { fac: string; local: [number, number] }> = {
  fence: { fac: "fence", local: [0, -0.55] },
  sal: { fac: "sal", local: [0.1, -0.3] },
  radio: { fac: "radio", local: [0, -0.45] },
};
const rigOf = (id: NpcId) => {
  let r = rigs.get(id);
  if (!r) {
    r = npcRig(id);
    rigs.set(id, r);
  }
  return r;
};

/** place the cast for the current layout and add a talk station for each free-standing NPC (call after the stations
 *  are rebuilt). facObj = the built facility's object, or null */
export function syncNpcs(scene: THREE.Scene, facObj: (id: string) => THREE.Object3D | null, stations: Station[]) {
  for (const p of placed) p.rig.root.removeFromParent();
  placed = [];
  npcBlockers.length = 0;
  for (const id of ["fence", "sal", "radio"] as const) {
    const a = AT[id],
      o = facObj(a.fac);
    if (!arrived(G.save, id) || !o) continue;
    const rig = rigOf(id);
    o.updateMatrixWorld(true);
    const at = o.localToWorld(new THREE.Vector3(a.local[0], 0, a.local[1]));
    at.y = 0;
    const walking = arrival?.id === id;
    if (!walking) {
      rig.root.position.copy(at);
      rig.root.rotation.y = o.rotation.y;
    }
    const p: Placed = { id, rig, free: false, at: walking ? rig.root.position.clone() : at, yaw: o.rotation.y };
    placed.push(p);
    if (walking && arrival) arrival.who = p; // walking in: poseNpcs moves the rig along the path
    scene.add(rig.root);
  }
  // Uncle Barney: by the pod's landing spot while he's teaching you (he met you at the bottom of the hatch), back in
  // his armchair corner after (its starter station opens his dialogue)
  const teaching = qs(G.save).tutorial === "on",
    rig = rigOf("barney");
  const at = teaching ? new THREE.Vector3(2.1, 0, -7.1) : new THREE.Vector3(-14.1, 0, -10.6),
    yaw = teaching ? -0.7 : 0.55;
  rig.root.position.copy(at);
  rig.root.rotation.y = yaw;
  placed.push({ id: "barney", rig, free: teaching, at, yaw });
  scene.add(rig.root);
  npcBlockers.push({ x: at.x, z: at.z, r: 0.45 });
  if (teaching)
    stations.push({
      id: "talk",
      npc: "barney",
      x: at.x,
      z: at.z,
      label: "Talk to Uncle Barney",
      rect: { x0: at.x - 0.4, x1: at.x + 0.4, z0: at.z - 0.4, z1: at.z + 0.4 },
    });
}
/** scripted reactions by NPC (home/econ-ui.ts sets and clears them): up = head pitched up 0..1, act and its clock t
 *  (s) */
export const npcReact: Partial<Record<NpcId, { up: number; act: "none" | "wince" | "cheer"; t: number }>> = {};
const RQ = new THREE.Quaternion(),
  RX = new THREE.Vector3(1, 0, 0);
/** someone has work for you: a job on offer or ready (Barney too, once his lessons are over: Bottle Post, the audit's
 *  G4), or Barney while he's teaching or has something to say */
const hasWork = (id: NpcId) => {
  if (id === "barney" && (qs(G.save).tutorial === "on" || barneyPending().length > 0)) return true;
  return jobsOf(G.save, id).some((j) => j.st === "available" || j.st === "ready");
};
let workT = 0,
  work = new Set<NpcId>(),
  primary: NpcId | null = null;
/** per render frame: idle, heads turned toward you when you're near */
export function poseNpcs(time: number, pp: THREE.Vector3) {
  if ((workT -= 1 / 60) <= 0) {
    workT = 0.5;
    work = new Set(placed.map((p) => p.id).filter(hasWork));
    primary = guide(G.save, { scene: "home", pack: [], sellable: 1 }).npc ?? null;
  }
  if (arrival) walkPose(time);
  for (const p of placed) {
    // the cue's giver always wears the full mark, even with no new job to offer (a wager to place, a job to report)
    const m = markOf(p.id),
      show = work.has(p.id) || p.id === primary;
    if (show && m.parent !== p.rig.root.parent) p.rig.root.parent?.add(m);
    poseMark(m, p.rig.sockets.head, show, p.id === primary, time);
  }
  for (const p of placed) {
    if (arrival?.id === p.id && arrival.t < arrival.walk) continue; // walking in (walkPose)
    const d = Math.hypot(pp.x - p.at.x, pp.z - p.at.z),
      look = Math.atan2(pp.x - p.at.x, pp.z - p.at.z);
    const dy = Math.atan2(Math.sin(look - p.yaw), Math.cos(look - p.yaw)),
      face = d < 7 ? p.yaw + THREE.MathUtils.clamp(dy, -1.2, 1.2) : p.yaw;
    const r = npcReact[p.id];
    if (!r) {
      p.rig.pose({
        time: time + p.id.length * 1.7,
        speed: 0,
        moveYaw: p.yaw,
        faceYaw: face,
        action: "idle",
        actionT: 0,
        armed: "none",
        flash: 0,
      });
      p.rig.root.position.y = 0;
      continue;
    }
    // a scripted reaction (home/econ-ui.ts: the Fence at Double or Nothing): facing front, the head following `up`,
    // a wince (the rig's hurt clip and brows) or a cheer (two hops, head thrown back)
    const wince = r.act === "wince" && r.t < 0.9,
      cheer = r.act === "cheer" && r.t < 1.1;
    p.rig.pose({
      time: time + p.id.length * 1.7,
      speed: 0,
      moveYaw: p.yaw,
      faceYaw: p.yaw,
      action: wince ? "hurt" : "idle",
      actionT: wince ? r.t / 0.9 : 0,
      armed: "none",
      flash: 0,
    });
    const up = THREE.MathUtils.clamp(
      r.up +
        (cheer ? 0.6 * Math.sin((Math.min(1, r.t / 0.25) * Math.PI) / 2) : 0) -
        (r.act === "wince" ? 0.25 * Math.min(1, r.t / 0.3) : 0),
      -0.4,
      1,
    );
    const neck = p.rig.root.getObjectByName("neck"),
      head = p.rig.root.getObjectByName("head");
    if (neck && head) {
      neck.quaternion.multiply(RQ.setFromAxisAngle(RX, -0.35 * up));
      head.quaternion.multiply(RQ.setFromAxisAngle(RX, -0.3 * up));
    }
    p.rig.root.position.y = cheer ? 0.14 * Math.abs(Math.sin((r.t * Math.PI * 2) / 0.55)) * (1 - r.t / 1.1) : 0;
  }
  placeBubble();
}

// ---------------------------------------------------------------- moving in (PROGRESSION.md section 2)
export type CamShot = { w: number; focus: THREE.Vector3; dist: number; pitch: number; yaw: number | null };
type Arrival = {
  id: Mover;
  t: number;
  walk: number;
  speed: number;
  path: THREE.Vector3[];
  to: THREE.Vector3;
  who: Placed | null;
  wheel: THREE.Object3D | null;
  dropped: boolean;
  barked: boolean;
  cam: CamShot;
  drop: () => void;
  done: () => void;
};
let arrival: Arrival | null = null;
/** walking pace down the vault (u/s, quicker for a far alcove so no walk runs past WALK_MAX seconds: an arrival is a
 *  short beat), the seconds after the station lands, the camera's ease in and out (s) */
const WALK_SPEED = 2.6,
  WALK_MAX = 3.5,
  HOLD = 2.4,
  CAM_IN = 0.6,
  CAM_OUT = 0.6,
  BARK_AFTER = 0.35;
/** the camera over the walk: distance and pitch (degrees) */
const ARRIVE_CAM = { dist: 15, pitch: 46 };
const SCRATCH = { at: new THREE.Vector3(), dir: new THREE.Vector3() };
/** the walker's pose input, reused every frame */
const WALK_POSE = {
  time: 0,
  speed: WALK_SPEED,
  moveYaw: 0,
  faceYaw: 0,
  action: "run" as const,
  actionT: 0,
  armed: "none" as const,
  flash: 0,
};
export const arrivalPlaying = () => !!arrival;
/** is this alcove's station still waiting for its owner to walk up to it (home/bunker.ts hides it until then) */
export const stationWaiting = (id: string) => !!arrival && arrival.id === id && !arrival.dropped;
/** the scene: the round door's wheel turns, they walk in from the foot of the hatch stairs along the open row in front
 *  of the arrival corner to their alcove; their station drops into it as they reach it (drop()); one line; then
 *  control comes back (done()). The camera eases over to watch. Plays once per save: quests.seen. Only the home scene
 *  of the player it belongs to waits on it; nothing in a raid does */
export function playArrival(id: Mover, cam: CamShot, drop: () => void, done: () => void) {
  if (arrival) return false;
  const w = placed.find((p) => p.id === id);
  if (!w) {
    markArrived(G.save, id);
    save(G.save);
    done();
    return false;
  }
  const to = w.at.clone(),
    door = new THREE.Vector3(DOOR.x, 0, DOOR.z);
  const turn = new THREE.Vector3(DOOR.x, 0, ARRIVAL_ROW_Z),
    last = new THREE.Vector3(to.x, 0, ARRIVAL_ROW_Z);
  const path = [door, turn, last, to.clone()];
  let walk = 0;
  for (let k = 1; k < path.length; k++) walk += path[k].distanceTo(path[k - 1]);
  const wheel = w.rig.root.parent?.getObjectByName("door_wheel") ?? null;
  const speed = Math.max(WALK_SPEED, walk / WALK_MAX);
  arrival = {
    id,
    t: 0,
    walk: walk / speed,
    speed,
    path,
    to,
    who: w,
    wheel,
    dropped: false,
    barked: false,
    cam,
    drop,
    done,
  };
  w.rig.root.position.copy(door);
  w.at.copy(door);
  sfx("door");
  return true;
}
/** the point `d` along the path into SCRATCH.at, its heading into SCRATCH.dir (no allocation: it runs every frame) */
function along(path: THREE.Vector3[], d: number) {
  for (let k = 1; k < path.length; k++) {
    const seg = path[k].distanceTo(path[k - 1]);
    if (d <= seg || k === path.length - 1) {
      SCRATCH.at.copy(path[k - 1]).lerp(path[k], Math.min(1, d / Math.max(1e-6, seg)));
      SCRATCH.dir.copy(path[k]).sub(path[k - 1]);
      return;
    }
    d -= seg;
  }
}
/** the walker's pose this frame (poseNpcs) */
function walkPose(time: number) {
  const a = arrival!,
    w = a.who;
  if (!w || a.t >= a.walk) return;
  along(a.path, a.t * a.speed);
  const yaw = Math.atan2(SCRATCH.dir.x, SCRATCH.dir.z);
  w.rig.root.position.copy(SCRATCH.at);
  w.at.copy(SCRATCH.at);
  w.rig.root.rotation.y = yaw;
  WALK_POSE.time = time;
  WALK_POSE.speed = a.speed;
  WALK_POSE.moveYaw = yaw;
  WALK_POSE.faceYaw = yaw;
  w.rig.pose(WALK_POSE);
  if (a.wheel && a.t < 1.2) a.wheel.rotation.z += 0.08;
}
/** the camera's weight: eases in, holds, eases out at the end */
function camWeight(a: Arrival) {
  const end = a.walk + HOLD,
    out = a.t > end - CAM_OUT ? Math.max(0, (end - a.t) / CAM_OUT) : 1;
  return Math.min(1, a.t / CAM_IN) * out;
}
/** advance the scene (home/bunker.ts, every sim step while it plays) */
export function stepArrival(dt: number) {
  const a = arrival;
  if (!a) return;
  a.t += dt;
  const k = Math.min(1, a.t / Math.max(0.1, a.walk));
  a.cam.w = camWeight(a);
  a.cam.focus
    .copy(a.path[0])
    .lerp(a.to, Math.min(1, k * 1.1))
    .setY(0.9);
  a.cam.dist = ARRIVE_CAM.dist;
  a.cam.pitch = ARRIVE_CAM.pitch;
  a.cam.yaw = null;
  if (!a.dropped && a.t >= a.walk) land(a);
  if (a.dropped && !a.barked && a.t >= a.walk + BARK_AFTER) {
    a.barked = true;
    if (a.who) bark(a.who, arrivalOf(a.id).line);
    sfx("ui");
  }
  if (a.t >= a.walk + HOLD) finishArrival();
}
/** they reach the alcove: in place, facing out, and the station lands */
function land(a: Arrival) {
  a.dropped = true;
  if (a.who) {
    a.who.rig.root.position.copy(a.to);
    a.who.at.copy(a.to);
    a.who.rig.root.rotation.y = a.who.yaw;
  }
  a.drop();
}
/** end it now (it finished, or you left the vault): marked as seen either way */
export function finishArrival() {
  const a = arrival;
  if (!a) return;
  arrival = null;
  a.cam.w = 0;
  if (!a.dropped) a.drop();
  markArrived(G.save, a.id);
  save(G.save);
  a.done();
}

// ---------------------------------------------------------------- barks
let bubble: HTMLDivElement | null = null,
  bubbleFor: Placed | null = null,
  bubbleT = 0;
const proj = new THREE.Vector3();
/** what a bark must never cover (council fix round B, v04: Sal's bark sat on the stash and banana count): the vault
 *  HUD, the job tracker, build mode's panels, the tutorial card and the income and build floaters, each grown by 16
 *  px */
const RESERVE =
  ".home-top .place, .home-chips, .q3-track.home, .bld3-cat, .bld3-hud, .bld3-keys, .home-hint, .home-tip, .tut3.on, .floater, .curtain3";
const MARGIN = 16;
function placeBubble() {
  if (!bubble || !bubbleFor) return;
  bubbleFor.rig.sockets.head.getWorldPosition(proj);
  proj.y += 0.75;
  proj.project(G.stage.camera);
  const ax = (proj.x * 0.5 + 0.5) * innerWidth,
    ay = (-proj.y * 0.5 + 0.5) * innerHeight,
    w = bubble.offsetWidth,
    h = bubble.offsetHeight + 10; // + the tail
  const keep: DOMRect[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(RESERVE)) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(el).opacity !== "0") keep.push(r);
  }
  const clampX = (x: number) => Math.min(Math.max(x, MARGIN), innerWidth - w - MARGIN),
    clampY = (y: number) => Math.min(Math.max(y, MARGIN), innerHeight - h - MARGIN);
  const cover = (x: number, y: number) => {
    let o = 0;
    for (const r of keep) {
      const ox = Math.min(x + w, r.right + MARGIN) - Math.max(x, r.left - MARGIN),
        oy = Math.min(y + h, r.bottom + MARGIN) - Math.max(y, r.top - MARGIN);
      if (ox > 0 && oy > 0) o += ox * oy;
    }
    return o;
  };
  // over the speaker if that is clear; else stepped away from whatever it would cover: below it first (away from the
  // top HUD), then beside it, then above; the clearest spot wins
  const x0 = clampX(ax - w / 2),
    y0 = clampY(ay - h),
    tries: [number, number][] = [[x0, y0]];
  for (const r of keep)
    tries.push(
      [x0, r.bottom + MARGIN],
      [r.left - MARGIN - w, y0],
      [r.right + MARGIN, y0],
      [x0, r.top - MARGIN - h],
      [r.left - MARGIN - w, r.bottom + MARGIN],
    );
  let best = tries[0],
    bestO = Infinity;
  for (const [tx, ty] of tries) {
    const x = clampX(tx),
      y = clampY(ty),
      o = cover(x, y);
    if (o < bestO - 1) {
      bestO = o;
      best = [x, y];
    }
    if (o === 0) break;
  }
  const t = `translate(${best[0].toFixed(0)}px,${best[1].toFixed(0)}px)`;
  bubble.style.transform = t;
  bubble.style.setProperty("--t", t);
  // the tail only points when it sits over the speaker
  bubble.classList.toggle("moved", Math.hypot(best[0] - (ax - w / 2), best[1] - (ay - h)) > 24);
}
function bark(p: Placed, text: string) {
  bubble?.remove();
  bubble = document.createElement("div");
  bubble.className = "npc3-bark";
  bubble.innerHTML = `<b>${esc(NPCS[p.id].name)}</b>${esc(text)}`;
  document.getElementById("ui")?.appendChild(bubble);
  bubbleFor = p;
  bubbleT = 4;
  placeBubble();
  speak(NPCS[p.id].voice, text);
}
/** per sim step at home: say a milestone line once when you walk near, fade the bubble */
export function stepNpcs(dt: number, pp: THREE.Vector3, busy: boolean) {
  // busy = a panel is open: no bubble over it
  if ((bubble && (bubbleT -= dt) <= 0) || busy) {
    bubble?.remove();
    bubble = null;
    bubbleFor = null;
  }
  if (busy || bubble) return;
  const s = qs(G.save);
  for (const p of placed) {
    if (Math.hypot(pp.x - p.at.x, pp.z - p.at.z) > 4.2) continue;
    const b = BARKS[p.id].find((l) => !s.seen.includes(`bark:${l.id}`) && l.when(G.save));
    if (!b) continue;
    s.seen.push(`bark:${b.id}`);
    save(G.save);
    bark(p, b.text);
    sfx("ui");
    return;
  }
}
export const clearBarks = () => {
  bubble?.remove();
  bubble = null;
  bubbleFor = null;
};

// ---------------------------------------------------------------- dialogue and job actions
let chat = 0;
/** the extra rows under an NPC's jobs (the vault fills in Sal's shop and the Fence's counter) */
export type Extras = Partial<Record<NpcId, () => string>>;
let extras: Extras = {};
export const setExtras = (e: Extras) => {
  extras = e;
};
function npcPanel(id: NpcId, lines?: string[], you?: string) {
  const s = qs(G.save);
  // Follow the Crate: the crate's home and its label read, Dial's hand-in lines point you at the armchair
  if (!lines && id === "radio" && panelReady()) lines = questOf("dial_crate")!.almost;
  // Sal's first line after Barney hands you over: the ferry manifest, quoted back at you (said once)
  if (!lines && id === "sal" && s.tutorial !== "on" && !s.seen.includes("line:sal-counts")) {
    lines = [SAL_COUNTS];
    s.seen.push("line:sal-counts");
    save(G.save);
  }
  // the Businessman's own lines, each a button once (the bible: his voice in the dialogue panel)
  const says = RESPONSES.filter((r) => r.npc === id && !s.seen.includes(`say:${r.id}`) && r.when(G.save)).map(
    (r) => `<button class="v6-btn reply say3" data-a="say:${r.id}">“${esc(r.you)}”</button>`,
  );
  const chatter = id === "radio" ? [`<button class="v6-btn reply" data-a="npc:chatter">Any chatter?</button>`] : [];
  const foot = [...says, ...chatter].join("");
  return dialogueHtml(id, G.save, { lines, you, extra: extras[id]?.(), foot });
}
export function openNpc(id: NpcId, lines?: string[], you?: string) {
  api?.show(npcPanel(id, lines, you), "npc v6");
}

// ---------------------------------------------------------------- story beats that wait their turn
const queue: (() => void)[] = [];
export const queueStory = (f: () => void) => {
  queue.push(f);
};
/** run the next waiting beat (home/bunker.ts, when no panel is open). True if one ran */
export function runStoryQueue() {
  const f = queue.shift();
  if (!f) return false;
  f();
  return true;
}
/** the demo's last beat (the story bible): Dial's investor headline, once "Follow the Crate" is done */
export function showHeadline() {
  const s = qs(G.save);
  if (!s.seen.includes("line:investor")) {
    s.seen.push("line:investor");
    save(G.save);
  }
  const face = npcFace("radio");
  api?.show(
    `<div class="ui-ref"><div class="talk-sub"><div class="who">Dial</div><div class="npc3-lines"><p>` +
      `${esc(INVESTOR_HEADLINE)}</p></div></div><div class="v6-panel talk-side"><div class="who"><span class="npc3-face">` +
      `${face}</span><b>Dial</b></div><div class="v6-strip">📻 Breaking</div><div class="hl3"><b>An investor has been ` +
      `asking after a certain exile.</b><small>Initials only.</small></div><p class="hl3-end">The demo's story stops ` +
      `here. The island doesn't.</p></div></div>`,
    "npc headline v6",
  );
  sfx("notice");
}
/** after a sale at the Fence: a total that ends in 3 makes him flinch (said once) */
export function afterSale(total: number) {
  if (total % 10 === 3) barkById("fence", "fence-three");
}
function barkById(id: NpcId, bid: string) {
  const s = qs(G.save),
    b = BARKS[id].find((l) => l.id === bid),
    p = placed.find((q) => q.id === id);
  if (!b || !p || s.seen.includes(`bark:${bid}`)) return;
  s.seen.push(`bark:${bid}`);
  save(G.save);
  bark(p, b.text);
}
/** a wager Sal judged as won counts for "A Hedge Is Not a Betrayal" (once per raid it rode on) */
export function checkWagerWin() {
  const w = (G.save as { econ?: { lastWager?: { won: boolean; raid: string } | null } }).econ?.lastWager,
    s = qs(G.save);
  if (!w?.won || s.seen.includes(`wager:${w.raid}`)) return;
  s.seen.push(`wager:${w.raid}`);
  questEvent(G.save, { t: "act", act: "wagerwin" });
  save(G.save);
}
/** the job log (Tab by default): the menu bar's Jobs or Notes page, as a vault plate */
export function openQuestLog(part: "jobs" | "notes" = "jobs") {
  const ctx = { scene: "home" as const, pack: [], sellable: 1 };
  const body = part === "jobs" ? jobLogHtml(G.save, { ctx }) : notesLogHtml(G.save);
  api?.show(`<div class="scrim"></div><div class="ui-ref">${body}</div>`, "qlog v6");
  const el = document.querySelector<HTMLElement>(".panel.qlog");
  if (el) el.dataset.part = part;
  menuOpened(part);
}
/** a dialogue or quest-log button. Returns true when handled. */
export function questAct(a: string): boolean {
  const [k, verb, id] = a.split(":");
  if (k === "npc" && verb === "chatter") {
    const list = qs(G.save).done.includes("dial_crate") ? [INVESTOR_HEADLINE, ...CHATTER] : CHATTER;
    openNpc("radio", chatterPages(list[chat++ % list.length]));
    sfx("ui");
    return true;
  }
  if (k === "say") {
    const r = RESPONSES.find((q) => q.id === verb);
    if (!r) return true;
    const s = qs(G.save);
    if (!s.seen.includes(`say:${r.id}`)) {
      s.seen.push(`say:${r.id}`);
      save(G.save);
    }
    sfx("ui");
    openNpc(r.npc, r.reply, r.you);
    return true;
  }
  if (k !== "q") return false;
  const q = questOf(id);
  if (!q) return true;
  const log = !!document.querySelector(".panel.qlog");
  if (verb === "accept") {
    if (accept(G.save, id)) {
      save(G.save);
      sfx("buy");
      floatText(`Job: ${q.title}`, new THREE.Vector3(0, 2.6, -8), "#fff3c4", 24);
    } else sfx("nope");
    openNpc(q.giver);
    return true;
  }
  if (verb === "track") {
    track(G.save, id);
    save(G.save);
    sfx("ui");
    if (log)
      openQuestLog((document.querySelector<HTMLElement>(".panel.qlog")?.dataset.part as "jobs" | "notes") ?? "jobs");
    else openNpc(q.giver);
    return true;
  }
  if (verb === "turnin") {
    let paid: ReturnType<typeof payQuest> = null;
    try {
      paid = payQuest(G.save, id);
    } catch (e) {
      console.error("job payout refused", e);
    }
    if (!paid) {
      sfx("nope");
      openNpc(q.giver);
      return true;
    }
    Object.assign(G.save, paid.save);
    save(G.save);
    sfx("rare");
    G.stage.trauma = 0.25;
    api?.refresh();
    api?.money();
    const at = placed.find((p) => p.id === q.giver)?.at ?? new THREE.Vector3(0, 0, -8);
    burst(at.clone().setY(1.6), 22, "#ffd84a", 1);
    floatText(
      `${q.title}: done!${paid.record.money ? ` +🍌 ${paid.record.money}` : ""}`,
      at.clone().setY(2.8),
      "#ffd84a",
      28,
    );
    openNpc(q.giver, q.done);
    return true;
  }
  return true;
}

/** The pad's B on vault panels, Barney after the tutorial, and the job log's redraw and the menu bar's pages. Called
 *  once by main.ts at boot, in its fixed order (it used to run when this module loaded). The job log redraw only acts
 *  in the vault: story/raid.ts set a raid one too, but this one, loading later, replaced it (AUDIT.md "Bugs found") */
export function initVaultStory() {
  // the pad's B closes any vault panel (ui/menunav.ts); the Keeper's raid panel registers its own
  registerPadClose("#ui > .panel:not(.raid)", () => api?.close());
  // the tutorial ended or was skipped: Barney goes back to his armchair
  addEventListener("bv:tutorial", () => api?.refresh());
  addEventListener("bv:tutorial-end", () => api?.refresh());
  joblogHooks.refresh = () => {
    const el = document.querySelector<HTMLElement>(".panel.qlog");
    if (G.scene === "bunker" && el) openQuestLog((el.dataset.part as "jobs" | "notes") ?? "jobs");
  };
  menuHooks.page = (t) => {
    if (G.scene === "raid") openPage(t);
    else openQuestLog(t);
  };
}
