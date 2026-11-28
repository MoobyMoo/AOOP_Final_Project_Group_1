// Uncle Barney's intro chain: the tutorial (G1.5 row 51; Duckov's model, research/duckov-re/TUTORIAL_FINDINGS.md: the
// guide is quest giver #1 and the tutorial is his chain of small quests, each one thing to do).
//   1 Stretch Your Legs   walk, run, dash (the vault)          6 The Way Home      open the map (M); extract
//   2 Mind the Gap        launch to Exile Beach                7 Open a Window     the Fence moves in; say hello
//   3 Crates First        open a crate; take something         8 Cash Is King      sell at the Fence: 2 planks
//   4 Read the Fine Print read Barney's note                   9 Make It Yours     build the workbench -> Sal moves in
//   5 Self-Defence        reload; knock out a monkey
// Each step is a job (core/quests.ts, giver "barney", turnIn "auto"): finished by doing it (real detection here and in
// story/raid.ts), paid through payQuest at once, and the next one taken for you. Prompts are light and in the world:
// one hint plate by the HUD (shown when a step starts and again if you stall, hidden while you're busy) and an arrow
// over the thing to use. The first raid is gentler: the monkeys near the spawn are thinned to one unarmed wild one
// (G.tutorialRaid is the flag the AI reads), and Barney's crate waits by the hatch. Dial echoes each step on the radio.
// Skippable from the settings menu (core/quests.ts skipTutorial); saves with progress never see it.
import * as THREE from "three";
import { G, flat, type Crate, type Enemy } from "../core/state";
import { save, commitSave } from "../core/save";
import { sfx } from "../core/audio";
import { hud } from "../ui/hud";
import { mapOpen } from "../ui/mapview";
import {
  advanceTutorial,
  qs,
  questEvent,
  questOf,
  questStatus,
  startTutorial,
  tutorialStep,
  TUTORIAL,
  type QuestDef,
  type QuestNotice,
} from "../core/quests";
import { payQuest } from "../core/settlement";
import { own } from "../loot/instances";
import { createSearch } from "../loot/search";
import { currentSearch } from "../loot/raidloot";
import { sortPack } from "../loot/loot-search";
import { placeItem } from "../loot/crates";
import { checkpointInventory } from "../core/raid-journal";
import { crate as crateKit } from "../world/kit_build";
import { mergePieces } from "../world/kitutil";
import { block } from "../world/grid-block";
import { walkable } from "../world/grid-core";
import { groundHeight } from "../world/terrain-height";
import { exits } from "../world/props-live";
import { isBoss } from "../ai/boss";
import { spawnDummy } from "../ai/enemy-spawn";
import { floatText } from "../../fx";
import { esc, logRadio } from "./dialogue";
import { guide, type Guidance, type GuideCtx } from "./guidance";
import { portrait } from "./portrait";
import { legacyCap } from "../ui/glyphs";
import { localPlayer } from "../core/players";

// ---------------------------------------------------------------- the card (one action at a time; <kbd> keys)
/** what Dial says on the radio when a raid step starts (the first raid only). Flavour in Barney's voice, never a second
 *  copy of the card's instruction (the audit's attention rule: one instructional purpose on screen) */
const ECHO: Record<string, string> = {
  barney_crate: "Barney says he's proud of you. Already. Don't let it go to your head.",
  barney_note: "Barney says he wrote that note on his good paper. Mind the creases.",
  barney_fight: "Barney says there's a wild one about. Unarmed. Mostly.",
  barney_home: "Barney says most first trips end in a stretcher. Not yours, he hopes.",
};

let hint: HTMLDivElement | null = null,
  hintFor = "",
  shownT = 0,
  idleT = 0,
  lastStep = "";
let arrow: THREE.Group | null = null;
const tutorialOn = () => qs(G.save).tutorial === "on";

function hintEl(layer: Element) {
  if (hint && hint.parentElement !== layer) {
    hint.remove();
    hint = null;
  }
  if (!hint) {
    hint = document.createElement("div");
    hint.className = "tut3";
    layer.appendChild(hint);
    hintFor = "";
  }
  return hint;
}
/** the card's words (mockup "Barney's tip"): who and which step, the step's name, and the one action
 *  story/guidance.ts gives for it with its key from the live bindings (the ride back after a bonk) */
