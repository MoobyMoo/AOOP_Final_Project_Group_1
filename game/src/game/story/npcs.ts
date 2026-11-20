// The cast (LORE.md "Story in the demo" and "Factions v0.2"): who they are, how they look, what they say. Each one is
// a monkey from the player's own rig and look system (actors/rig.ts createRig("monkey", look) + wearables on the
// sockets), dressed so you can tell them apart across the vault:
//   Smuggler Sal         loud open shirt (tangerine jacket over a lime shirt), gold aviators, a fedora
//   the Fence            a banker's waistcoat over white shirt sleeves, a green eyeshade visor, red sleeve garters
//   the Radio Operator   a mustard knitted cardigan, the radio headset, a tired face
//   the Grove Keeper     the island's invented first folk: a woven palm-leaf mask, banana-fibre wraps, a glowing
//                        seed-pod lantern. Nothing here is drawn from any real culture's dress, art or symbols.
// The extras (visor, garters, mask, lantern) are small procedural meshes on the rig's sockets and arm bones.
import * as THREE from "three";
import type { Gear, SaveV1 } from "../contracts";
import { createRig } from "../actors/rig";
import { DEFAULT_LOOK, type MonkeyLookX } from "../actors/look";
import { mat } from "../render/shading";
import { qs, unlocked, type NpcId } from "../core/quests";
import type { Voice } from "../core/audio";

/** voice = the murmur set the dialogue card plays per revealed letter (core/audio.ts; Moo: each NPC has a voice) */
export type NpcDef = {
  id: NpcId;
  name: string;
  role: string;
  voice: Voice;
  look: MonkeyLookX;
  gear: Gear;
  dress?: (root: THREE.Object3D, sockets: ReturnType<typeof createRig>["sockets"]) => void;
};
const L = (o: Partial<MonkeyLookX>, x: MonkeyLookX["x"]): MonkeyLookX => ({
  ...structuredClone(DEFAULT_LOOK),
  ...o,
  x,
});
const none: Gear = { head: null, face: null, body: null, back: null, ears: null };

