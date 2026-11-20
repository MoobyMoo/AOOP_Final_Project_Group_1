// The story bible's vault plants (research/story/STORY_BIBLE.md section 8 "Props and easter eggs"). The models are the
// vault kit's (Fable; tools/blender/build/vault_story.py -> public/models/build/vault.glb, listed in
// research/story/PLANT_MODELS.md), dressed here; the text on them is drawn onto their `*_label` quads:
//   the wall panel    wall_panel_newer: a panel a shade newer than the rest, behind Barney's armchair, from the first
//                     minute. It does nothing until "Follow the Crate"; then E swings panel_leaf open on twenty years
//                     of dated crates (twelve filing_crate, each with its week on filing_label)
//   the coat hooks    wall_coat_hooks, by the Banana Express: a hook and a stamped tag for every exile (Sal's is a
//                     luggage label)
//   Sal's newspaper   prop_newspaper, on his desk once he moves in (it lands with the desk)
//   the bottle rack   fac_bottle_rack, in Barney's corner after "Bottle Post"
// If the kit did not load, each falls back to a plain stand-in so the story still plays.
import * as THREE from "three";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { mat } from "../render/shading";
import { burst } from "../../fx";
import { qs, questEvent, questOf, taskProgress, unlocked } from "../core/quests";
import { payQuest } from "../core/settlement";
import type { Station } from "../home/bunker-state";
import { vaultModel } from "../home/vaultkit";
import { labelMat, setLabel, typed, MONO } from "./labels";

const box = (
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  parent: THREE.Object3D,
) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
};
/** a kit model, or null (with a warning) if the kit is not there */
const kit = (name: string): THREE.Group | null => {
  try {
    return vaultModel(name);
  } catch (e) {
    console.warn(`story plant ${name}: vault kit missing, stand-in`, e);
    return null;
  }
};

// ---------------------------------------------------------------- the panel and the filing behind it
/** where it is: the back wall (z = -12.5) behind the armchair (cells x -16..-15) */
const PANEL_AT = { x: -15.5, z: -12.5 };
/** the leaf's swing when the filing is open (radians about its hinge, on its left edge) */
const PANEL_OPEN = -1.62; // stops short of the armchair and the floor line (Fable, plants pass)
/** where the twelve crates stand inside: three across, on the recess's four shelves (vault_story.py SHELF) */
const CRATE_X = [-0.5, 0, 0.5],
  SHELF_Y = [0.08, 0.64, 1.2, 1.76],
  CRATE_Z = 0.16;
let panelRoot: THREE.Group | null = null,
  door: THREE.Object3D | null = null,
  filing: THREE.Group | null = null;
function buildPanel(): THREE.Group {
  const g = new THREE.Group();
  g.name = "plant_wall_panel";
  g.position.set(PANEL_AT.x, 0, PANEL_AT.z);
  filing = new THREE.Group();
  filing.name = "plant_filing";
  g.add(filing);
  const m = kit("wall_panel_newer"),
    leaf = m?.getObjectByName("panel_leaf");
  let week = 1040; // twenty years of Thursdays
  const dated = () => {
    const m = labelMat(192, 64, "#f2ead8", typed(`No.${week}`, "#2a2018", MONO, 0.56));
    week -= 87;
    return m;
  };
  if (m && leaf) {
    g.add(m);
    door = leaf;
    // twenty years of crates, each dated, each untouched
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 3; col++) {
        const c = kit("filing_crate");
        if (!c) continue;
        c.position.set(CRATE_X[col], SHELF_Y[row], CRATE_Z);
        c.rotation.y = ((((row * 3 + col) * 37) % 5) - 2) * 0.012;
        setLabel(c, "filing_label", dated());
        filing.add(c);
      }
    return g;
  }
  // the stand-in: a shallow cabinet set into the wall, its front a panel one shade newer than the rest of the wainscot
  box(1.7, 2.5, 0.06, "#1c2a22", 0, 1.35, 0.03, g); // back of the recess
  for (const x of [-0.82, 0.82]) box(0.06, 2.5, 0.32, "#2a3a2e", x, 1.35, 0.16, g); // sides
  box(1.7, 0.06, 0.32, "#2a3a2e", 0, 2.6, 0.16, g);
  box(1.7, 0.06, 0.32, "#2a3a2e", 0, 0.1, 0.16, g);
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 3; col++) {
      const y = 0.32 + row * 0.56,
        x = CRATE_X[col];
      box(0.44, 0.48, 0.24, ["#8a6a42", "#7a5a36", "#957444"][(row + col) % 3], x, y, CRATE_Z, filing);
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1), dated());
      tag.position.set(x, y + 0.06, 0.285);
      filing.add(tag);
    }
  const hinge = new THREE.Group();
  hinge.position.set(-0.84, 0, 0.33);
  g.add(hinge);
  door = hinge; // the door, hinged on its left edge
  box(1.68, 2.48, 0.05, "#3f6a50", 0.84, 1.35, 0, hinge).name = "plant_panel_leaf";
  box(1.5, 0.04, 0.02, "#c29a5b", 0.84, 2.5, 0.03, hinge);
  box(1.5, 0.04, 0.02, "#c29a5b", 0.84, 0.2, 0.03, hinge);
  return g;
}
const opened = () => qs(G.save).done.includes("dial_crate") || unlocked(G.save, "codex:trust");
/** the scripted step of "Follow the Crate" is waiting: the crate is home and its label read */
export function panelReady() {
  const q = questOf("dial_crate")!,
    s = qs(G.save);
  return (
    s.active.includes(q.id) &&
    taskProgress(G.save, q, 0).ok &&
    taskProgress(G.save, q, 1).ok &&
    !taskProgress(G.save, q, 2).ok
  );
}

