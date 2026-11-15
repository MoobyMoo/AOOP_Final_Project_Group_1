// The NPCs in the vault (G1.5 row 40): where they stand, who you can talk to, their barks, and the job actions. The
// vault (home/bunker.ts) owns the room, the panels and the stations; this file places the cast in it:
//   the Fence        behind the teller window once it's built; until then by the blueprint desk, asking for one
//   Smuggler Sal     behind his corner desk once it's built; until then leaning on the departures board
//   the Radio Operator  at the radio desk (a facility: its blueprint is Sal's second job's reward); not before
// Each stands where you can walk up and press E. Barks: one line over the head when you come near, keyed to
// milestones, each said once (saved in quests.seen).
import * as THREE from "three";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { floatText, burst } from "../../fx";
import { accept, jobsOf, qs, questEvent, questOf, radioIn, track, type NpcId } from "../core/quests";
import { barneyPending } from "./tutorial";
import { payQuest } from "../core/settlement";
import { NPCS, BARKS, CHATTER, INVESTOR_HEADLINE, RESPONSES, SAL_COUNTS, npcRig } from "./npcs";
import { panelReady } from "./plants";
import { portrait } from "./portrait";
const npcFace = (id: NpcId) => { const img = portrait(id); return img ? `<img src="${img}" alt="">` : ""; };
import { dialogueHtml, esc, questLogHtml } from "./dialogue";
import { menuOpened, menuHooks, openPage } from "../ui/menubar";
import type { Station } from "../home/bunker";

type NpcRig = ReturnType<typeof npcRig>;
type Placed = { id: NpcId; rig: NpcRig; free: boolean; at: THREE.Vector3; yaw: number };
const rigs = new Map<NpcId, NpcRig>();
let placed: Placed[] = [];
/** free-standing NPCs block a circle on the floor (home/bunker.ts collide) */
export const npcBlockers: { x: number; z: number; r: number }[] = [];
export type VaultApi = { show(html: string, cls?: string): void; close(): void; refresh(): void; money(): void };
let api: VaultApi | null = null;
export const initVault = (a: VaultApi) => { api = a; };

/** where each NPC stands: behind their facility (local offset), or free-standing (world) */
const AT: Record<"fence" | "sal" | "radio", { fac: string; local: [number, number]; free?: { x: number; z: number; yaw: number } }> = {
  fence: { fac: "fence", local: [0, -0.55], free: { x: -6.4, z: -8.6, yaw: 0.5 } },
  sal: { fac: "sal", local: [0.1, -0.3], free: { x: 4.6, z: -10.2, yaw: -0.35 } },
  radio: { fac: "radio", local: [0, -0.45] },
};
const rigOf = (id: NpcId) => { let r = rigs.get(id); if (!r) { r = npcRig(id); rigs.set(id, r); } return r; };

/** place the cast for the current layout and add a talk station for each free-standing NPC (call after the stations
 *  are rebuilt). facObj = the built facility's object, or null */