function cardHtml(step: QuestDef, g: Guidance, raid: boolean) {
  const i = TUTORIAL.indexOf(step),
    img = portrait("barney");
  const face = img ? `<img src="${img}" alt="">` : "B";
  const key = g.key ? ` ${legacyCap(g.key, raid ? "raid" : "vault")}` : "";
  const count = g.count ? ` <b class="num">${g.count.have}/${g.count.need}</b>` : "";
  return (
    `<span class="tut3-face">${face}</span><span class="tut3-t">` +
    `<small>Uncle Barney · step ${i + 1} of ${TUTORIAL.length}</small><b>${esc(step.title)}</b>` +
    `<span>${esc(g.action)}${key}${count}</span></span>`
  );
}
/** show or hide the step's card. busy = the player is doing the thing right now (a screen is open): hidden */
function updateHint(dt: number, busy: boolean, ctx: GuideCtx) {
  const step = tutorialStep(G.save);
  const raid = ctx.scene === "raid";
  const layer = raid ? document.querySelector("#ui .ui-ref.h3") : document.getElementById("ui");
  if (!step || !layer) {
    hint?.classList.remove("on");
    return;
  }
  const el = hintEl(layer);
  el.classList.toggle("raid", raid);
  const g = guide(G.save, ctx);
  const sig = `${step.id}|${g.purpose}|${g.action}`;
  if (sig !== hintFor) {
    // a new action shows the card again (sequential steps: open the crate, then take something)
    hintFor = sig;
    shownT = 10;
    idleT = 0;
    el.innerHTML = cardHtml(step, g, raid);
    el.dataset.purpose = g.purpose;
  }
  // shown when an action starts (10 s), hidden while busy, back after 14 s without progress
  shownT -= dt;
  idleT += dt;
  if (idleT > 14) {
    shownT = 8;
    idleT = 0;
  }
  el.classList.toggle("on", shownT > 0 && !busy);
}
/** progress on the step: resets the stall timer (the hint stays away while you're getting on with it) */
const progressed = () => {
  idleT = 0;
};

// ---------------------------------------------------------------- the arrow over the thing to use
type ArrowTarget = { x: number; y: number; z: number; name: string };
function arrowAt(target: ArrowTarget | null) {
  edgePointer(target);
  if (!target) {
    if (arrow) arrow.visible = false;
    return;
  }
  if (!arrow) {
    arrow = new THREE.Group();
    arrow.name = "tut_arrow";
    // drawn over everything and half again as big (never lost, 2026-11-28: at the 45 degree camera the old arrow sat
    // off the top of the screen over the pod, or hidden in it)
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#ff8a2a").multiplyScalar(1.4),
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 4), m);
    cone.rotation.x = Math.PI;
    arrow.add(cone);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), m);
    stem.position.y = 0.5;
    arrow.add(stem);
    arrow.renderOrder = 10;
    for (const c of arrow.children) c.renderOrder = 10;
    arrow.scale.setScalar(2);
  }
  if (arrow.parent !== G.stage.scene) G.stage.scene.add(arrow);
  arrow.visible = true;
  arrow.position.set(target.x, target.y + 0.35 + Math.sin(G.time * 4) * 0.18, target.z);
  arrow.rotation.y += 0.04;
}
/** the way to a target that is off the screen or at its very edge: an orange pointer at the edge, turned toward it,
 *  with the thing's name (never lost, 2026-11-28: at the 45 degree camera the Banana Express sits above the top of the
 *  screen from most of the vault, and a stranger saw no arrow at all). Kept inside the HUD's corners */
let edge: HTMLDivElement | null = null;
const EDGE_IN = 0.86; // the share of the half-screen the pointer stays inside
const toScreen = new THREE.Vector3();
function edgePointer(target: ArrowTarget | null) {
  const p = target ? toScreen.set(target.x, target.y, target.z).project(G.stage.camera) : null;
  const behind = !!p && p.z > 1;
  const off = !!p && (behind || Math.abs(p.x) > EDGE_IN || Math.abs(p.y) > EDGE_IN);
  if (!target || !p || !off) {
    edge?.classList.remove("on");
    return;
  }
  if (!edge) {
    edge = document.createElement("div");
    edge.className = "tut-edge";
    edge.innerHTML =
      `<i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h12M12 6l6 6-6 6" fill="none" ` +
      `stroke="#fff8ec" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg></i><span></span>`;
    document.body.appendChild(edge);
  }
  let x = behind ? -p.x : p.x,
    y = behind ? -p.y : p.y;
  const k = EDGE_IN / Math.max(Math.abs(x), Math.abs(y), 1e-6);
  x *= k;
  y *= k;
  const a = Math.atan2(-y, x);
  edge.style.transform = `translate(${((x + 1) / 2) * innerWidth}px,${((1 - y) / 2) * innerHeight}px)`;
  edge.querySelector("i")!.style.transform = `rotate(${a.toFixed(2)}rad)`;
  edge.querySelector("span")!.textContent = target.name;
  edge.classList.add("on");
}