// ---------------------------------------------------------------- outfit extras
function visor(sockets: NpcSockets) {
  // the banker's eyeshade: a band round the brow and a deep green translucent brim over the eyes (face socket = between
  // the eyes)
  const g = new THREE.Group();
  g.name = "npc_visor";
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 6, 32, Math.PI * 1.2), mat("#1f4a2c"));
  band.rotation.set(Math.PI / 2, 0, -Math.PI * 0.1 + Math.PI);
  band.position.set(0, 0.16, -0.16);
  g.add(band);
  const brim = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.42, 28, 1, Math.PI * 1.08, Math.PI * 0.84),
    new THREE.MeshStandardMaterial({
      color: "#2fc46a",
      transparent: true,
      opacity: 0.82,
      roughness: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  brim.rotation.x = -Math.PI / 2 + 0.38;
  brim.position.set(0, 0.17, -0.12);
  brim.renderOrder = 2;
  g.add(brim);
  sockets.face.add(g);
}
function garters(root: THREE.Object3D) {
  // red elastic sleeve garters on both upper arms (the waistcoat's shirt sleeves show)
  for (const side of ["L", "R"]) {
    const arm = root.getObjectByName(`upperarm_${side}`);
    if (!arm) continue;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 6, 18), mat("#d9493a"));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.11;
    ring.name = "npc_garter";
    arm.add(ring);
  }
}
function mask(sockets: NpcSockets) {
  // the woven palm-leaf mask: an oval of straw-gold leaf weave over the face, two dark eye slits, a short crest of
  // fronds
  const g = new THREE.Group();
  g.name = "npc_mask";
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshStandardMaterial({ color: "#c9b06a", roughness: 0.9, side: THREE.DoubleSide }),
  );
  shell.rotation.x = Math.PI / 2;
  shell.scale.set(1.15, 0.5, 1.3);
  shell.position.set(0, -0.02, 0.02);
  g.add(shell);
  for (let i = 0; i < 5; i++) {
    // horizontal weave strips laid on the shell
    const y = -0.18 + i * 0.075,
      w = Math.sqrt(Math.max(0.01, 1 - (y / 0.27) ** 2)) * 0.36;
    const st = new THREE.Mesh(new THREE.BoxGeometry(w * 1.1, 0.03, 0.02), mat(i % 2 ? "#a88a3a" : "#e0c87a"));
    st.position.set(0, y, 0.12 - Math.abs(y) * 0.12);
    g.add(st);
  }
  for (const x of [-0.075, 0.075]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.026, 0.02), mat("#1c1814"));
    eye.position.set(x, 0.035, 0.14);
    g.add(eye);
  }
  for (let i = 0; i < 5; i++) {
    // a crest of fronds over the brow
    const a = -0.6 + i * 0.3,
      f = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.16, 4), mat(i % 2 ? "#5a8a3a" : "#7aa84a"));
    f.position.set(Math.sin(a) * 0.17, 0.27 + Math.cos(a) * 0.03, 0.04);
    f.rotation.z = -a * 0.8;
    g.add(f);
  }
  sockets.face.add(g);
}
function lantern(sockets: NpcSockets) {
  // a glowing seed pod on a fibre cord in the left hand
  const g = new THREE.Group();
  g.name = "npc_lantern";
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 4), mat("#6a5a3a"));
  cord.position.y = -0.11;
  g.add(cord);
  const pod = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color("#9dffb0").multiplyScalar(1.6), toneMapped: false }),
  );
  pod.scale.set(0.85, 1.25, 0.85);
  pod.position.y = -0.3;
  g.add(pod);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.08, 6), mat("#5a4a2a"));
  cap.position.y = -0.17;
  cap.rotation.x = Math.PI;
  g.add(cap);
  sockets.handL.add(g);
}
function wraps(root: THREE.Object3D) {
  // banana-fibre wraps on the forearms
  for (const side of ["L", "R"]) {
    const arm = root.getObjectByName(`forearm_${side}`);
    if (!arm) continue;
    for (let k = 0; k < 2; k++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.022, 5, 14), mat(k ? "#d8c48a" : "#b89a5a"));
      r.rotation.x = Math.PI / 2;
      r.position.y = 0.05 + k * 0.07;
      arm.add(r);
    }
  }
}
function streak(sockets: NpcSockets) {
  // a faint blue streak down the nose (the story bible's decision 2: a plant, never mentioned)
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.11, 0.012),
    new THREE.MeshStandardMaterial({ color: "#5f8fc7", transparent: true, opacity: 0.55, roughness: 0.8 }),
  );
  m.name = "npc_streak";
  m.position.set(0, -0.045, 0.165);
  m.rotation.x = -0.35;
  sockets.face.add(m);
}
function halfMoons(sockets: NpcSockets) {
  // half-moon reading glasses low on the nose: two lower-half lenses in thin gold rims, a bridge
  const g = new THREE.Group();
  g.name = "npc_halfmoons";
  const glass = new THREE.MeshStandardMaterial({
    color: "#d8ecf2",
    transparent: true,
    opacity: 0.45,
    roughness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const x of [-0.085, 0.085]) {
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.062, 16, Math.PI, Math.PI), glass);
    lens.position.set(x, -0.03, 0.075);
    lens.renderOrder = 2;
    g.add(lens);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.008, 4, 16, Math.PI), mat("#d9b24a"));
    rim.rotation.z = Math.PI;
    rim.position.set(x, -0.03, 0.075);
    g.add(rim);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.124, 0.01, 0.01), mat("#d9b24a"));
    top.position.set(x, -0.03, 0.075);
    g.add(top);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.01, 0.01), mat("#d9b24a"));
  bridge.position.set(0, -0.02, 0.078);
  g.add(bridge);
  sockets.face.add(g);
}
function pencil(sockets: NpcSockets) {
  // a stub of pencil tucked behind the right ear
  const g = new THREE.Group();
  g.name = "npc_pencil";
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6), mat("#f2c230"));
  g.add(body);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.04, 6), mat("#e8c9a0"));
  tip.position.y = 0.12;
  g.add(tip);
  const eraser = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.03, 6), mat("#e8707a"));
  eraser.position.y = -0.115;
  g.add(eraser);
  g.position.set(0.2, -0.02, 0.02);
  g.rotation.set(0.3, 0, Math.PI / 2 + 0.35);
  (sockets.ears ?? sockets.head).add(g);
}
type NpcSockets = ReturnType<typeof createRig>["sockets"] & { face: THREE.Object3D };