export function syncNpcs(scene: THREE.Scene, facObj: (id: string) => THREE.Object3D | null, stations: Station[]) {
  for (const p of placed) p.rig.root.removeFromParent();
  placed = []; npcBlockers.length = 0;
  for (const id of ["fence", "sal", "radio"] as const) {
    const a = AT[id], o = facObj(a.fac);
    if (id === "radio" && !radioIn(G.save)) continue;
    const rig = rigOf(id);
    if (o) {
      o.updateMatrixWorld(true); const at = o.localToWorld(new THREE.Vector3(a.local[0], 0, a.local[1])); at.y = 0;
      rig.root.position.copy(at); rig.root.rotation.y = o.rotation.y; placed.push({ id, rig, free: false, at, yaw: o.rotation.y });
    } else if (a.free) {
      const at = new THREE.Vector3(a.free.x, 0, a.free.z);
      rig.root.position.copy(at); rig.root.rotation.y = a.free.yaw; placed.push({ id, rig, free: true, at, yaw: a.free.yaw });
      npcBlockers.push({ x: at.x, z: at.z, r: 0.45 });
      stations.push({ id: "talk", npc: id, x: at.x, z: at.z, label: `Talk to ${NPCS[id].name}`, rect: { x0: at.x - 0.4, x1: at.x + 0.4, z0: at.z - 0.4, z1: at.z + 0.4 } });
    } else continue;
    scene.add(rig.root);
  }
  // Uncle Barney: by the pod's landing spot while he's teaching you (he met you at the bottom of the hatch), back in his
  // armchair corner after (its starter station opens his dialogue)
  const teaching = qs(G.save).tutorial === "on", rig = rigOf("barney");
  const at = teaching ? new THREE.Vector3(2.1, 0, -7.1) : new THREE.Vector3(-14.1, 0, -10.6), yaw = teaching ? -0.7 : 0.55;
  rig.root.position.copy(at); rig.root.rotation.y = yaw; placed.push({ id: "barney", rig, free: teaching, at, yaw }); scene.add(rig.root);
  npcBlockers.push({ x: at.x, z: at.z, r: 0.45 });
  if (teaching) stations.push({ id: "talk", npc: "barney", x: at.x, z: at.z, label: "Talk to Uncle Barney", rect: { x0: at.x - 0.4, x1: at.x + 0.4, z0: at.z - 0.4, z1: at.z + 0.4 } });
}
// the tutorial ended or was skipped: Barney goes back to his armchair
addEventListener("bv:tutorial", () => api?.refresh());
addEventListener("bv:tutorial-end", () => api?.refresh());
/** scripted reactions by NPC (home/econ-ui.ts sets and clears them): up = head pitched up 0..1, act and its clock t (s) */
export const npcReact: Partial<Record<NpcId, { up: number; act: "none" | "wince" | "cheer"; t: number }>> = {};
const RQ = new THREE.Quaternion(), RX = new THREE.Vector3(1, 0, 0);
/** the "!" over someone with work for you (Duckov's quest-giver marker: shown while a job is on offer or ready) */
const marks = new Map<NpcId, THREE.Sprite>();
let markTex: THREE.CanvasTexture | null = null;
function markOf(id: NpcId) {
  let m = marks.get(id);
  if (!m) {
    if (!markTex) { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d")!; x.fillStyle = "#ff8a2a"; x.beginPath(); x.arc(32, 32, 26, 0, 7); x.fill(); x.strokeStyle = "#24201c"; x.lineWidth = 5; x.stroke(); x.fillStyle = "#fff8ec"; x.font = "900 42px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("!", 32, 35); markTex = new THREE.CanvasTexture(c); markTex.colorSpace = THREE.SRGBColorSpace; }
    m = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex, depthTest: false, toneMapped: false })); m.scale.setScalar(0.55); m.renderOrder = 20; marks.set(id, m);
  }
  return m;
}
const hasWork = (id: NpcId) => id === "barney" ? qs(G.save).tutorial === "on" || barneyPending().length > 0 : jobsOf(G.save, id).some((j) => j.st === "available" || j.st === "ready");
let workT = 0, work = new Set<NpcId>();
/** per render frame: idle, heads turned toward you when you're near */
export function poseNpcs(time: number, pp: THREE.Vector3) {
  if ((workT -= 1 / 60) <= 0) { workT = 0.5; work = new Set(placed.map((p) => p.id).filter(hasWork)); }
  for (const p of placed) { const m = markOf(p.id); if (work.has(p.id)) { if (m.parent !== p.rig.root.parent) p.rig.root.parent?.add(m); m.visible = true; p.rig.sockets.head.getWorldPosition(m.position); m.position.y += 0.75 + Math.sin(time * 3) * 0.06; } else m.visible = false; }
  for (const p of placed) {
    const d = Math.hypot(pp.x - p.at.x, pp.z - p.at.z), look = Math.atan2(pp.x - p.at.x, pp.z - p.at.z);
    const dy = Math.atan2(Math.sin(look - p.yaw), Math.cos(look - p.yaw)), face = d < 7 ? p.yaw + THREE.MathUtils.clamp(dy, -1.2, 1.2) : p.yaw;
    const r = npcReact[p.id];
    if (!r) { p.rig.pose({ time: time + p.id.length * 1.7, speed: 0, moveYaw: p.yaw, faceYaw: face, action: "idle", actionT: 0, armed: "none", flash: 0 }); p.rig.root.position.y = 0; continue; }
    // a scripted reaction (home/econ-ui.ts: the Fence at Double or Nothing): facing front, the head following `up`,
    // a wince (the rig's hurt clip and brows) or a cheer (two hops, head thrown back)
    const wince = r.act === "wince" && r.t < 0.9, cheer = r.act === "cheer" && r.t < 1.1;
    p.rig.pose({ time: time + p.id.length * 1.7, speed: 0, moveYaw: p.yaw, faceYaw: p.yaw, action: wince ? "hurt" : "idle", actionT: wince ? r.t / 0.9 : 0, armed: "none", flash: 0 });
    const up = THREE.MathUtils.clamp(r.up + (cheer ? 0.6 * Math.sin(Math.min(1, r.t / 0.25) * Math.PI / 2) : 0) - (r.act === "wince" ? 0.25 * Math.min(1, r.t / 0.3) : 0), -0.4, 1);
    const neck = p.rig.root.getObjectByName("neck"), head = p.rig.root.getObjectByName("head");
    if (neck && head) { neck.quaternion.multiply(RQ.setFromAxisAngle(RX, -0.35 * up)); head.quaternion.multiply(RQ.setFromAxisAngle(RX, -0.3 * up)); }
    p.rig.root.position.y = cheer ? 0.14 * Math.abs(Math.sin(r.t * Math.PI * 2 / 0.55)) * (1 - r.t / 1.1) : 0;
  }
  placeBubble();
}

