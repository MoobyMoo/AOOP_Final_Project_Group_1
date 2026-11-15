// The story bible's vault plants (research/story/STORY_BIBLE.md section 8 "Props and easter eggs"; the models Fable will
// make are listed in research/story/PLANT_MODELS.md). Until they land these are plain stand-ins, built from the same
// bright materials as the rest of the vault, each with its hover label:
//   the wall panel    a panel a shade newer than the rest, behind Barney's armchair, from the first minute. It does
//                     nothing until "Follow the Crate"; then E opens it on twenty years of dated crates (the filing)
//   the coat hooks    by the Banana Express: a hook and a stamped tag for every exile (Sal's has a luggage label)
//   Sal's newspaper   on his desk once it's built
//   the bottle rack   in Barney's corner after "Bottle Post"
import * as THREE from "three";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { mat } from "../render/shading";
import { burst } from "../../fx";
import { qs, questEvent, questOf, taskProgress, unlocked } from "../core/quests";
import { payQuest } from "../core/settlement";
import type { Station } from "../home/bunker";

const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number, parent: THREE.Object3D) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
};
const label = (text: string, w = 128, h = 48, bg = "#e8dcc0", fg = "#2a2018") => {
  const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!;
  x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = `700 ${Math.round(h * 0.5)}px "IBM Plex Mono", monospace`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(text, w / 2, h / 2 + 1);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
};

// ---------------------------------------------------------------- the panel and the filing behind it
/** where it is: the back wall (z = -12.5) behind the armchair (cells x -16..-15) */
export const PANEL_AT = { x: -15.5, z: -12.5 };
let panelRoot: THREE.Group | null = null, door: THREE.Object3D | null = null, filing: THREE.Group | null = null;
function buildPanel(): THREE.Group {
  const g = new THREE.Group(); g.name = "plant_wall_panel"; g.position.set(PANEL_AT.x, 0, PANEL_AT.z);
  // a shallow cabinet set into the wall, its front a panel one shade newer than the rest of the wainscot
  box(1.7, 2.5, 0.06, "#1c2a22", 0, 1.35, 0.03, g);                                  // back of the recess
  for (const x of [-0.82, 0.82]) box(0.06, 2.5, 0.32, "#2a3a2e", x, 1.35, 0.16, g); // sides
  box(1.7, 0.06, 0.32, "#2a3a2e", 0, 2.6, 0.16, g); box(1.7, 0.06, 0.32, "#2a3a2e", 0, 0.1, 0.16, g);
  filing = new THREE.Group(); filing.name = "plant_filing"; g.add(filing);
  // twenty years of crates, each dated, each untouched (stacked three deep in the recess)
  let week = 1040; // twenty years of Thursdays
  for (let row = 0; row < 4; row++) for (let col = 0; col < 3; col++) {
    const y = 0.32 + row * 0.56, x = -0.5 + col * 0.5;
    box(0.44, 0.48, 0.24, ["#8a6a42", "#7a5a36", "#957444"][(row + col) % 3], x, y, 0.16, filing);
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1), label(`No.${week}`, 96, 32)); week -= 87; tag.position.set(x, y + 0.06, 0.285); filing.add(tag);
  }
  // the door: the off-colour panel, hinged on its left edge
  const hinge = new THREE.Group(); hinge.position.set(-0.84, 0, 0.33); g.add(hinge); door = hinge;
  const leaf = box(1.68, 2.48, 0.05, "#3f6a50", 0.84, 1.35, 0, hinge);              // a shade greener and cleaner than its neighbours
  leaf.name = "plant_panel_leaf";
  box(1.5, 0.04, 0.02, "#c29a5b", 0.84, 2.5, 0.03, hinge); box(1.5, 0.04, 0.02, "#c29a5b", 0.84, 0.2, 0.03, hinge);
  return g;
}
const opened = () => qs(G.save).done.includes("dial_crate") || unlocked(G.save, "codex:trust");
/** the scripted step of "Follow the Crate" is waiting: the crate is home and its label read */
export function panelReady() {
  const q = questOf("dial_crate")!, s = qs(G.save);
  return s.active.includes(q.id) && taskProgress(G.save, q, 0).ok && taskProgress(G.save, q, 1).ok && !taskProgress(G.save, q, 2).ok;
}