export const NPCS: Record<NpcId, NpcDef> = {
  sal: {
    id: "sal",
    voice: "sal",
    name: "Smuggler Sal",
    role: "Fixer, smuggler, notary. Mostly smuggler.",
    look: L(
      {
        fur: "#9a6a3e",
        face: "#efc79a",
        suit: "#ff7a2e",
        pants: "#3d3a52",
        tie: { style: "none", color: "#ffd84a" },
        eyes: { style: "sleepy", spacing: 1.02 },
        brows: { style: "bushy", tilt: 0.7 },
        mouth: "grin",
        ears: { style: "pointy", size: 1.05 },
        feet: { style: "shoes", color: "#f3eadb" },
        tail: { curl: 0.9 },
      },
      { build: 0.45, jacket: "open", colors: { shirt: "#9be04a", buttons: "#ffd84a" } },
    ),
    gear: { head: "fedora", face: "aviators", body: null, back: null, ears: null },
  },
  fence: {
    id: "fence",
    voice: "fence",
    name: "The Fence",
    role: "Ex-banker. Buys anything. Asks nothing. Sweats a lot.",
    look: L(
      {
        fur: "#b8a48a",
        face: "#f2dcc4",
        suit: "#3d5a4a",
        pants: "#2c2c34",
        tie: { style: "bowtie", color: "#7a1f2a" },
        eyes: { style: "round", spacing: 0.9 },
        brows: { style: "thin", tilt: -0.8 },
        mouth: "whistle",
        ears: { style: "floppy", size: 0.9 },
        headSize: 0.06,
        feet: { style: "shoes", color: "#2a2024" },
        tail: { curl: 0.3 },
      },
      { build: -0.6, jacket: "vest", colors: { shirt: "#f6f2ea", buttons: "#e8b84a" } },
    ),
    gear: none,
    dress: (root, s) => {
      visor(s as NpcSockets);
      garters(root);
    },
  },
  radio: {
    id: "radio",
    voice: "dial",
    name: "Dial",
    role: "The Radio Operator. Hears every gang. Sleeps in the headset.",
    look: L(
      {
        fur: "#6a5248",
        face: "#e3c2a2",
        suit: "#c99a3a",
        pants: "#4a4038",
        tie: { style: "none", color: "#c99a3a" },
        eyes: { style: "sleepy", spacing: 0.96 },
        brows: { style: "bold", tilt: -0.3 },
        mouth: "smirk",
        ears: { style: "round", size: 1.2 },
        feet: { style: "round", color: "#4a3a2c" },
        tail: { curl: 0.5 },
      },
      { build: 0.7, jacket: "open", colors: { shirt: "#5a7a8a", buttons: "#7a5a2a" } },
    ),
    gear: { head: null, face: null, body: null, back: null, ears: "radio_headset" },
    dress: (_root, s) => streak(s as NpcSockets),
  },
  keeper: {
    id: "keeper",
    voice: "wren",
    name: "Keeper Wren",
    role: "A Grove Keeper, the island's first folk. Trades by the water.",
    look: L(
      {
        fur: "#7f8a6a",
        face: "#e8d6ae",
        suit: "#d8c48a",
        pants: "#a88a54",
        tie: { style: "none", color: "#d8c48a" },
        eyes: { style: "beady", spacing: 1.05 },
        brows: { style: "none", tilt: 0 },
        mouth: "smile",
        ears: { style: "round", size: 1.1 },
        feet: { style: "round", color: "#6a5a3c" },
        tail: { curl: 1 },
      },
      { build: -0.3, jacket: "vest", colors: { shirt: "#b89a5a", buttons: "#7aa84a" } },
    ),
    gear: none,
    dress: (root, s) => {
      mask(s as NpcSockets);
      lantern(s as NpcSockets);
      wraps(root);
    },
  },
  barney: {
    id: "barney",
    voice: "barney",
    name: "Uncle Barney",
    role: "The island's longest-serving exile. Retired crooked accountant.",
    look: L(
      {
        fur: "#9a948a",
        face: "#efd9bf",
        suit: "#7d7458",
        pants: "#4a4438",
        tie: { style: "none", color: "#7d7458" },
        eyes: { style: "sleepy", spacing: 0.94 },
        brows: { style: "bushy", tilt: -0.5 },
        mouth: "smile",
        ears: { style: "floppy", size: 1.05 },
        headSize: 0.04,
        feet: { style: "round", color: "#7a2a3a" },
        tail: { curl: 0.3 },
      },
      { build: 0.35, jacket: "open", colors: { shirt: "#e9dfc4", buttons: "#5a4a32", brows: "#f2efe8" } },
    ),
    gear: none,
    dress: (_root, s) => {
      halfMoons(s as NpcSockets);
      pencil(s as NpcSockets);
    },
  },
};