// ---------------------------------------------------------------- barks
let bubble: HTMLDivElement | null = null, bubbleFor: Placed | null = null, bubbleT = 0;
const proj = new THREE.Vector3();
/** what a bark must never cover (council fix round B, v04: Sal's bark sat on the stash and banana count): the vault
 *  HUD, the job tracker, build mode's panels, the tutorial card and the income and build floaters, each grown by 16 px */
const RESERVE = ".home-top .place, .home-chips, .q3-track.home, .bld3-cat, .bld3-hud, .bld3-keys, .home-hint, .home-tip, .tut3.on, .floater, .curtain3";
const MARGIN = 16;
function placeBubble() {
  if (!bubble || !bubbleFor) return;
  bubbleFor.rig.sockets.head.getWorldPosition(proj); proj.y += 0.75; proj.project(G.stage.camera);
  const ax = (proj.x * 0.5 + 0.5) * innerWidth, ay = (-proj.y * 0.5 + 0.5) * innerHeight, w = bubble.offsetWidth, h = bubble.offsetHeight + 10; // + the tail
  const keep: DOMRect[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(RESERVE)) { const r = el.getBoundingClientRect(); if (r.width && r.height && getComputedStyle(el).opacity !== "0") keep.push(r); }
  const clampX = (x: number) => Math.min(Math.max(x, MARGIN), innerWidth - w - MARGIN), clampY = (y: number) => Math.min(Math.max(y, MARGIN), innerHeight - h - MARGIN);
  const cover = (x: number, y: number) => { let o = 0; for (const r of keep) { const ox = Math.min(x + w, r.right + MARGIN) - Math.max(x, r.left - MARGIN), oy = Math.min(y + h, r.bottom + MARGIN) - Math.max(y, r.top - MARGIN); if (ox > 0 && oy > 0) o += ox * oy; } return o; };
  // over the speaker if that is clear; else stepped away from whatever it would cover: below it first (away from the
  // top HUD), then beside it, then above; the clearest spot wins
  const x0 = clampX(ax - w / 2), y0 = clampY(ay - h), tries: [number, number][] = [[x0, y0]];
  for (const r of keep) tries.push([x0, r.bottom + MARGIN], [r.left - MARGIN - w, y0], [r.right + MARGIN, y0], [x0, r.top - MARGIN - h], [r.left - MARGIN - w, r.bottom + MARGIN]);
  let best = tries[0], bestO = Infinity;
  for (const [tx, ty] of tries) { const x = clampX(tx), y = clampY(ty), o = cover(x, y); if (o < bestO - 1) { bestO = o; best = [x, y]; } if (o === 0) break; }
  const t = `translate(${best[0].toFixed(0)}px,${best[1].toFixed(0)}px)`;
  bubble.style.transform = t; bubble.style.setProperty("--t", t);
  bubble.classList.toggle("moved", Math.hypot(best[0] - (ax - w / 2), best[1] - (ay - h)) > 24); // the tail only points when it sits over the speaker
}
export function bark(p: Placed, text: string) {
  bubble?.remove(); bubble = document.createElement("div"); bubble.className = "npc3-bark"; bubble.innerHTML = `<b>${esc(NPCS[p.id].name)}</b>${esc(text)}`;
  document.getElementById("ui")?.appendChild(bubble); bubbleFor = p; bubbleT = 4; placeBubble();
}
/** per sim step at home: say a milestone line once when you walk near, fade the bubble */
export function stepNpcs(dt: number, pp: THREE.Vector3, busy: boolean) { // busy = a panel is open: no bubble over it
  if (bubble && (bubbleT -= dt) <= 0 || busy) { bubble?.remove(); bubble = null; bubbleFor = null; }
  if (busy || bubble) return;
  const s = qs(G.save);
  for (const p of placed) {
    if (Math.hypot(pp.x - p.at.x, pp.z - p.at.z) > 4.2) continue;
    const b = BARKS[p.id].find((l) => !s.seen.includes(`bark:${l.id}`) && l.when(G.save));
    if (!b) continue;
    s.seen.push(`bark:${b.id}`); save(G.save); bark(p, b.text); sfx("ui"); return;
  }
}
export const clearBarks = () => { bubble?.remove(); bubble = null; bubbleFor = null; };