// ---------------------------------------------------------------- paying a finished step and taking the next
/** what Barney has to say next time you're in the vault (a finished step's thanks and the next one's pitch) */
let pending: string[] = [];
export const barneyPending = () => pending;
export const clearBarneyPending = () => {
  pending = [];
};
export function tutorialAct(act: string) {
  if (!tutorialOn()) return [];
  const list = questEvent(G.save, { t: "act", act });
  if (list.length) progressed();
  return list;
}
/** pay the current step if it's done (payQuest: at home, or into the live pack in a raid), then take the next */
export function tutorialCheck(): QuestDef | null {
  const me = localPlayer();
  const step = tutorialStep(G.save);
  if (!step || questStatus(G.save, step.id) !== "ready") return null;
  const raid = G.scene === "raid" && !!G.save.activeRaid;
  let paid: ReturnType<typeof payQuest> = null;
  try {
    paid = payQuest(G.save, step.id, raid ? { pack: me.pack, slots: me.packSlots } : undefined);
  } catch (e) {
    console.error("tutorial payout refused", e);
  }
  if (!paid) return null;
  if (raid) {
    G.save = commitSave(paid.save);
    if (paid.pack) {
      me.pack.length = 0;
      me.pack.push(...paid.pack);
      sortPack(me);
    }
    for (const inst of paid.drop) placeItem(inst, me.pp.x + 0.8, me.pp.z + 0.8);
    checkpointInventory(true);
  } else Object.assign(G.save, paid.save);
  const next = advanceTutorial(G.save);
  if (!next) setTimeout(() => dispatchEvent(new Event("bv:tutorial-end")), 0); // Barney heads back to his armchair
  if (!raid) save(G.save);
  else G.save = commitSave(G.save);
  sfx("rare");
  if (paid.record.money)
    floatText(
      `+🍌 ${paid.record.money}`,
      (raid ? me.pp : new THREE.Vector3(0, 0, -8)).clone().setY(2.8),
      "#ffd84a",
      26,
    );
  pending = [...step.done, ...(next ? next.offer : [])];
  if (raid) {
    hud.banner(`Step done: ${step.title}`); // the card brings the new action; no "Next:" label (Moo)
    if (next && ECHO[next.id] && G.save.raids === 0) setTimeout(() => radio(ECHO[next.id]), 2600);
  }
  hintFor = "";
  return next;
}
const radio = (line: string) => {
  if (G.scene !== "raid") return;
  logRadio(line);
  hud.toast(`📻 <b>Dial:</b> ${esc(line)}`, "radio"); // radio waits for a lull and for the card (ui/hud.ts)
  sfx("notice");
};

// ---------------------------------------------------------------- the vault
let walked = 0,
  sprintT = 0;
/** a new player has arrived (main.ts, after the intro): Barney starts his chain */
export function beginTutorial() {
  if (!startTutorial(G.save)) return;
  pending = [...questOf("barney_legs")!.offer];
  save(G.save);
}
/** the vault's tutorial targets (home/bunker.ts): the pod, the blueprint desk, the Fence's window once it's built, and
 *  how many stash items the Fence would buy (no sale possible means the step needs a raid first: the audit's G13) */
