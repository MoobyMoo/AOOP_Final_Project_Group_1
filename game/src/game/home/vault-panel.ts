// The vault's panels (code-health D, split from home/bunker.ts): the station plates (showPanel, closePanel), the HUD
// across the top, the money and stash counters, build mode and the locker. A plate's buttons run vault.act
// (home/vault-port.ts).
import { menuChipHtml } from "../ui/backout";
import { suppliesHtml } from "./supplies";
import { survivalHtml, updateSurvivalHud } from "../ui/survival-hud";
import { prefs } from "../core/prefs";
import { mountScrollCues } from "../ui/scrollcue";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { openLoot, closeLoot } from "../ui/lootview";
import { has, stashCapacity, stashUsed } from "./facilities";
import { openBuild } from "./basebuild";
import { menuClosed } from "../ui/menubar";
import { mountDialogue } from "../story/typewriter";
import { titleChipHtml, marketBoardHtml } from "./econ-ui";
import { localPlayer } from "../core/players";
import { vault } from "./vault-port";
import { bunkerScene, objects, room, vel } from "./bunker-state";
import { sync } from "./vault-room";
import { backCap, cap } from "../ui/glyphs";
import { glyphs } from "../core/bindings";
import { focusFirst } from "../ui/menunav";

export function drawHud() {
  const me = localPlayer();
  const ui = document.getElementById("ui")!;
  // UI v6 phase 3: the vault's chrome on the reference layer (1920x1080 px, ui/scale.ts), like the raid HUD
  const chips =
    `<span class="home-chips">${titleChipHtml()}<span class="home-stash num" title="Stash slots used">Stash ` +
    `<b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}</span><span class="home-money num">🍌 <b>${G.save.money}</b>` +
    `</span>${menuChipHtml()}</span>`;
  const top = `<div class="home-top"><div class="place"><b>The Vault</b><span>Under Exile Beach</span></div>${chips}</div>`;
  const right =
    `<div class="home-right"><div class="home-supplies"><div class="survival-hud">${survivalHtml()}</div>` +
    `<button class="v6-btn" data-supplies>Prepare supplies</button></div></div>`;
  // no key list (phase 1's rule): walking and Use show on the prompt; Jobs and Build have no place to be found else
  const hint = `<div class="home-hint"><span>${cap("jobs")}Jobs</span><span>${cap("build")}Build</span></div>`;
  ui.innerHTML =
    `<div class="ui-ref v6 home6">${top}<div class="hud-prompt" id="hp"></div>${marketBoardHtml()}${right}${hint}` +
    `</div>`;
  ui.querySelector("[data-supplies]")?.addEventListener("click", () => {
    showPanel(suppliesHtml(G.save, !!me.useItem), "supplies");
  });
  updateSurvivalHud(ui.querySelector(".survival-hud"), G.save.survival, prefs.survivalNumbers !== false);
}
export function money() {
  const el = document.querySelector(".home-money b");
  if (el) el.textContent = String(G.save.money);
  const tc = document.querySelector(".home-title");
  if (tc) tc.outerHTML = titleChipHtml();
  const st = document.querySelector(".home-stash");
  if (st) st.innerHTML = `Stash <b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}`;
}
/** a station plate on UI v6 (phase 3): the dimmed vault, one navy panel centred on the reference layer, and a Close
 *  button that names its key (Esc, or B on a pad) */
const stationFrame = (html: string) =>
  `<div class="scrim"></div><div class="ui-ref"><div class="v6-panel st6"><div class="st6-body">${html}</div>` +
  `<div class="st6-foot"><button class="v6-btn st6-x" data-close>${backCap()}Close</button></div></div></div>`;
export function showPanel(html: string, cls = "") {
  closePanel();
  room.panel = document.createElement("div");
  // screens that draw their own v6 layer (dialogue, job log, payout slip) pass "v6"; the rest are station plates
  const own = /\bv6\b/.test(cls);
  room.panel.className = own ? `panel ${cls}` : `panel v6 station ${cls}`.trim();
  room.panel.innerHTML = own ? html : stationFrame(html);
  document.getElementById("ui")!.appendChild(room.panel);
  room.panel.style.pointerEvents = "auto";
  room.panel
    .querySelectorAll<HTMLButtonElement>("button[data-a]")
    .forEach((b) => (b.onclick = () => vault.act(b.dataset.a!)));
  room.panel.querySelectorAll<HTMLButtonElement>("button[data-close]").forEach(
    (b) =>
      (b.onclick = () => {
        closePanel();
        sfx("ui");
      }),
  );
  mountDialogue(room.panel); // the giver's lines, a page at a time (story/typewriter.ts)
  mountScrollCues(room.panel); // a side panel taller than the screen says it scrolls (ui/scrollcue.ts)
  // a plate opened with the pad shows where the pad is at once (a dialogue's A reads the lines first: ui/menunav.ts)
  if (!own && glyphs.device === "pad") focusFirst(room.panel);
}
export function closePanel() {
  const part = room.panel?.classList.contains("qlog")
    ? ((room.panel.dataset.part as "jobs" | "notes" | undefined) ?? "jobs")
    : null;
  room.panel?.remove();
  room.panel = null;
  closeLoot();
  if (part) menuClosed(part);
}
export function openBuildMode() {
  closePanel();
  vel.set(0, 0, 0);
  openBuild({
    scene: bunkerScene,
    objects,
    sync: () => {
      sync();
      money();
    },
    money,
    exit: () => {
      drawHud();
    },
  });
}
/** the locker (G1-23): the shared loot screen (ui/lootview.ts) with the locker as the target: what you wear on the
 *  left, stored gear on the right, the leather tag in the middle. Double-click or drag to swap. */
export function openLocker() {
  closePanel();
  // your look changes at the Dressing Mirror, a build (PROGRESSION.md section 3)
  const look = {
    label: "Change your look",
    run: () => {
      closeLoot();
      vault.act("look");
    },
  };
  const actions = has(G.save, "mirror") ? [look] : [];
  const sub = "Found gear comes home here";
  openLoot({ name: "Locker", items: G.save.locker, search: null, kind: "locker", sub, actions });
}
