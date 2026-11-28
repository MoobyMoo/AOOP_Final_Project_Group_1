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
import { cap } from "../ui/glyphs";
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
/** a station plate on UI v6 (phase 3): the dimmed vault and one navy panel centred on the reference layer. Its way out
 *  is the one "Close [Esc]" chip top right (ui/backout.ts; the affordance audit, row 7: the plate's own Close put the
 *  key on the other side) */
const stationFrame = (html: string) =>
  `<div class="scrim"></div><div class="ui-ref"><div class="v6-panel st6"><div class="st6-body">${html}</div></div></div>`;
/** what had the focus before a panel opened: it gets it back when the panel closes (the keyboard contract, rule 3) */
let focusBack: HTMLElement | null = null;
export function showPanel(html: string, cls = "") {
  closePanel();
  focusBack =
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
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
  // the focus lands on the default at once, on any device, with its ring (research/ux/KEYBOARD_CONTRACT.md rule 3);
  // a dialogue's A, Enter and click read the lines first (story/typewriter.ts, ui/menunav.ts)
  focusFirst(room.panel);
}
export function closePanel() {
  const part = room.panel?.classList.contains("qlog")
    ? ((room.panel.dataset.part as "jobs" | "notes" | undefined) ?? "jobs")
    : null;
  const had = !!room.panel;
  room.panel?.remove();
  room.panel = null;
  closeLoot();
  if (had && focusBack?.isConnected) focusBack.focus({ preventScroll: true });
  if (had) focusBack = null;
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
  // the keyboard contract: the focus lands on build mode's first control (the recommended blueprint)
  const ui = document.querySelector<HTMLElement>(".bld3");
  if (ui) focusFirst(ui);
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
