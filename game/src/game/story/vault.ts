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
import { accept, arrived, jobsOf, qs, questEvent, questOf, track, type Mover, type NpcId } from "../core/quests";
import { barneyPending } from "./tutorial";
import { payQuest } from "../core/settlement";
import { INVESTOR_HEADLINE, SAL_COUNTS, chatterPages, npcRig } from "./npcs";
import { BARKS, CHATTER, RESPONSES } from "./npc-lines";
import { guide } from "./guidance";
import { markOf, poseMark } from "./marks";
import { panelReady } from "./plants";
import { portrait } from "./portrait";
const npcFace = (id: NpcId) => {
  const img = portrait(id);
  return img ? `<img src="${img}" alt="">` : "";
};
import { dialogueHtml, esc } from "./dialogue";
import { addJobLogRefresh, jobLogHtml, notesLogHtml } from "./joblog";
import { menuOpened, menuHooks, openPage } from "../ui/menubar";
import { registerPadRoot } from "../ui/menunav";
import type { Station } from "../home/bunker-state";
import { Extras, NpcRig, Placed, VaultApi, vs } from "./vault-cast";
import { bark, barkById, placeBubble } from "./vault-barks";
import { WALK_SPEED } from "./vault-arrival";
import { CAST_SPOTS } from "../home/vault-layout";
import { handInPreviewHtml } from "./hand-in-preview";
const rigs = new Map<NpcId, NpcRig>();
/** free-standing NPCs block a circle on the floor (home/bunker.ts collide) */
export const npcBlockers: { x: number; z: number; r: number }[] = [];

export const initVault = (a: VaultApi) => {
  vs.api = a;
};