/** a dressed rig for an NPC (each call is its own rig: the vault, a portrait) */
export function npcRig(id: NpcId) {
  const d = NPCS[id],
    rig = createRig("monkey", d.look);
  rig.setGear?.(d.gear);
  d.dress?.(rig.root, rig.sockets);
  rig.root.name = `npc_${id}`;
  return rig;
}

// ---------------------------------------------------------------- what they say (short, punchy, LORE.md voice)
type Line = { when: (s: SaveV1) => boolean; text: string };
const done = (s: SaveV1, id: string) => qs(s).done.includes(id);
/** greetings by milestone, latest first: the dialogue panel's first line when there's no job to talk about */
export const GREET: Record<NpcId, Line[]> = {
  sal: [
    {
      when: (s) => done(s, "sal_payroll"),
      text: "Partner! Knucklebark's still looking for his payroll. Under every rock. Wrong rocks.",
    },
    { when: (s) => s.salMovedIn, text: "Ammo, bandages, smoothies. Prices are fair. Fair to me." },
    { when: (s) => s.stats.extracts > 0, text: "You came back! Most don't. Bad for business." },
    { when: () => true, text: "Psst. New fish. Over here. I don't bite. I invoice." },
  ],
  fence: [
    { when: (s) => s.money >= 400, text: "That's a lot of bananas. Have you considered a smaller, quieter number?" },
    { when: (s) => s.stats.extracts > 0, text: "I don't ask where it came from. I ask how much." },
    { when: () => true, text: "I used to run a bank. Now I run a window. It's the same job with fewer lawyers." },
  ],
  radio: [
    { when: (s) => done(s, "sal_payroll"), text: "Every gang on the island just said your name. Mostly nicely." },
    { when: (s) => done(s, "radio_flare"), text: "Rum Runners on channel nine. They like green. They like you less." },
    { when: () => true, text: "...copy that, the bandits lost another boomerang. Oh. Hey." },
  ],
  barney: [
    {
      when: (s) => done(s, "dial_crate"),
      text: "Ask me when you're a Senior Manager. I've waited twenty years. I can wait for a promotion.",
    },
    {
      when: (s) => qs(s).tutorial === "done" || qs(s).tutorial === "skipped",
      text: "Still alive? Good. Sal pays better than I do. Then again, I pay in wisdom.",
    },
    { when: () => true, text: "Take your time. I've got nothing but." },
  ],
  keeper: [
    {
      when: (s) => done(s, "keeper_fruit"),
      text: "The leaf marks are a tally, suit-wearer. Everything taken from the grove since before the walls. You are on it now. Small. So far.",
    },
    {
      when: (s) => done(s, "keeper_lanterns"),
      text: "The lanterns remember you, suit-wearer. That is rare for a suit.",
    },
    { when: () => true, text: "Walk soft. The island was here before the walls." },
  ],
};
/** idle barks in the vault, keyed to milestones (said once each, when you walk near) */
export const BARKS: Record<NpcId, (Line & { id: string })[]> = {
  sal: [
    { id: "sal-new", when: (s) => s.stats.extracts === 0, text: "Psst! You! The suit! Over here." },
    {
      id: "sal-back",
      when: (s) => s.stats.extracts > 0 && !qs(s).done.includes("sal_roadmap"),
      text: "Alive AND carrying? Talk to me.",
    },
    { id: "sal-bonk", when: (s) => s.stats.bonkOuts > 0, text: "Bonked? Happens. Usually to other people." },
    { id: "sal-boss", when: (s) => done(s, "sal_payroll"), text: "I'm framing a banana from that payroll." },
    { id: "sal-tuesday", when: (s) => s.salMovedIn, text: "Fresh stock Tuesday. Don't ask where from. From Tuesday." },
    {
      id: "sal-hedge",
      when: (s) => qs(s).notes.includes("note_sal_receipt"),
      text: "You read the receipt. Good. Reading's a skill. So's hedging.",
    },
  ],
  fence: [
    {
      id: "fence-wall",
      when: (s) => !s.base.items.some((i) => i.def === "fence"),
      text: "Build me a window. I can't fence through a wall.",
    },
    { id: "fence-goods", when: (s) => s.reserved.length > 0, text: "I smell merchandise. Unrelated: I smell nothing." },
    { id: "fence-rich", when: (s) => s.money >= 400, text: "Have you considered a tax-free vault? Asking for me." },
    { id: "fence-hat", when: (s) => s.stats.extracts >= 1, text: "That hat. Have we... no. Next, please." },
    { id: "fence-three", when: () => false, text: "Three. Don't say three. Say 'a few'." }, // said after a sale that ends in 3 (story/vault.ts afterSale)
  ],
  radio: [
    { id: "radio-hi", when: () => true, text: "Testing, testing. Is this thing on? Is that a banana?" },
    {
      id: "radio-cove",
      when: (s) => unlocked(s, "dest:plantation"),
      text: "Chatter says the foreman wants his map back. Ha.",
    },
    {
      id: "radio-flare",
      when: (s) => done(s, "radio_flare"),
      text: "Pirates on nine, bandits on four, my mum on two.",
    },
    {
      id: "radio-fist",
      when: (s) => unlocked(s, "dest:plantation"),
      text: "The Sleeper rolled over. Three gangs filed for bankruptcy to be safe.",
    },
    {
      id: "radio-tech",
      when: (s) => s.stats.extracts > 0,
      text: "Breaking! BananaGPT raises another round. Nobody knows what it does. Valuation: yes.",
    },
  ],
  keeper: [],
  barney: [
    {
      id: "barney-armchair",
      when: (s) => qs(s).tutorial === "done",
      text: "Back in my chair. The view's the same. So's the debt.",
    },
    {
      id: "barney-rich",
      when: (s) => s.money >= 500,
      text: "Five hundred bananas. I had that once. Then I had a lawyer.",
    },
    {
      id: "barney-boss",
      when: (s) => done(s, "sal_payroll"),
      text: "Bonked the foreman? I used to do his books. Badly. On purpose.",
    },
    {
      id: "barney-case",
      when: (s) => qs(s).tutorial !== "on" && s.stats.extracts >= 2,
      text: "Good clasp on that briefcase. They stopped making those. I'd know.",
    },
    {
      id: "barney-ledger",
      when: (s) => qs(s).notes.includes("note_foreman_ledger"),
      text: "'The Warden's cut.' Mm. Shocking handwriting, that foreman.",
    },
    {
      id: "barney-count",
      when: (s) => s.money >= 200,
      text: "Two hundred. Somebody ought to be writing this down. Somebody is.",
    },
  ],
};
export const greetLine = (id: NpcId, s: SaveV1) => GREET[id].find((l) => l.when(s))?.text ?? "";
/** the Radio Operator's lore drops when you ask for chatter (cycled). A list is one item told over several pages (the
 *  audit's rewrites 12-14: every beat kept, one click each). The story bible's ten headlines lead; the tenth
 *  (INVESTOR_HEADLINE) only plays after "Follow the Crate", and it is the demo's last beat */