export type VaultTargets = { pod: THREE.Vector3; desk: THREE.Vector3; fence: THREE.Vector3 | null; sellable: number };
/** per vault step (home/bunker.ts): movement detection, the card, the arrow. moved = metres walked this step */
export function tutorialHome(
  dt: number,
  moved: number,
  i: { sprint: boolean; roll: boolean },
  targets: VaultTargets,
  busy: boolean,
) {
  const step = tutorialStep(G.save);
  if (!step) {
    hint?.classList.remove("on");
    arrowAt(null);
    return;
  }
  if (step.id !== lastStep) {
    lastStep = step.id;
    walked = 0;
    sprintT = 0;
  }
  if (step.id === "barney_legs") {
    walked += moved;
    if (walked > 6) {
      tutorialAct("walk");
      walked = -1e9;
    }
    if (i.sprint && moved > 0) {
      sprintT += dt;
      if (sprintT > 0.5) {
        tutorialAct("sprint");
        sprintT = -1e9;
      }
    }
    if (i.roll) tutorialAct("dash");
  }
  tutorialCheck();
  const ctx: GuideCtx = { scene: "home", pack: [], sellable: targets.sellable };
  updateHint(dt, busy, ctx);
  const s = tutorialStep(G.save);
  arrowAt(busy || !s ? null : arrowFor(guide(G.save, ctx).target, targets));
}
/** where the arrow hangs in the vault: over whatever the guidance points at (the pod, the window, the desk) */
function arrowFor(target: string, t: VaultTargets): ArrowTarget | null {
  const at = (v: THREE.Vector3, y: number, name: string) => ({ x: v.x, y, z: v.z, name });
  if (target === "station:pod") return at(t.pod, 3.4, "Banana Express"); // in front of the glass at the 45° camera
  if (target === "station:sell" && t.fence) return at(t.fence, 2.6, "The Fence's window");
  if (target === "station:desk") return at(t.desk, 1.7, "Blueprint desk");
  return null;
}
export function tutorialLeaveVault() {
  hint?.classList.remove("on");
  arrowAt(null);
}

// ---------------------------------------------------------------- the first raid
let tutCrate: Crate | null = null,
  tutMonkey: Enemy | null = null,
  started = new Set<number>(),
  packIds = new Set<string>(),
  reloading = false,
  mapSeen = false;
const near = (x: number, z: number, r: number) => {
  const me = localPlayer();
  for (let k = 0; k < 40; k++) {
    const a = k * 2.4,
      d = k < 8 ? 0 : 0.6 + k * 0.08;
    const px = x + Math.cos(a) * d,
      pz = z + Math.sin(a) * d;
    if (walkable(px, pz) && Math.hypot(px - me.pp.x, pz - me.pp.z) > r) return { x: px, z: pz };
  }
  return null;
};
/** the raid started (story/raid.ts storyRaidStart, after the crates): credit the launch; on a tutorial raid, Barney's
 *  crate by the spawn and one wild monkey nearby, the rest of the monkeys near the spawn sent elsewhere */