// ---------------------------------------------------------------- the other stand-ins and their hover labels
const LOOKS: { id: string; label: string }[] = [
  { id: "hooks", label: "Sal says he lost his tag at cards. Yesterday he said a fish took it." },
  { id: "paper", label: "This week's mainland paper. On an island with no post. Sal says he found it in a tree." },
  { id: "rack", label: "Barney's empties. He says it's a hobby." },
];
let hooks: THREE.Group | null = null,
  paper: THREE.Object3D | null = null,
  rack: THREE.Group | null = null;
/** the hooks hang on the back wall between the blueprint desk and the Banana Express; the rack stands against it just
 *  east of the panel (clear of the leaf and the armchair's side table) */
const HOOKS_AT = { x: -2.05, z: -12.5 },
  RACK_AT = { x: -14.17, z: -12.38 };
function buildHooks() {
  const g = new THREE.Group();
  g.name = "plant_coat_hooks";
  g.position.set(HOOKS_AT.x, 0, HOOKS_AT.z);
  const m = kit("wall_coat_hooks");
  if (m) {
    g.add(m);
    // three stamped steel tags: Barney, the Fence, Dial. Yours is blank and still wet. Sal's is a luggage label: two
    // printed rules and a name in pencil, where everyone else has a number
    ["0001", "0388", "0412"].forEach((t, i) =>
      setLabel(m, `tag_${i}_label`, labelMat(128, 60, "#c3c8d2", typed(t, "#4a5160", MONO, 0.62))),
    );
    const blank = m.getObjectByName("tag_3_label");
    if (blank) blank.visible = false;
    setLabel(
      m,
      "tag_4_label",
      labelMat(168, 60, "#d6bd8c", (x, w, h) => {
        x.strokeStyle = "#9c7a4a";
        x.lineWidth = 2;
        for (const y of [0.42, 0.8]) {
          x.beginPath();
          x.moveTo(w * 0.2, h * y);
          x.lineTo(w * 0.94, h * y);
          x.stroke();
        }
        x.fillStyle = "#9c7a4a";
        x.font = '700 11px "IBM Plex Mono", monospace';
        x.textAlign = "left";
        x.fillText("NAME", w * 0.03, h * 0.3);
        x.fillText("VIA", w * 0.03, h * 0.68);
        x.fillStyle = "#5a5148";
        x.font = "italic 600 22px Georgia, serif";
        x.fillText("S.", w * 0.3, h * 0.24);
      }),
    );
    return g;
  }
  box(1.0, 0.08, 0.05, "#7a5434", 0, 1.75, 0.06, g);
  ["0001", "0388", "0412", "----", "LUG"].forEach((t, i) => {
    const x = -0.4 + i * 0.2;
    box(0.03, 0.03, 0.1, "#c29a5b", x, 1.7, 0.12, g);
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, i === 4 ? 0.12 : 0.09),
      labelMat(96, 48, i === 4 ? "#d8b878" : "#c9ccd6", typed(t, "#2a2018", MONO)),
    );
    tag.position.set(x, 1.58 - (i === 3 ? 0.02 : 0), 0.17);
    tag.rotation.z = i % 2 ? 0.08 : -0.06;
    g.add(tag);
  });
  return g;
}
function buildRack() {
  const g = new THREE.Group();
  g.name = "plant_bottle_rack";
  g.position.set(RACK_AT.x, 0, RACK_AT.z);
  const m = kit("fac_bottle_rack");
  if (m) {
    g.add(m);
    return g;
  }
  box(0.9, 0.05, 0.22, "#6a482c", 0, 0.62, 0, g);
  box(0.9, 0.05, 0.22, "#6a482c", 0, 0.12, 0, g);
  for (const x of [-0.42, 0.42]) box(0.04, 0.6, 0.2, "#5e3f26", x, 0.38, 0, g);
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 0.32, 10),
      new THREE.MeshStandardMaterial({ color: "#5aa070", transparent: true, opacity: 0.75, roughness: 0.15 }),
    );
    b.position.set(-0.32 + i * 0.16, 0.81, 0);
    g.add(b);
  }
  return g;
}
/** on Sal's desk, in the desk's space: the front left of the plank top (0.8 up), in front of his field radio */
const PAPER_AT = [-0.87, 0.802, 0.755] as const;
function buildPaper(): THREE.Object3D {
  const m = kit("prop_newspaper");
  if (m) {
    m.name = "plant_newspaper";
    setLabel(
      m,
      "newspaper_label",
      labelMat(512, 72, "#e9e2d0", typed("THE MAINLAND", "#2a2622", '700 %px Georgia, "Times New Roman", serif', 0.78)),
    );
    return m;
  }
  const p = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.02, 0.3),
    labelMat(128, 96, "#efe8d8", typed("MAINLAND", "#2a2018", MONO, 0.3)),
  );
  p.name = "plant_newspaper";
  return p;
}
/** build or update the plants for the current vault (home/bunker.ts sync, after the cast). facObj = a built facility */
export function syncPlants(scene: THREE.Scene, facObj: (id: string) => THREE.Object3D | null, stations: Station[]) {
  if (!panelRoot) {
    panelRoot = buildPanel();
    scene.add(panelRoot);
  }
  if (door) door.rotation.y = opened() ? PANEL_OPEN : 0;
  if (filing) filing.visible = opened();
  hooks ??= buildHooks();
  if (!hooks.parent) scene.add(hooks);
  stations.push({
    id: "look",
    x: HOOKS_AT.x,
    z: -11.7,
    label: LOOKS[0].label,
    rect: { x0: -2.45, x1: -1.65, z0: -12.3, z1: -10.4 },
  }); // standing in front of the hooks beats the pod's prompt
  // Sal's paper rides on his desk once he has moved in and the desk has landed (research/look/vault/PROGRESSION.md)
  const desk = facObj("sal");
  if (desk?.visible) {
    paper ??= buildPaper();
    desk.updateMatrixWorld(true);
    const at = desk.localToWorld(new THREE.Vector3(PAPER_AT[0], PAPER_AT[1], PAPER_AT[2]));
    paper.position.copy(at);
    paper.rotation.y = desk.rotation.y + 0.3;
    if (!paper.parent) scene.add(paper);
    stations.push({
      id: "look",
      x: at.x,
      z: at.z,
      label: LOOKS[1].label,
      rect: { x0: at.x - 0.25, x1: at.x + 0.25, z0: at.z - 0.25, z1: at.z + 0.25 },
    });
  } else paper?.removeFromParent();
  if (unlocked(G.save, "prop:bottlerack")) {
    rack ??= buildRack();
    if (!rack.parent) scene.add(rack);
    stations.push({
      id: "look",
      x: RACK_AT.x,
      z: -12.0,
      label: LOOKS[2].label,
      rect: { x0: RACK_AT.x - 0.45, x1: RACK_AT.x + 0.45, z0: -12.3, z1: -11.95 },
    });
  } else rack?.removeFromParent();
}