export const INVESTOR_HEADLINE =
  "Mainland news. An investor has been asking after a certain exile. Initials only. Aren't they always.";
export const CHATTER: (string | string[])[] = [
  [
    "The Warden says nobody's paid her a banana in twenty years.",
    "The foreman says he pays weekly.",
    "One of them's lying. Or there's a third thing.",
  ],
  [
    "Funniest switchboard call: a banker ordering one garden statue.",
    "Three in the morning. Paid in bullion. Rich people.",
  ],
  "Mainland news. Thrift & Trust posts record profits. Thrift & Trust also asks customers to stop asking to see the vault.",
  "BananaCoin is up forty percent. It's a coin backed by a banana. Nobody's checked on the banana.",
  "BananaGPT answers slower at lunchtime. Engineers call it a known issue. They're also at lunch.",
  "The Tuesday boat's in. Don't ask me who's on it. Ask Sal. He always knows. Funny, that.",
  "They say the Sleeper's holding something in his fist. Nobody's got close enough to read it.",
  "My mum radioed. Says I sound thin. It's a radio, Mum.",
  "Bigfoot filed his taxes again. On time. The Bureau thinks it's a prank. Every year.",
  "Mainland news: BananaGPT raised another round. Nobody knows what it does. Investors say that's the point.",
  // the alien twist's one demo plant (LORE.md "Elonkey Muskey, the alien twist"): a parody name, no photo, voice, real
  // company or politics
  "Elonkey Muskey's rocket has landed in the sea again. He calls it 'a water-based Moon'.",
  "The Peel Gang thinks the foreman's ledger is a cookbook. It sort of is.",
  "Hired Guns charge by the day. The gangs pay by the banana. Somebody's losing that maths.",
  "A lookout keeps seeing green lights over the north jungle. He also keeps drinking.",
  "The Warden ordered forty robots. Thirty-nine are missing. One's in a barn.",
  "Grove Keepers trade by the mangrove water. Be polite. They were here first.",
  ["Rum Runners' ship, anchored off the cove.", "Waiting on the tide, the rum, or a green flare.", "Mostly the rum."],
];