export function tutorialRaidStart() {
  const me = localPlayer();
  tutCrate = null;
  tutMonkey = null;
  started = new Set(G.crates.filter((c) => c.started).map((c) => c.id));
  packIds = new Set(me.pack);
  reloading = false;
  mapSeen = false;
  hintFor = "";
  lastStep = "";
  if (!tutorialOn()) return;
  // the tutorial raid's staging comes first: thinned monkeys must go before the first checkpoint records their pockets
  if (G.tutorialRaid) stageTutorialRaid();
  tutorialAct("deploy");
  tutorialCheck();
  const echo = ECHO[tutorialStep(G.save)?.id ?? ""];
  if (G.tutorialRaid && G.save.raids === 0 && echo) setTimeout(() => radio(echo), 3000);
}
function stageTutorialRaid() {
  const me = localPlayer();
  // Barney's crate: a few steps in front of where you land, with his note in it
  const fx = Math.sin(me.moveYaw),
    fz = Math.cos(me.moveYaw),
    at = near(me.pp.x + fx * 4.5, me.pp.z + fz * 4.5, 2.5);
  if (at && !qs(G.save).done.includes("barney_note")) {
    const b = crateKit("wood", { variant: 3 }),
      obj = mergePieces(b.pieces);
    obj.add(b.parts.root);
    obj.userData.lid = b.parts.lid;
    obj.userData.perRaid = true;
    obj.position.set(at.x, groundHeight(at.x, at.z), at.z);
    obj.rotation.y = me.moveYaw + Math.PI;
    G.stage.scene.add(obj);
    block(at.x, at.z, 0.6, true);
    const items = ["note_barney_welcome", "banana", "coconut", "bandage"].map(own);
    tutCrate = {
      id: 87000 + G.save.raids,
      x: at.x,
      z: at.z,
      tier: "wood",
      fixed: "story",
      obj,
      opened: false,
      search: 0,
      items,
      kind: "crate",
      label: "Barney's crate",
      note: "He left it by the hatch",
      r: 0.6,
    };
    tutCrate.session = createSearch(items, { openSeconds: 0.6 });
    G.crates.push(tutCrate);
  }
  // thin the monkeys near the spawn to one wild one (the boss and the animals stay where they are)
  const R = 45,
    spawn = { x: me.pp.x, z: me.pp.z };
  const nearby = G.enemies.filter(
    (e) => !e.fauna && !isBoss(e) && !e.down && Math.hypot(e.p.x - spawn.x, e.p.z - spawn.z) < R,
  );
  const keep = nearby.filter((e) => e.kind === "wild").sort((a, b) => flat(a.p, spawn) - flat(b.p, spawn))[0] ?? null;
  for (const e of nearby)
    if (e !== keep) {
      e.rig.root.removeFromParent();
      e.ring?.removeFromParent();
      e.stripe?.removeFromParent();
      e.alertMark?.removeFromParent();
      e.rig.dispose();
      G.enemies.splice(G.enemies.indexOf(e), 1);
    }
  const spot = near(spawn.x - fx * 2 + fz * 9, spawn.z - fz * 2 - fx * 9, 7) ?? near(spawn.x + 10, spawn.z, 7);
  if (keep && spot) {
    keep.p.set(spot.x, keep.p.y, spot.z);
    keep.home.set(spot.x, keep.home.y, spot.z);
    keep.rig.root.position.copy(keep.p);
    keep.path = [];
    tutMonkey = keep;
  } else if (spot) tutMonkey = spawnDummy(spot.x, spot.z, 30); // no wild one about: a sleepy one that never wakes
}
/** per raid sim step (story/raid.ts storyStep) */
export function tutorialRaidStep(dt: number) {
  const me = localPlayer();
  if (!tutorialOn()) {
    hint?.classList.remove("on");
    arrowAt(null);
    return;
  }
  const step = tutorialStep(G.save);
  if (!step) return;
  // a crate opened, and something taken from one
  for (const c of G.crates)
    if (c.started && !started.has(c.id)) {
      started.add(c.id);
      if (c.kind !== "body") tutorialAct("open");
    }
  for (const inst of me.pack)
    if (!packIds.has(inst)) {
      packIds.add(inst);
      if (currentSearch(me)) tutorialAct("take");
    }
  // a reload begun, the map opened
  const rl = me.reloadT >= 0;
  if (rl && !reloading) tutorialAct("reload");
  reloading = rl;
  if (mapOpen() && !mapSeen) {
    mapSeen = true;
    tutorialAct("map");
  }
  tutorialCheck();
  const now = tutorialStep(G.save),
    busy = !!document.querySelector(".lv, .mv3, .mb3-page, .panel");
  updateHint(dt, busy, { scene: "raid", pack: me.pack, sellable: 0 });
  const hatch = exits.find((e) => e.id === "hatch");
  const t =
    !now || busy
      ? null
      : now.id === "barney_crate" && tutCrate && !tutCrate.opened
        ? { x: tutCrate.x, y: groundHeight(tutCrate.x, tutCrate.z) + 1.4, z: tutCrate.z, name: "Barney's crate" }
        : now.id === "barney_fight" && tutMonkey && !tutMonkey.down
          ? { x: tutMonkey.p.x, y: tutMonkey.p.y + 2.3, z: tutMonkey.p.z, name: "The wild monkey" }
          : now.id === "barney_home" && mapSeen && hatch
            ? { x: hatch.x, y: groundHeight(hatch.x, hatch.z) + 1.8, z: hatch.z, name: "The hatch" }
            : null;
  arrowAt(t);
}
/** the raid ended (story/raid.ts storyRaidEnd): an extraction pays "The Way Home" at once, back in the vault */
export function tutorialRaidEnd(_list: QuestNotice[]) {
  arrowAt(null);
  hint?.classList.remove("on");
  if (tutorialOn()) tutorialCheck();
}

/** The settings menu skipped the tutorial: the plate and the arrow go. Called once by main.ts at boot, in its fixed
 *  order (it used to run when this module loaded) */
export function initTutorial() {
  /** the settings menu skipped it: the plate and the arrow go */
  addEventListener("bv:tutorial", () => {
    hint?.classList.remove("on");
    arrowAt(null);
    pending = [];
  });
}