// ---------------------------------------------------------------- dialogue and job actions
let chat = 0;
/** the extra rows under an NPC's jobs (the vault fills in Sal's shop and the Fence's counter) */
export type Extras = Partial<Record<NpcId, () => string>>;
let extras: Extras = {};
export const setExtras = (e: Extras) => { extras = e; };
export function npcPanel(id: NpcId, lines?: string[], you?: string) {
  const s = qs(G.save);
  // Follow the Crate: the crate's home and its label read, Dial's hand-in lines point you at the armchair
  if (!lines && id === "radio" && panelReady()) lines = questOf("dial_crate")!.almost;
  // Sal's first line after Barney hands you over: the ferry manifest, quoted back at you (said once)
  if (!lines && id === "sal" && s.tutorial !== "on" && !s.seen.includes("line:sal-counts")) { lines = [SAL_COUNTS]; s.seen.push("line:sal-counts"); save(G.save); }
  // the Businessman's own lines, each a button once (the bible: his voice in the dialogue panel)
  const says = RESPONSES.filter((r) => r.npc === id && !s.seen.includes(`say:${r.id}`) && r.when(G.save)).map((r) => `<button class="ghost say3" data-a="say:${r.id}">“${esc(r.you)}”</button>`);
  const foot = [...says, ...(id === "radio" ? [`<button class="ghost" data-a="npc:chatter">Any chatter?</button>`] : [])];
  return dialogueHtml(id, G.save, { lines, you, extra: extras[id]?.(), foot: foot.length ? `<div class="actions">${foot.join("")}</div>` : "" });
}
export function openNpc(id: NpcId, lines?: string[], you?: string) { api?.show(npcPanel(id, lines, you), "npc"); }