/** one chatter item as dialogue pages */
export const chatterPages = (c: string | string[]) => (Array.isArray(c) ? c : [c]);
/** chatter short enough for a raid toast (at most 14 words, one page) */
export const RADIO_TOASTS = CHATTER.filter((c): c is string => !Array.isArray(c) && c.split(/\s+/).length <= 14);

/** the Businessman's own lines as choice buttons in the dialogue panel (the story bible: his voice in the demo). Each
 *  is said once: "you" is his line, "reply" theirs */
export const RESPONSES: { id: string; npc: NpcId; when: (s: SaveV1) => boolean; you: string; reply: string[] }[] = [
  {
    id: "barney-whose",
    npc: "barney",
    when: (s) => done(s, "dial_crate"),
    you: "Whose is it?",
    reply: ["Ask me when you're a Senior Manager."],
  },
  {
    id: "sal-twelve",
    npc: "sal",
    when: (s) => qs(s).seen.includes("line:sal-counts"),
    you: "I remember twelve. Good ones, too.",
    reply: ["That's the spirit. Twelve's a career."],
  },
  {
    id: "fence-monetise",
    npc: "fence",
    when: (s) => s.stats.extracts >= 1,
    you: "It's not a hole. It's a ground-floor opportunity.",
    reply: ["Please don't sell me the vault. I've seen the vault."],
  },
];
/** Sal's first line after Barney hands you over (the bible's "sal-counts": quoting the ferry manifest back at you) */
export const SAL_COUNTS = "312 counts? You told the ferry guard twelve. I like you.";