/** where each NPC stands once they've moved in: behind their station (a local offset in its alcove) */
const AT: Record<Mover, { fac: string; local: [number, number] }> = {
  fence: { fac: "fence", local: [0, -0.62] },
  sal: { fac: "sal", local: [0.1, -0.3] },
  radio: { fac: "radio", local: [0, -0.62] },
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
  for (const p of vs.placed) p.rig.root.removeFromParent();
  vs.placed = [];
  npcBlockers.length = 0;
  for (const id of ["fence", "sal", "radio"] as const) {
    const a = AT[id],
      o = facObj(a.fac);
    if (!arrived(G.save, id) || !o) continue;
    const rig = rigOf(id);
    o.updateMatrixWorld(true);
    const at = o.localToWorld(new THREE.Vector3(a.local[0], 0, a.local[1]));
    at.y = 0;
    const walking = vs.arrival?.id === id;
    if (!walking) {
      rig.root.position.copy(at);
      rig.root.rotation.y = o.rotation.y;
    }
    const p: Placed = { id, rig, free: false, at: walking ? rig.root.position.clone() : at, yaw: o.rotation.y };
    vs.placed.push(p);
    if (walking && vs.arrival) vs.arrival.who = p; // walking in: poseNpcs moves the rig along the path
    scene.add(rig.root);
  }
  // Uncle Barney: by the pod's landing spot while he's teaching you (he met you at the bottom of the hatch), back in
  // his armchair corner after (its starter station opens his dialogue)
  const teaching = qs(G.save).tutorial === "on",
    rig = rigOf("barney");
  const spot = teaching ? CAST_SPOTS.teaching : CAST_SPOTS.home,
    at = new THREE.Vector3(spot.x, 0, spot.z),
    yaw = spot.yaw;
  rig.root.position.copy(at);
  rig.root.rotation.y = yaw;
  vs.placed.push({ id: "barney", rig, free: teaching, at, yaw });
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

/** per render frame: idle, heads turned toward you when you're near */
export function poseNpcs(time: number, pp: THREE.Vector3) {
  if ((vs.workT -= 1 / 60) <= 0) {
    vs.workT = 0.5;
    vs.work = new Set(vs.placed.map((p) => p.id).filter(hasWork));
    vs.primary = guide(G.save, { scene: "home", pack: [], sellable: 1 }).npc ?? null;
  }
  if (vs.arrival) walkPose(time);
  for (const p of vs.placed) {
    // the cue's giver always wears the full mark, even with no new job to offer (a wager to place, a job to report)
    const m = markOf(p.id),
      show = vs.work.has(p.id) || p.id === vs.primary;
    if (show && m.parent !== p.rig.root.parent) p.rig.root.parent?.add(m);
    poseMark(m, p.rig.root, p.rig.sockets.head, show, p.id === vs.primary, time);
  }
  for (const p of vs.placed) {
    if (vs.arrival?.id === p.id && vs.arrival.t < vs.arrival.walk) continue; // walking in (walkPose)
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
  const a = vs.arrival!,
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
/** per sim step at home: say a milestone line once when you walk near, fade the bubble */
export function stepNpcs(dt: number, pp: THREE.Vector3, busy: boolean) {
  // busy = a panel is open: no bubble over it
  if ((vs.bubble && (vs.bubbleT -= dt) <= 0) || busy) {
    vs.bubble?.remove();
    vs.bubble = null;
    vs.bubbleFor = null;
  }
  if (busy || vs.bubble) return;
  const s = qs(G.save);
  for (const p of vs.placed) {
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

export const setExtras = (e: Extras) => {
  vs.extras = e;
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
  return dialogueHtml(id, G.save, { lines, you, extra: vs.extras[id]?.(), foot });
}
export function openNpc(id: NpcId, lines?: string[], you?: string) {
  vs.api?.show(npcPanel(id, lines, you), "npc v6");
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
  vs.api?.show(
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
/** a wager Sal judged as won counts for "A Hedge Is Not a Betrayal" (once per raid it rode on) */
export function checkWagerWin() {
  const w = (G.save as { econ?: { lastWager?: { won: boolean; raid: string } | null } }).econ?.lastWager,
    s = qs(G.save);
  if (!w?.won || s.seen.includes(`wager:${w.raid}`)) return;
  s.seen.push(`wager:${w.raid}`);
  questEvent(G.save, { t: "act", act: "wagerwin" });
  save(G.save);
}
/** the job log (J in the vault; also the menu bar's Jobs tab beside the pack): its Jobs or Notes page, as a plate */
export function openQuestLog(part: "jobs" | "notes" = "jobs") {
  const ctx = { scene: "home" as const, pack: [], sellable: 1 };
  const body = part === "jobs" ? jobLogHtml(G.save, { ctx }) : notesLogHtml(G.save);
  vs.api?.show(`<div class="scrim"></div><div class="ui-ref">${body}</div>`, "qlog v6");
  const el = document.querySelector<HTMLElement>(".panel.qlog");
  if (el) el.dataset.part = part;
  menuOpened(part);
}
/** a dialogue or quest-log button. Returns true when handled. */
export function questAct(a: string): boolean {
  const [k, verb, id] = a.split(":");
  if (k === "npc" && verb === "chatter") {
    const list = qs(G.save).done.includes("dial_crate") ? [INVESTOR_HEADLINE, ...CHATTER] : CHATTER;
    openNpc("radio", chatterPages(list[vs.chat++ % list.length]));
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
  if (verb === "back") {
    openNpc(q.giver);
    return true;
  }
  if (verb === "turnin" && q.main && q.turnIn === "home") {
    vs.api?.show(handInPreviewHtml(G.save, q), "quest-preview");
    return true;
  }
  if (verb === "turnin" || (verb === "confirm" && q.main && q.turnIn === "home")) {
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
    vs.api?.refresh();
    vs.api?.money();
    const at = vs.placed.find((p) => p.id === q.giver)?.at ?? new THREE.Vector3(0, 0, -8);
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
  registerPadRoot("#ui > .panel:not(.raid)");
  // the tutorial ended or was skipped: Barney goes back to his armchair
  addEventListener("bv:tutorial", () => vs.api?.refresh());
  addEventListener("bv:tutorial-end", () => vs.api?.refresh());
  addJobLogRefresh(() => {
    const el = document.querySelector<HTMLElement>(".panel.qlog");
    if (G.scene === "bunker" && el) openQuestLog((el.dataset.part as "jobs" | "notes") ?? "jobs");
  });
  menuHooks.page = (t) => {
    if (G.scene === "raid") openPage(t);
    else openQuestLog(t);
  };
}