// ---------------------------------------------------------------- the scene: E on the panel
type Cam = { w: number; focus: THREE.Vector3; dist: number; pitch: number; yaw: number | null };
let playing = false;
export const panelPlaying = () => playing;
/** open the panel (the scripted last step of "Follow the Crate"): it swings, the camera goes in over the dated crates
 *  and pulls back to Barney in his chair; the job pays itself (80 bananas, a shelf of stash, the Trust page, the ninth
 *  tip). done(lines) gets Barney's lines for his dialogue */
export function playPanel(cam: Cam, done: (lines: string[]) => void) {
  if (playing || !panelReady() || !door || !filing) return false;
  playing = true;
  sfx("door");
  filing.visible = true;
  const t0 = performance.now(),
    focus = new THREE.Vector3(PANEL_AT.x, 1.3, PANEL_AT.z + 0.4),
    back = new THREE.Vector3(-14.2, 0.6, -10.6);
  const tick = () => {
    const t = (performance.now() - t0) / 1000;
    door!.rotation.y = PANEL_OPEN * Math.min(1, t / 0.9) ** 0.7;
    if (t < 4.2) {
      cam.w = Math.min(1, t / 0.8);
      cam.focus.copy(t < 2.6 ? focus : focus.clone().lerp(back, Math.min(1, (t - 2.6) / 1.4)));
      cam.dist = t < 2.6 ? 5.5 : 5.5 + (t - 2.6) * 7;
      cam.pitch = 24 + Math.max(0, t - 2.6) * 10;
      cam.yaw = null;
      requestAnimationFrame(tick);
      return;
    }
    cam.w = 0;
    playing = false;
    // the step is done: credit it, read the Trust page into Notes, and pay the job once
    questEvent(G.save, { t: "act", act: "panel" });
    questEvent(G.save, { t: "note", note: "note_trust_page" });
    let paid: ReturnType<typeof payQuest> = null;
    try {
      paid = payQuest(G.save, "dial_crate");
    } catch (e) {
      console.error("Follow the Crate payout refused", e);
    }
    if (paid) {
      Object.assign(G.save, paid.save);
      burst(focus.clone(), 26, "#ffd84a", 1);
      sfx("rare");
    }
    save(G.save);
    done(questOf("dial_crate")!.done);
  };
  requestAnimationFrame(tick);
  return true;
}