// ---------------------------------------------------------------- story beats that wait their turn
const queue: (() => void)[] = [];
export const queueStory = (f: () => void) => { queue.push(f); };
/** run the next waiting beat (home/bunker.ts, when no panel is open). True if one ran */
export function runStoryQueue() { const f = queue.shift(); if (!f) return false; f(); return true; }
/** the demo's last beat (the story bible): Dial's investor headline, once "Follow the Crate" is done */
export function showHeadline() {
  const s = qs(G.save); if (!s.seen.includes("line:investor")) { s.seen.push("line:investor"); save(G.save); }
  api?.show(`<header><h2>Dial</h2><small>Mainland news</small></header>
    <div class="npc3"><span class="npc3-face">${npcFace("radio")}</span><div class="npc3-lines"><p>${esc(INVESTOR_HEADLINE)}</p></div></div>
    <div class="hl3"><span class="hl3-tag">📻 Breaking</span><b>An investor has been asking after a certain exile.</b><small>Initials only.</small></div>
    <p class="q3-dim hl3-end">That's where the demo's story stops. The island doesn't.</p>`, "npc headline");
  sfx("notice");
}
/** after a sale at the Fence: a total that ends in 3 makes him flinch (said once) */
export function afterSale(total: number) {
  if (total % 10 === 3) barkById("fence", "fence-three");
}
export function barkById(id: NpcId, bid: string) {
  const s = qs(G.save), b = BARKS[id].find((l) => l.id === bid), p = placed.find((q) => q.id === id);
  if (!b || !p || s.seen.includes(`bark:${bid}`)) return;
  s.seen.push(`bark:${bid}`); save(G.save); bark(p, b.text);
}
/** a wager Sal judged as won counts for "A Hedge Is Not a Betrayal" (once per raid it rode on) */
export function checkWagerWin() {
  const w = (G.save as { econ?: { lastWager?: { won: boolean; raid: string } | null } }).econ?.lastWager, s = qs(G.save);
  if (!w?.won || s.seen.includes(`wager:${w.raid}`)) return;
  s.seen.push(`wager:${w.raid}`); questEvent(G.save, { t: "act", act: "wagerwin" }); save(G.save);
}
/** the job log (Tab or J): the menu bar's Jobs or Notes page, as a vault plate */
export function openQuestLog(part: "jobs" | "notes" = "jobs") {
  api?.show(`<header><h2>${part === "jobs" ? "Jobs" : "Notes"}</h2><small>Tab or J</small></header>${questLogHtml(G.save, { part })}`, "qlog");
  const el = document.querySelector<HTMLElement>(".panel.qlog"); if (el) el.dataset.part = part;
  menuOpened(part);
}
menuHooks.page = (t) => { if (G.scene === "raid") openPage(t); else openQuestLog(t); };
/** a dialogue or quest-log button. Returns true when handled. */
export function questAct(a: string): boolean {
  const [k, verb, id] = a.split(":");
  if (k === "npc" && verb === "chatter") { const list = qs(G.save).done.includes("dial_crate") ? [INVESTOR_HEADLINE, ...CHATTER] : CHATTER; const line = list[chat++ % list.length]; openNpc("radio", [line]); sfx("ui"); return true; }
  if (k === "say") { const r = RESPONSES.find((q) => q.id === verb); if (!r) return true; const s = qs(G.save); if (!s.seen.includes(`say:${r.id}`)) { s.seen.push(`say:${r.id}`); save(G.save); } sfx("ui"); openNpc(r.npc, r.reply, r.you); return true; }
  if (k !== "q") return false;
  const q = questOf(id); if (!q) return true;
  const log = !!document.querySelector(".panel.qlog");
  if (verb === "accept") {
    if (accept(G.save, id)) { save(G.save); sfx("buy"); floatText(`Job: ${q.title}`, new THREE.Vector3(0, 2.6, -8), "#fff3c4", 24); }
    else sfx("nope");
    openNpc(q.giver); return true;
  }
  if (verb === "track") { track(G.save, id); save(G.save); sfx("ui"); if (log) openQuestLog((document.querySelector<HTMLElement>(".panel.qlog")?.dataset.part as "jobs" | "notes") ?? "jobs"); else openNpc(q.giver); return true; }
  if (verb === "turnin") {
    let paid: ReturnType<typeof payQuest> = null;
    try { paid = payQuest(G.save, id); } catch (e) { console.error("job payout refused", e); }
    if (!paid) { sfx("nope"); openNpc(q.giver); return true; }
    Object.assign(G.save, paid.save); save(G.save);
    sfx("rare"); G.stage.trauma = 0.25; api?.refresh(); api?.money();
    const at = placed.find((p) => p.id === q.giver)?.at ?? new THREE.Vector3(0, 0, -8);
    burst(at.clone().setY(1.6), 22, "#ffd84a", 1);
    floatText(`${q.title}: done!${paid.record.money ? ` +🍌 ${paid.record.money}` : ""}`, at.clone().setY(2.8), "#ffd84a", 28);
    openNpc(q.giver, q.done); return true;
  }
  return true;
}
