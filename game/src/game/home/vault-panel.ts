// The vault's panels (code-health D, split from home/bunker.ts): the station plates (showPanel, closePanel), the HUD
// across the top, the money and stash counters, build mode and the locker. A plate's buttons run vault.act
// (home/vault-port.ts).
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

export function drawHud() {
  const me = localPlayer();
  const ui = document.getElementById("ui")!;
  ui.innerHTML = `<div class="home-top"><div class="place"><b>The Vault</b><span>Under Exile Beach</span></div><span class="home-chips">${titleChipHtml()}<span class="home-stash num" title="Stash slots used">Stash <b>${stashUsed(G.save)}</b>/${stashCapacity(G.save)}</span><span class="home-money">🍌 <b>${G.save.money}</b></span></span></div><div class="hud-prompt" id="hp"></div>
    ${marketBoardHtml()}
    <div class="home-right"><div class="home-supplies"><div class="survival-hud">${survivalHtml()}</div>
    <button data-supplies>Prepare supplies</button></div></div>
    <div class="home-hint"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk &nbsp;<kbd>E</kbd> use &nbsp;<kbd>B</kbd> build</div>`;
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
const BRK = `<i class="brk tl"></i><i class="brk tr"></i><i class="brk bl"></i><i class="brk br"></i>`;
// UI v3: every station is the same pinstripe plate as the raid screens (brass brackets, tie stripe under the title)
export function showPanel(html: string, cls = "") {
  closePanel();
  room.panel = document.createElement("div");
  room.panel.className = "panel " + cls;
  // UI v6 screens (dialogue, job log, payout slip) bring their own layer and need no frame or "Esc to close" line;
  // the station plates keep the ui3 frame until phase 3
  const v6 = /\bv6\b/.test(cls);
  const body = v6 ? html : BRK + html.replace("</header>", `</header><div class="tie"></div>`);
  room.panel.innerHTML = body + (v6 ? "" : `<div class="foot"><kbd>E</kbd> or <kbd>Esc</kbd> to close</div>`);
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
  document.querySelector(".home-tip")?.remove();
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