// ---------------------------------------------------------------- the other stand-ins and their hover labels
export const LOOKS: { id: string; label: string }[] = [
  { id: "hooks", label: "Sal says he lost his tag at cards. Yesterday he said a fish took it." },
  { id: "paper", label: "This week's mainland paper. On an island with no post. Sal says he found it in a tree." },
  { id: "rack", label: "Barney's empties. He says it's a hobby." },
];
let hooks: THREE.Group | null = null, paper: THREE.Object3D | null = null, rack: THREE.Group | null = null;
function buildHooks() {
  const g = new THREE.Group(); g.name = "plant_coat_hooks"; g.position.set(-2.05, 0, -12.46);
  box(1.0, 0.08, 0.05, "#7a5434", 0, 1.75, 0.02, g);
  const tags = ["0001", "0388", "0412", "----", "LUG"];
  tags.forEach((t, i) => {
    const x = -0.4 + i * 0.2; box(0.03, 0.03, 0.1, "#c29a5b", x, 1.7, 0.08, g);
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.16, i === 4 ? 0.12 : 0.09), label(t, 96, 48, i === 4 ? "#d8b878" : "#c9ccd6"));
    tag.position.set(x, 1.58 - (i === 3 ? 0.02 : 0), 0.13); tag.rotation.z = (i % 2 ? 0.08 : -0.06); g.add(tag);
    if (i === 3) { const drip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), new THREE.MeshStandardMaterial({ color: "#9fd0ff", transparent: true, opacity: 0.7 })); drip.position.set(x, 1.5, 0.13); g.add(drip); } // yours, still wet
  });
  return g;
}
function buildRack() {
  const g = new THREE.Group(); g.name = "plant_bottle_rack"; g.position.set(-14.55, 0, -12.15);
  box(0.9, 0.05, 0.22, "#6a482c", 0, 0.62, 0, g); box(0.9, 0.05, 0.22, "#6a482c", 0, 0.12, 0, g);
  for (const x of [-0.42, 0.42]) box(0.04, 0.6, 0.2, "#5e3f26", x, 0.38, 0, g);
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 10), new THREE.MeshStandardMaterial({ color: "#5aa070", transparent: true, opacity: 0.75, roughness: 0.15 }));
    b.position.set(-0.32 + i * 0.16, 0.81, 0); g.add(b);
    const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.05, 6), mat("#b8935a")); cork.position.set(b.position.x, 1.0, 0); g.add(cork);
  }
  const string = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat("#e8dcc0")); string.position.set(0.28, 0.21, 0); g.add(string);
  return g;
}
/** build or update the plants for the current vault (home/bunker.ts sync, after the cast). facObj = a built facility */
export function syncPlants(scene: THREE.Scene, facObj: (id: string) => THREE.Object3D | null, stations: Station[]) {
  if (!panelRoot) { panelRoot = buildPanel(); scene.add(panelRoot); }
  if (door) door.rotation.y = opened() ? -1.9 : 0;
  if (filing) filing.visible = opened();
  hooks ??= buildHooks(); if (!hooks.parent) scene.add(hooks);
  stations.push({ id: "look", x: -2.05, z: -11.7, label: LOOKS[0].label, rect: { x0: -2.45, x1: -1.65, z0: -12.3, z1: -10.4 } }); // standing in front of the hooks beats the pod's prompt
  // Sal's paper rides on his desk once it's built
  const desk = facObj("sal");
  if (desk) {
    paper ??= (() => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.3), label("MAINLAND", 128, 96, "#efe8d8")); p.name = "plant_newspaper"; p.rotation.y = 0.3; return p; })();
    desk.updateMatrixWorld(true); const at = desk.localToWorld(new THREE.Vector3(-0.8, 0.82, 0.25)); paper.position.copy(at); paper.rotation.y = desk.rotation.y + 0.3; if (!paper.parent) scene.add(paper);
    stations.push({ id: "look", x: at.x, z: at.z, label: LOOKS[1].label, rect: { x0: at.x - 0.25, x1: at.x + 0.25, z0: at.z - 0.25, z1: at.z + 0.25 } });
  } else paper?.removeFromParent();
  if (unlocked(G.save, "prop:bottlerack")) {
    rack ??= buildRack(); if (!rack.parent) scene.add(rack);
    stations.push({ id: "look", x: -14.55, z: -12.0, label: LOOKS[2].label, rect: { x0: -15.0, x1: -14.1, z0: -12.3, z1: -11.95 } });
  } else rack?.removeFromParent();
}

// ---------------------------------------------------------------- the scene: E on the panel
type Cam = { w: number; focus: THREE.Vector3; dist: number; pitch: number; yaw: number | null };
let playing = false;
export const panelPlaying = () => playing;
/** open the panel (the scripted last step of "Follow the Crate"): it swings, the camera goes in over the dated crates and
 *  pulls back to Barney in his chair; the job pays itself (80 bananas, a shelf of stash, the Trust page, the ninth tip).
 *  done(lines) gets Barney's lines for his dialogue */
export function playPanel(cam: Cam, done: (lines: string[]) => void) {
  if (playing || !panelReady() || !door || !filing) return false;
  playing = true; sfx("door"); filing.visible = true;
  const t0 = performance.now(), focus = new THREE.Vector3(PANEL_AT.x, 1.3, PANEL_AT.z + 0.4), back = new THREE.Vector3(-14.2, 0.6, -10.6);
  const tick = () => {
    const t = (performance.now() - t0) / 1000;
    door!.rotation.y = -1.9 * Math.min(1, t / 0.9) ** 0.7;
    if (t < 4.2) { cam.w = Math.min(1, t / 0.8); cam.focus.copy(t < 2.6 ? focus : focus.clone().lerp(back, Math.min(1, (t - 2.6) / 1.4))); cam.dist = t < 2.6 ? 5.5 : 5.5 + (t - 2.6) * 7; cam.pitch = 24 + Math.max(0, t - 2.6) * 10; cam.yaw = null; requestAnimationFrame(tick); return; }
    cam.w = 0; playing = false;
    // the step is done: credit it, read the Trust page into Notes, and pay the job once
    questEvent(G.save, { t: "act", act: "panel" }); questEvent(G.save, { t: "note", note: "note_trust_page" });
    let paid: ReturnType<typeof payQuest> = null;
    try { paid = payQuest(G.save, "dial_crate"); } catch (e) { console.error("Follow the Crate payout refused", e); }
    if (paid) { Object.assign(G.save, paid.save); burst(focus.clone(), 26, "#ffd84a", 1); sfx("rare"); }
    save(G.save);
    done(questOf("dial_crate")!.done);
  };
  requestAnimationFrame(tick);
  return true;
}
